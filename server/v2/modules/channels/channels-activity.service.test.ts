import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./channels-activity.repository", () => ({
  channelsActivityRepository: { insertEvent: vi.fn(), listEvents: vi.fn(), autoGroups: vi.fn(), countAutoSent: vi.fn() },
}));
vi.mock("./channels.repository", () => ({
  channelsRepository: { listChannels: vi.fn(), channelHealth: vi.fn() },
}));

import { channelsActivityRepository as repo } from "./channels-activity.repository";
import { autoEvents, channelsActivityService, connectedEvents, localEvents, lostAccessEvents, mergeEvents } from "./channels-activity.service";
import { channelsRepository } from "./channels.repository";
import type { SsChannelHealth } from "./channels.types";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const health = (over: Partial<SsChannelHealth["integrations"][number]>): SsChannelHealth => ({
  has_errors: true,
  error_count: 1,
  integrations: [{ id: "i1", name: "Tina IG", channel_type: "Instagram", integration_type: null, connection_status: "disconnected", last_error: "token_invalidated", last_error_at: "2026-12-10T09:00:00Z", email_address: null, ...over }],
});

describe("connectedEvents", () => {
  it("one line per page channel at its created_at, with its type and name; other types and undated channels are skipped", () => {
    const events = connectedEvents([
      { id: "w", channel_type: "WhatsApp", name: "Shop line", created_at: "2026-12-01T10:00:00Z" },
      { id: "e", channel_type: "email", name: "Mail", created_at: "2026-12-01T10:00:00Z" },
      { id: "m", channel_type: "messenger", name: "Page" },
    ], new Date("2026-12-09T12:00:00Z"));
    expect(events).toEqual([
      { id: "connected:w", at: "2026-12-01T10:00:00.000Z", kind: "connected", channelType: "whatsapp", channelLabel: "WhatsApp", accountName: "Shop line" },
    ]);
  });
});

describe("connectedEvents age", () => {
  it("leaves out a connection older than 30 days and keeps one inside it", () => {
    const now = new Date("2026-12-13T12:00:00Z");
    const events = connectedEvents(
      [
        { id: "old", channel_type: "whatsapp", name: "Old", created_at: "2026-11-01T10:00:00Z" },
        { id: "new", channel_type: "whatsapp", name: "New", created_at: "2026-11-20T10:00:00Z" },
      ],
      now,
    );
    expect(events.map((e) => e.id)).toEqual(["connected:new"]);
  });
});

describe("lostAccessEvents", () => {
  it("one line at last_error_at for a dropped login", () => {
    expect(lostAccessEvents(health({}))).toEqual([
      { id: "lost:i1:2026-12-10T09:00:00.000Z", at: "2026-12-10T09:00:00.000Z", kind: "lost_access", channelType: "instagram", channelLabel: "Instagram", accountName: "Tina IG" },
    ]);
  });
  it("skips an entry with no time, another error, a connected one, or a type the page does not offer", () => {
    expect(lostAccessEvents(health({ last_error_at: null }))).toEqual([]);
    expect(lostAccessEvents(health({ last_error: "rate_limited" }))).toEqual([]);
    expect(lostAccessEvents(health({ connection_status: "connected" }))).toEqual([]);
    expect(lostAccessEvents(health({ channel_type: "email" }))).toEqual([]);
    expect(lostAccessEvents(null)).toEqual([]);
  });
});

describe("localEvents and autoEvents", () => {
  it("carry the actor and the account name", () => {
    expect(localEvents([{ id: "1", channelType: "whatsapp", channelId: "c", channelName: "Shop line", event: "disconnected", actorName: "Ann Admin", createdAt: new Date("2026-12-11T10:00:00Z") }])).toEqual([
      { id: "event:1", at: "2026-12-11T10:00:00.000Z", kind: "disconnected", channelType: "whatsapp", channelLabel: "WhatsApp", actorName: "Ann Admin", accountName: "Shop line" },
    ]);
  });
  it("sent -> auto_sent, skipped -> auto_not_sent, and sms rows read 'Text message' with no channel type", () => {
    const at = new Date("2026-12-11T10:00:00Z");
    const events = autoEvents([
      { day: "2026-12-11", purpose: "balance_reminder", channel: "whatsapp", status: "sent", count: 4, latest: at },
      { day: "2026-12-11", purpose: "balance_reminder", channel: "sms", status: "skipped", count: 2, latest: at },
    ]);
    expect(events[0]).toMatchObject({ kind: "auto_sent", channelType: "whatsapp", channelLabel: "WhatsApp", count: 4, purpose: "balance_reminder" });
    expect(events[1]).toMatchObject({ kind: "auto_not_sent", channelType: null, channelLabel: "Text message", count: 2 });
    expect(events[0].id).not.toBe(events[1].id);
  });
});

