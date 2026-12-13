// Needs a live Postgres: run with `npx vitest run --config vitest.integration.config.ts server/v2/modules/channels`.
import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../config/database";
import { customerMessageLog } from "@shared/schema";
import { ukAddDays, ukStartOfDay, ukStartOfWeek } from "../../utils/london-dates";
import { makeClient, makeOrg, makeUser, truncateAll } from "../../test/factories";
import { channelsActivityRepository as repo } from "./channels-activity.repository";
import { channelsActivityService } from "./channels-activity.service";

let orgA: { id: string };
let orgB: { id: string };
let clientA: { id: string };
let clientB: { id: string };

beforeEach(async () => {
  await truncateAll();
  await db.execute(sql`truncate table customer_message_log, channel_events`);
  orgA = await makeOrg();
  orgB = await makeOrg();
  clientA = await makeClient({ orgId: orgA.id });
  clientB = await makeClient({ orgId: orgB.id });
});

const log = (orgId: string, clientId: string, at: string, over: Partial<typeof customerMessageLog.$inferInsert> = {}) =>
  db.insert(customerMessageLog).values({ orgId, clientId, purpose: "balance_reminder", channel: "whatsapp", status: "sent", createdAt: new Date(at), ...over });
const SINCE = new Date("2026-01-01T00:00:00Z");

describe("autoGroups", () => {
  it("groups by London day, purpose, channel and status, with the count and the latest time", async () => {
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z");
    await log(orgA.id, clientA.id, "2026-12-09T15:30:00Z");
    await log(orgA.id, clientA.id, "2026-12-09T10:00:00Z", { status: "skipped", reason: "send_failed" });
    await log(orgA.id, clientA.id, "2026-12-09T10:00:00Z", { channel: "sms" });
    await log(orgA.id, clientA.id, "2026-12-09T10:00:00Z", { purpose: "departure_reminder" });
    await log(orgA.id, clientA.id, "2026-12-08T10:00:00Z");
    const groups = await repo.autoGroups(orgA.id, SINCE, 50);
    expect(groups).toHaveLength(5);
    const main = groups.find((g) => g.day === "2026-12-09" && g.purpose === "balance_reminder" && g.channel === "whatsapp" && g.status === "sent");
    expect(main).toMatchObject({ count: 2 });
    expect(main?.latest.toISOString()).toBe("2026-12-09T15:30:00.000Z");
    expect(groups.find((g) => g.status === "skipped")).toMatchObject({ count: 1 });
    expect(groups.find((g) => g.day === "2026-12-08")).toMatchObject({ count: 1 });
    // newest group first
    expect(groups[0].latest.getTime()).toBeGreaterThanOrEqual(groups[groups.length - 1].latest.getTime());
  });

  it("lists a skipped row only for a genuine failure; intentional skips, unknown reasons and 'unknown' channel rows are left out", async () => {
    const at = "2026-12-09T09:00:00Z";
    for (const reason of ["send_failed", "not_connected", "needs_reconnect", "no_template"]) await log(orgA.id, clientA.id, at, { status: "skipped", reason });
    for (const reason of ["held_quiet_hours", "duplicate", "switched_off", "opted_out", "no_phone", "some_future_reason"]) await log(orgA.id, clientA.id, at, { status: "skipped", reason });
    await log(orgA.id, clientA.id, at, { status: "skipped", reason: null });
    await log(orgA.id, clientA.id, at, { status: "skipped", reason: "send_failed", channel: "unknown" });
    const groups = await repo.autoGroups(orgA.id, SINCE, 50);
    expect(groups.filter((g) => g.status === "skipped").reduce((n, g) => n + g.count, 0)).toBe(4);
    expect(groups.some((g) => g.channel === "unknown")).toBe(false);
  });

  it("splits days at London midnight: GMT in winter, BST in summer", async () => {
    // Winter: 23:30Z is 23:30 London, same day as 00:30Z.
    await log(orgA.id, clientA.id, "2026-12-09T00:30:00Z");
    await log(orgA.id, clientA.id, "2026-12-09T23:30:00Z");
    // Summer (BST = UTC+1): 23:30Z on 1 Jul is 00:30 on 2 Jul in London, and 22:30Z is still 1 Jul.
    await log(orgA.id, clientA.id, "2026-07-01T22:30:00Z");
    await log(orgA.id, clientA.id, "2026-07-01T23:30:00Z");
    // Clocks go forward on 29 Mar 2026: 00:30Z that day is 00:30 GMT (28 Mar 23:30Z is 28 Mar).
    await log(orgA.id, clientA.id, "2026-03-28T23:30:00Z");
    await log(orgA.id, clientA.id, "2026-03-29T00:30:00Z");
    // Just after the change (29 Mar, BST): 23:30Z is 00:30 on 30 Mar. Clocks go back on 25 Oct: 23:30Z on the 24th is 00:30 BST on the 25th, and 23:30Z on the 25th is 23:30 GMT: one 25-hour London day, one group.
    await log(orgA.id, clientA.id, "2026-03-29T23:30:00Z");
    await log(orgA.id, clientA.id, "2026-10-24T23:30:00Z");
    await log(orgA.id, clientA.id, "2026-10-25T23:30:00Z");
    const days = (await repo.autoGroups(orgA.id, SINCE, 50)).map((g) => `${g.day}:${g.count}`).sort();
    expect(days).toEqual(["2026-03-28:1", "2026-03-29:1", "2026-03-30:1", "2026-07-01:1", "2026-07-02:1", "2026-10-25:2", "2026-12-09:2"]);
  });

  it("ignores pending rows, staff sends and anything older than since", async () => {
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z", { status: "pending" });
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z", { triggerSource: "staff" });
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z", { triggerSource: "staff.quote-link" });
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z", { triggerSource: "booking.createBooking" });
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z", { triggerSource: null });
    await log(orgA.id, clientA.id, "2025-06-01T09:00:00Z");
    const groups = await repo.autoGroups(orgA.id, SINCE, 50);
    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(2);
  });

  it("never reads another agency's rows", async () => {
    await log(orgA.id, clientA.id, "2026-12-09T09:00:00Z");
    await log(orgB.id, clientB.id, "2026-12-09T09:00:00Z");
    await log(orgB.id, clientB.id, "2026-12-09T09:30:00Z");
    expect((await repo.autoGroups(orgA.id, SINCE, 50)).reduce((n, g) => n + g.count, 0)).toBe(1);
    expect(await repo.countAutoSent(orgA.id, SINCE)).toBe(1);
    expect(await repo.countAutoSent(orgB.id, SINCE)).toBe(2);
  });

  it("caps the number of groups", async () => {
    for (let d = 1; d <= 6; d += 1) await log(orgA.id, clientA.id, `2026-12-0${d}T09:00:00Z`);
    expect(await repo.autoGroups(orgA.id, SINCE, 3)).toHaveLength(3);
  });
});

