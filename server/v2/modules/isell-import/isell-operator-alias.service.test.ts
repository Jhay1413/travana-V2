import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Scope } from "../../utils/scope";

const h = vi.hoisted(() => ({
  repo: { findByKey: vi.fn(), upsert: vi.fn(), list: vi.fn(), remove: vi.fn() },
  link: { isOperatorLinked: vi.fn(), assertOperatorsLinked: vi.fn() },
  activity: vi.fn(),
}));
vi.mock("./isell-operator-alias.repository", () => ({ isellOperatorAliasRepository: h.repo }));
vi.mock("../tour-operator/tour-operator-link.service", () => ({ tourOperatorLinkService: h.link }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: h.activity } }));

import { AppError } from "../../utils/error-handler";
import { isellOperatorAliasService as svc } from "./isell-operator-alias.service";

const scopeOf = (over: Partial<Scope> = {}): Scope => ({ orgId: "org-1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over });
const agent = scopeOf();
const manager = scopeOf({ orgRole: "branch_manager", orgRoles: ["branch_manager"] });
const admin = scopeOf({ orgRole: "org_admin", orgRoles: ["org_admin"] });
const NOW = new Date("2026-12-21T12:00:00Z");
const ROW = { id: "al-1", orgId: "org-1", supplierKey: "easyjet holidays", supplierText: "Easyjet Holidays Limited", tourOperatorId: "op-1", operatorName: "easyJet", createdBy: "u1", createdAt: NOW, updatedAt: NOW };

beforeEach(() => {
  for (const fn of [...Object.values(h.repo), ...Object.values(h.link), h.activity]) fn.mockReset();
  h.repo.findByKey.mockResolvedValue(null);
  h.repo.upsert.mockResolvedValue(ROW);
  h.repo.list.mockResolvedValue([ROW]);
  h.repo.remove.mockResolvedValue(ROW);
  h.link.isOperatorLinked.mockResolvedValue(true);
  h.link.assertOperatorsLinked.mockResolvedValue(undefined);
});

describe("resolve", () => {
  it("looks the supplier up by its normalised key (case, legal suffix and spacing ignored)", async () => {
    h.repo.findByKey.mockResolvedValue(ROW);
    expect(await svc.resolve("org-1", "  EASYJET   Holidays Ltd.")).toBe("op-1");
    expect(h.repo.findByKey).toHaveBeenCalledWith("org-1", "easyjet holidays");
  });
  it("is null when nothing is remembered or the text is empty", async () => {
    expect(await svc.resolve("org-1", "Jet2")).toBeNull();
    expect(await svc.resolve("org-1", "  ")).toBeNull();
    expect(await svc.resolve("org-1", null)).toBeNull();
  });
  it("ignores a remembered operator the agency no longer has linked", async () => {
    h.repo.findByKey.mockResolvedValue(ROW);
    h.link.isOperatorLinked.mockResolvedValue(false);
    expect(await svc.resolve("org-1", "Easyjet Holidays Limited")).toBeNull();
    expect(h.link.isOperatorLinked).toHaveBeenCalledWith("org-1", "op-1");
  });
});

describe("remember", () => {
  it("saves under the session's agency with the normalised key, logs it, and never creates a link", async () => {
    const out = await svc.remember(agent, { supplierText: "  Easyjet  Holidays Limited ", tourOperatorId: "op-1" }, NOW);
    expect(h.link.assertOperatorsLinked).toHaveBeenCalledWith({ orgId: "org-1" }, ["op-1"]);
    expect(h.repo.upsert).toHaveBeenCalledWith({ orgId: "org-1", supplierKey: "easyjet holidays", supplierText: "Easyjet Holidays Limited", tourOperatorId: "op-1", createdBy: "u1", now: NOW });
    expect(h.activity).toHaveBeenCalledWith(agent, "isell.operator_alias.saved", expect.objectContaining({ type: "isell_operator_alias" }), expect.any(Object));
    expect(out).toEqual([{ id: "al-1", supplierText: "Easyjet Holidays Limited", operatorId: "op-1", operatorName: "easyJet", createdAt: NOW.toISOString() }]);
  });
  it("refuses an operator the agency has not linked (nothing saved)", async () => {
    h.link.assertOperatorsLinked.mockRejectedValue(new AppError("not in list", 400));
    await expect(svc.remember(agent, { supplierText: "Jet2", tourOperatorId: "op-9" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.repo.upsert).not.toHaveBeenCalled();
  });
  it("refuses empty supplier text and roles that may not use the import", async () => {
    await expect(svc.remember(agent, { supplierText: "   ", tourOperatorId: "op-1" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    for (const roles of [["homeworker"], ["agent", "homeworker"], ["referral_agent"], ["social_media_manager"]] as const) {
      await expect(svc.remember(scopeOf({ orgRole: roles[0], orgRoles: [...roles] }), { supplierText: "Jet2", tourOperatorId: "op-1" }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(h.repo.upsert).not.toHaveBeenCalled();
  });
});

describe("list and remove", () => {
  it("the owner and shop managers list their own agency's remembered operators; agents may not", async () => {
    expect(await svc.list(admin)).toHaveLength(1);
    expect(await svc.list(manager)).toHaveLength(1);
    expect(h.repo.list).toHaveBeenCalledWith("org-1");
    await expect(svc.list(agent)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("only the owner removes one, within their agency, and it is logged", async () => {
    await svc.remove(admin, "al-1");
    expect(h.repo.remove).toHaveBeenCalledWith("org-1", "al-1");
    expect(h.activity).toHaveBeenCalledWith(admin, "isell.operator_alias.removed", expect.any(Object), expect.any(Object));
    await expect(svc.remove(manager, "al-1")).rejects.toMatchObject({ statusCode: 403 });
  });
  it("404 for one that is not in this agency", async () => {
    h.repo.remove.mockResolvedValue(null);
    await expect(svc.remove(admin, "al-other")).rejects.toMatchObject({ statusCode: 404 });
  });
});
