import { describe, expect, it } from "vitest";
import type { TeamHistoryDetail, TeamHistoryItem } from "../types";
import { buildHistory, historyWhat, historyWhen } from "./team-history";

const item = (action: string, subjectName: string | null, detail: TeamHistoryDetail | null = {}, over: Partial<TeamHistoryItem> = {}): TeamHistoryItem => ({
  id: "1", at: "2026-12-05T10:00:00Z", actorName: "James Love", action, subjectName, detail, ...over,
});

describe("historyWhat", () => {
  it.each([
    ["member.role.change", { fromRole: "agent", toRole: "branch_manager" }, "Tina Hay changed from Agent to Manager"],
    ["member.suspend", {}, "Tina Hay's access paused"],
    ["member.reactivate", {}, "Tina Hay's access restored"],
    ["member.remove", {}, "Tina Hay removed from the team"],
    ["member.branch.assign", { branchName: "Durham" }, "Tina Hay now also works from Durham"],
    ["member.branch.unassign", { branchName: "Durham" }, "Tina Hay no longer works from Durham"],
    ["member.profile.update", { fields: ["phoneNumber"] }, "Tina Hay's details updated"],
    ["invite.send", { role: "agent", email: "t@x.com" }, "Tina Hay invited as an agent"],
    ["invite.resend", { email: "t@x.com" }, "Invite to Tina Hay sent again"],
    ["invite.revoke", { email: "t@x.com" }, "Invite to t@x.com cancelled"],
    ["user.role.add", { role: "agent" }, "Tina Hay now also sells"],
    ["user.role.add", { role: "social_media_manager" }, "Tina Hay now also has the Social Media Manager role"],
    ["user.role.remove", { role: "agent" }, "Tina Hay no longer sells"],
    ["homeworker.share.change", { fromSharePercent: 50, toSharePercent: 60 }, "Tina Hay's commission share changed from 50% to 60%"],
    ["homeworker.archive", {}, "Tina Hay archived"],
  ] as const)("%s", (action, detail, text) => {
    expect(historyWhat(item(action, "Tina Hay", detail))).toBe(text);
  });

  it("uses the email when an invite has no name, and 'an owner' for owners", () => {
    expect(historyWhat(item("invite.send", null, { role: "org_admin", email: "new@x.com" }))).toBe("new@x.com invited as an owner");
    expect(historyWhat(item("invite.resend", null, { email: "new@x.com" }))).toBe("Invite to new@x.com sent again");
    expect(historyWhat(item("invite.resend", null, {}))).toBe("Invite to a team member sent again");
  });

  it("falls back to 'a team member' when a cancelled invite has no email", () => {
    expect(historyWhat(item("invite.revoke", "Tina Hay", {}))).toBe("Invite to a team member cancelled");
  });

  it("shows an unset share as not set", () => {
    expect(historyWhat(item("homeworker.share.change", "Priya", { fromSharePercent: null, toSharePercent: 55 }))).toBe(
      "Priya's commission share changed from not set to 55%",
    );
  });

  it("degrades to a generic line when detail is missing", () => {
    expect(historyWhat(item("member.role.change", "Tina Hay", {}))).toBe("Tina Hay: team details updated");
    expect(historyWhat(item("member.role.change", "Tina Hay", null))).toBe("Tina Hay: team details updated");
    expect(historyWhat(item("member.branch.assign", "Tina Hay", {}))).toBe("Tina Hay: team details updated");
    expect(historyWhat(item("user.role.add", "Tina Hay", {}))).toBe("Tina Hay: team details updated");
    expect(historyWhat(item("homeworker.share.change", "Tina Hay", {}))).toBe("Tina Hay: team details updated");
    expect(historyWhat(item("invite.send", "Tina Hay", {}))).toBe("Tina Hay: team details updated");
    expect(historyWhat(item("something.new", "Tina Hay", {}))).toBe("Tina Hay: team details updated");
  });

  it("copes with no subject name", () => {
    expect(historyWhat(item("something.new", null))).toBe("Team details updated");
    expect(historyWhat(item("member.suspend", null))).toBe("A team member's access paused");
  });
});

describe("historyWhen and buildHistory", () => {
  it("writes the actor and date", () => {
    expect(historyWhen(item("member.suspend", "T"))).toBe("James Love · Sat 5 Dec 2026");
  });
  it("leaves the date off when it is unreadable", () => {
    expect(historyWhen(item("member.suspend", "T", {}, { at: "junk" }))).toBe("James Love");
  });
  it("keeps at most six", () => {
    const many = Array.from({ length: 9 }, (_, i) => item("member.suspend", "T", {}, { id: String(i) }));
    expect(buildHistory(many)).toHaveLength(6);
  });
});