describe("countAutoSent and the London week", () => {
  it("counts only sent, non-staff rows since Monday 00:00 London (GMT winter week and BST summer week)", async () => {
    // Wednesday 9 Dec 2026: the week starts Monday 7 Dec 00:00 GMT.
    const winter = ukStartOfWeek(new Date("2026-12-09T12:00:00Z"));
    expect(winter.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    await log(orgA.id, clientA.id, "2026-12-06T23:59:00Z"); // Sunday: last week
    await log(orgA.id, clientA.id, "2026-12-07T00:00:00Z"); // Monday 00:00: in
    await log(orgA.id, clientA.id, "2026-12-08T10:00:00Z");
    await log(orgA.id, clientA.id, "2026-12-08T10:00:00Z", { status: "skipped" });
    await log(orgA.id, clientA.id, "2026-12-08T10:00:00Z", { triggerSource: "staff" });
    expect(await repo.countAutoSent(orgA.id, winter)).toBe(2);
    // BST: Monday 6 Jul 2026 00:00 London is Sunday 5 Jul 23:00Z.
    const summer = ukStartOfWeek(new Date("2026-07-08T12:00:00Z"));
    expect(summer.toISOString()).toBe("2026-07-05T23:00:00.000Z");
    await log(orgB.id, clientB.id, "2026-07-05T22:59:00Z"); // 23:59 Sunday London: last week
    await log(orgB.id, clientB.id, "2026-07-05T23:00:00Z"); // Monday 00:00 London: in
    expect(await repo.countAutoSent(orgB.id, summer)).toBe(1);
  });
});

describe("channel events", () => {
  it("records an event and lists the agency's own newest first, with the actor's name", async () => {
    const ann = await makeUser({ name: "Ann Admin" });
    await repo.insertEvent({ orgId: orgA.id, channelType: "whatsapp", channelId: "w1", channelName: "Shop line", event: "reconnect_started", actorId: ann.id, createdAt: new Date("2026-12-08T10:00:00Z") });
    await repo.insertEvent({ orgId: orgA.id, channelType: "whatsapp", channelId: "w1", channelName: "Shop line", event: "disconnected", actorId: ann.id, createdAt: new Date("2026-12-09T10:00:00Z") });
    await repo.insertEvent({ orgId: orgB.id, channelType: "instagram", channelId: "i1", channelName: null, event: "disconnected", actorId: null });
    const rows = await repo.listEvents(orgA.id, 20);
    expect(rows.map((r) => r.event)).toEqual(["disconnected", "reconnect_started"]);
    expect(rows[0]).toMatchObject({ actorName: "Ann Admin", channelType: "whatsapp", channelName: "Shop line" });
    const other = await repo.listEvents(orgB.id, 20);
    expect(other).toHaveLength(1);
    expect(other[0].actorName).toBeNull();
  });

  it("keeps the event when the person is deleted (actor set null) and caps the list", async () => {
    const bob = await makeUser({ name: "Bob" });
    for (let i = 0; i < 5; i += 1) await repo.insertEvent({ orgId: orgA.id, channelType: "telegram", channelId: `t${i}`, channelName: null, event: "disconnected", actorId: bob.id, createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)) });
    await db.execute(sql`delete from "user" where id = ${bob.id}`);
    const rows = await repo.listEvents(orgA.id, 3);
    expect(rows).toHaveLength(3);
    expect(rows[0].actorName).toBeNull();
    expect(rows[0].channelId).toBe("t4");
  });

  it("listEvents answers an empty list when the channel_events table does not exist yet, and the activity still returns the other data", async () => {
    await log(orgA.id, clientA.id, new Date().toISOString());
    await db.execute(sql`alter table channel_events rename to channel_events_hold`);
    try {
      expect(await repo.listEvents(orgA.id, 20)).toEqual([]);
      const out = await channelsActivityService.activity(orgA.id, new Date());
      expect(out.events.some((e) => e.kind === "auto_sent")).toBe(true);
      expect(out.autoSentThisWeek).toBeGreaterThanOrEqual(0);
    } finally {
      await db.execute(sql`alter table channel_events_hold rename to channel_events`);
    }
  });

  it("refuses an event kind the table does not know", async () => {
    await expect(db.execute(sql`insert into channel_events (org_id, channel_type, event) values (${orgA.id}, 'whatsapp', 'exploded')`)).rejects.toThrow();
  });
});

describe("the activity service on a real database", () => {
  it("returns the week's count and the merged events for the agency only, capped at 20", async () => {
    const now = new Date();
    const monday = ukStartOfWeek(now);
    await log(orgA.id, clientA.id, new Date(Math.max(monday.getTime() + 1000, now.getTime() - 1000)).toISOString());
    await log(orgB.id, clientB.id, now.toISOString());
    for (let i = 0; i < 25; i += 1) {
      await repo.insertEvent({ orgId: orgA.id, channelType: "whatsapp", channelId: `w${i}`, channelName: null, event: "disconnected", actorId: null, createdAt: new Date(now.getTime() - i * 60_000) });
    }
    const out = await channelsActivityService.activity(orgA.id, now);
    expect(out.autoSentThisWeek).toBe(1);
    expect(out.events).toHaveLength(20);
    expect(out.events.every((e) => e.kind !== "auto_sent" || e.count === 1)).toBe(true);
    // 14 London days back is the read window
    expect(ukAddDays(ukStartOfDay(now), -14).getTime()).toBeLessThan(now.getTime());
  });
});
