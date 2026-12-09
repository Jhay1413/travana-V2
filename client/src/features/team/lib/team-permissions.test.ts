import { describe, expect, it } from "vitest";
import { MATRIX_COLUMNS, PERMISSION_HELP, PERMISSION_KEYS, PERMISSION_LABEL, canSentence, cellFor, permissionRows } from "./team-permissions";

describe("permissions model", () => {
  it("has exactly the five real permissions, with the design's labels", () => {
    expect([...PERMISSION_KEYS]).toEqual(["quotes", "allBookings", "targets", "export", "team"]);
    expect(Object.values(PERMISSION_LABEL)).toEqual([
      "Create and edit quotes",
      "See every booking in the agency",
      "Set targets",
      "Export data",
      "Manage team and roles",
    ]);
    const labels = Object.values(PERMISSION_LABEL).join(" ");
    expect(labels).not.toMatch(/payments|refunds|profit/i);
  });

  it("has a column per matrix role, social media manager last", () => {
    expect([...MATRIX_COLUMNS]).toEqual(["org_admin", "branch_manager", "agent", "homeworker", "social_media_manager"]);
  });

  it("gives the owner a full tick everywhere", () => {
    expect(permissionRows(["org_admin"]).every((r) => r.allowed)).toBe(true);
  });

  it("shows partial truths as empty cells with a note, never a tick", () => {
    expect(cellFor("branch_manager", "quotes")).toEqual({ allowed: true });
    expect(cellFor("branch_manager", "allBookings")).toMatchObject({ allowed: false, note: "Own shop" });
    expect(cellFor("branch_manager", "targets")).toMatchObject({ allowed: false, note: "Own agents", phrase: "set targets for agents in their shop" });
    expect(cellFor("branch_manager", "export")).toMatchObject({ allowed: false, note: "Reports, operators" });
    expect(cellFor("agent", "allBookings")).toMatchObject({ allowed: false, note: "Own shop" });
    expect(cellFor("agent", "export")).toMatchObject({ allowed: false, note: "Tour operators" });
    expect(cellFor("homeworker", "export")).toMatchObject({ allowed: false, note: "Tour operators" });
    expect(cellFor("social_media_manager", "allBookings")).toMatchObject({ allowed: false, note: "Read only" });
    expect(cellFor("social_media_manager", "export")).toEqual({ allowed: false });
    expect(cellFor("branch_manager", "team")).toMatchObject({ allowed: false, note: "Invite agents" });
    expect(cellFor("homeworker", "targets")).toMatchObject({ allowed: false, note: "Own target" });
    expect(cellFor("homeworker", "allBookings")).toMatchObject({ allowed: false, note: "Own deals" });
    expect(cellFor("social_media_manager", "quotes")).toMatchObject({ allowed: false, note: "Social only" });
  });

  it("keeps notes to three words at most", () => {
    for (const role of MATRIX_COLUMNS) {
      for (const key of PERMISSION_KEYS) {
        const note = cellFor(role, key).note;
        if (note) expect(note.split(" ").length).toBeLessThanOrEqual(3);
      }
    }
  });

  it("gives agents a full tick for quotes only, and no admin rights", () => {
    const rows = permissionRows(["agent"]);
    expect(rows.filter((r) => r.allowed).map((r) => r.key)).toEqual(["quotes"]);
    expect(rows.find((r) => r.key === "team")).toMatchObject({ allowed: false });
    expect(rows.find((r) => r.key === "team")?.note).toBeUndefined();
  });

  it("uses the corrected help text", () => {
    expect(PERMISSION_HELP.quotes).toBe("In their own shop");
    expect(PERMISSION_HELP.export).toBe("Reports and lists");
  });

  it("denies referral partners and unknown roles everything", () => {
    expect(permissionRows(["referral_agent"]).some((r) => r.allowed || r.note)).toBe(false);
    expect(permissionRows(["mystery"]).some((r) => r.allowed)).toBe(false);
  });

  it("combines roles: a full tick in any role wins, else the first note", () => {
    const rows = permissionRows(["branch_manager", "agent"]);
    expect(rows.find((r) => r.key === "quotes")?.allowed).toBe(true);
    expect(rows.find((r) => r.key === "targets")?.note).toBe("Own agents");
    expect(rows.find((r) => r.key === "allBookings")?.note).toBe("Own shop");
  });

  it("builds the invite sentence from the real permissions", () => {
    expect(canSentence(["agent"])).toBe("create and edit quotes, see every booking in their shop, export the tour-operator list");
    expect(canSentence(["org_admin"])).toContain("manage team and roles");
    expect(canSentence(["referral_agent"])).toBe("use the referral hub only");
  });
});
