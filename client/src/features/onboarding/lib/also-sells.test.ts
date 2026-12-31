import { describe, expect, it } from "vitest";
import { loadDraft, draftKey } from "../state/onboarding-draft";
import { planAgentInvites, planTeamInvites, type ValidPerson } from "./invite-plan";
import { canAlsoSell, toShopInput } from "./rows";
import { HOMEWORKER_SHOP } from "./roles";
import { agentSchema, shopSchema } from "./schemas";

const person = (over: Partial<ValidPerson> = {}): ValidPerson => ({
  id: "r1", firstName: "Mo", lastName: "Manager", email: "mo@x.com", role: "branch_manager", ...over,
});

describe("Also sells in the invite plan", () => {
  it("is sent for a ticked Branch Manager, single and multi shop", () => {
    expect(planAgentInvites([person({ alsoSells: true })], "b1", null)[0]?.body).toMatchObject({ alsoSells: true });
    expect(planTeamInvites([person({ alsoSells: true, shop: "b2" })], null, null)[0]?.body).toMatchObject({ alsoSells: true, branchId: "b2" });
  });

  it("is left out when unticked, when the role is Agent and for a homeworker", () => {
    const bodies = [
      planAgentInvites([person()], "b1", null),
      planAgentInvites([person({ role: "agent", alsoSells: true })], "b1", null),
      planTeamInvites([person({ alsoSells: true, shop: HOMEWORKER_SHOP })], 50, null),
    ].map((planned) => planned[0]?.body);
    for (const body of bodies) expect(body).not.toHaveProperty("alsoSells");
  });
});

describe("Also sells in rows, schemas and shops", () => {
  it("is offered only to a Branch Manager in a shop", () => {
    expect(canAlsoSell("Branch Manager", false)).toBe(true);
    expect(canAlsoSell("Agent", false)).toBe(false);
    expect(canAlsoSell("Branch Manager", true)).toBe(false);
  });

  it("survives validation", () => {
    const row = { firstName: "Mo", lastName: "M", email: "mo@x.com", role: "Branch Manager", alsoSells: true };
    expect(agentSchema.parse(row).alsoSells).toBe(true);
  });

  it("goes to the API only with a manager email", () => {
    const shop = { name: "Leeds", phone: "0113 000 0000", address: "1 Briggate", email: "l@x.com", managerAlsoSells: true };
    expect(toShopInput(shopSchema.parse({ ...shop, managerEmail: "m@x.com" }))).toHaveProperty("managerAlsoSells", true);
    expect(toShopInput(shopSchema.parse({ ...shop, managerEmail: "" }))).not.toHaveProperty("managerAlsoSells");
  });

  it("loads a draft saved before the tick existed", () => {
    const draft = {
      version: 1, step: "agents", business: {}, commission: "", shops: [], team: [],
      agents: [{ id: "a", firstName: "", lastName: "", email: "", shop: "", role: "Branch Manager" }],
    };
    const storage = { getItem: (k: string) => (k === draftKey("u1") ? JSON.stringify(draft) : null), setItem: () => {}, removeItem: () => {} };
    expect(loadDraft(storage, "u1")?.agents[0]?.alsoSells).toBeUndefined();
    expect(loadDraft(storage, "u1")?.agents).toHaveLength(1);
  });
});