describe("mergeEvents", () => {
  const ev = (id: string, at: string) => ({ id, at, kind: "connected" as const, channelType: "whatsapp", channelLabel: "WhatsApp" });
  it("newest first across sources, stable on equal times, capped", () => {
    const merged = mergeEvents([[ev("b", "2026-12-01T00:00:00.000Z"), ev("a", "2026-12-01T00:00:00.000Z")], [ev("c", "2026-12-05T00:00:00.000Z")]], 2);
    expect(merged.map((e) => e.id)).toEqual(["c", "a"]);
  });
  it("caps at 20 by default", () => {
    const many = Array.from({ length: 30 }, (_, i) => ev(`e${i}`, new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString()));
    expect(mergeEvents([many])).toHaveLength(20);
  });
});

describe("activity", () => {
  const NOW = new Date("2026-12-09T12:00:00Z"); // a Wednesday
  beforeEach(() => {
    vi.mocked(repo.listEvents).mockResolvedValue([]);
    vi.mocked(repo.autoGroups).mockResolvedValue([]);
    vi.mocked(repo.countAutoSent).mockResolvedValue(7);
  });

  it("counts this week from Monday 00:00 London and reads the log 14 London days back, for the given agency only", async () => {
    vi.mocked(channelsRepository.listChannels).mockResolvedValue([]);
    vi.mocked(channelsRepository.channelHealth).mockResolvedValue({ has_errors: false, error_count: 0, integrations: [] });
    const out = await channelsActivityService.activity("org-1", NOW);
    expect(out.autoSentThisWeek).toBe(7);
    expect(repo.countAutoSent).toHaveBeenCalledWith("org-1", new Date("2026-12-07T00:00:00Z"));
    expect(repo.autoGroups).toHaveBeenCalledWith("org-1", new Date("2026-11-25T00:00:00Z"), expect.any(Number));
    expect(repo.listEvents).toHaveBeenCalledWith("org-1", expect.any(Number));
  });

  it("merges SendSeven and local events newest first", async () => {
    vi.mocked(channelsRepository.listChannels).mockResolvedValue([{ id: "w", channel_type: "whatsapp", name: "Shop", created_at: "2026-12-01T10:00:00Z" }]);
    vi.mocked(channelsRepository.channelHealth).mockResolvedValue(health({}));
    vi.mocked(repo.listEvents).mockResolvedValue([{ id: "9", channelType: "instagram", channelId: "i1", channelName: "Tina IG", event: "reconnect_started", actorName: "Ann", createdAt: new Date("2026-12-10T10:00:00Z") }]);
    const out = await channelsActivityService.activity("org-1", NOW);
    expect(out.events.map((e) => e.kind)).toEqual(["reconnect_started", "lost_access", "connected"]);
  });

  it("still answers with the local events when SendSeven is unreachable", async () => {
    vi.mocked(channelsRepository.listChannels).mockRejectedValue(new Error("ECONNREFUSED"));
    vi.mocked(channelsRepository.channelHealth).mockRejectedValue(new Error("ECONNREFUSED"));
    vi.mocked(repo.listEvents).mockResolvedValue([{ id: "9", channelType: "whatsapp", channelId: "w", channelName: null, event: "disconnected", actorName: null, createdAt: new Date("2026-12-08T10:00:00Z") }]);
    const out = await channelsActivityService.activity("org-1", NOW);
    expect(out.autoSentThisWeek).toBe(7);
    expect(out.events.map((e) => e.kind)).toEqual(["disconnected"]);
  });
});

describe("record", () => {
  it("writes the event for the agency and the person", async () => {
    await channelsActivityService.record({ orgId: "org-1", userId: "u1" }, { kind: "disconnected", channelType: "WhatsApp", channelId: "w", channelName: "Shop" });
    expect(repo.insertEvent).toHaveBeenCalledWith({ orgId: "org-1", channelType: "whatsapp", channelId: "w", channelName: "Shop", event: "disconnected", actorId: "u1" });
  });
  it("writes nothing without an agency", async () => {
    await channelsActivityService.record({ orgId: null, userId: "u1" }, { kind: "disconnected", channelType: "whatsapp", channelId: "w", channelName: null });
    expect(repo.insertEvent).not.toHaveBeenCalled();
  });
  it("never throws when the insert fails (the disconnect already happened)", async () => {
    vi.mocked(repo.insertEvent).mockRejectedValue(new Error("db down"));
    await expect(channelsActivityService.record({ orgId: "org-1", userId: null }, { kind: "reconnect_started", channelType: "instagram", channelId: null, channelName: null })).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});
