import type { TeamOverview, TeamOverviewShop, TeamRow } from "../types";

export type KpiTone = "gold" | "white" | "good" | "bad";

export interface TeamKpi {
  key: "members" | "working" | "invites" | "shops";
  label: string;
  value: string;
  sub: string;
  tone: KpiTone;
}

/** A shop with nobody assigned is never covered, whatever the flag says. */
export function shopCovered(shop: TeamOverviewShop): boolean {
  return shop.people.length > 0 && shop.covered;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

function joinNames(names: string[]): string {
  return names.join(", ");
}

/** The four hero figures. The shops figure needs the overview; without it that tile shows a dash. */
export function buildKpis(rows: TeamRow[], overview: TeamOverview | undefined): TeamKpi[] {
  // Only people we have data for: a branch manager's roster is org-wide but the overview is their own shop.
  const members = rows.filter((r) => r.kind === "member" && r.inScope);
  const homeworkers = members.filter((r) => r.homeworker).length;
  const working = members.filter((r) => r.status === "active");
  const off = members.filter((r) => r.status === "off");
  const invites = rows.filter((r) => r.kind === "invite");

  const kpis: TeamKpi[] = [
    {
      key: "members",
      label: "Team members",
      value: String(members.length),
      sub: `${members.length - homeworkers} in shops · ${homeworkers} homeworkers`,
      tone: "gold",
    },
    {
      key: "working",
      label: "Working today",
      value: overview ? String(working.length) : "–",
      sub: !overview ? "" : off.length > 0 ? `${joinNames(off.map((r) => firstName(r.name)))} off today` : "Everyone is in",
      tone: "white",
    },
    { key: "invites", label: "Invites waiting", value: String(invites.length), sub: "Not yet accepted", tone: "white" },
  ];

  if (!overview) {
    kpis.push({ key: "shops", label: "Shops covered today", value: "–", sub: "", tone: "white" });
    return kpis;
  }
  const shops = overview.shops;
  const short = shops.filter((s) => !shopCovered(s));
  const covered = shops.length - short.length;
  let sub = "Every shop has someone in";
  if (shops.length === 0) sub = "No shops yet";
  else if (short.length > 0) sub = `${joinNames(short.map((s) => s.name))} ${short.length === 1 ? "needs" : "need"} cover`;
  kpis.push({
    key: "shops",
    label: "Shops covered today",
    value: `${covered} of ${shops.length}`,
    sub,
    tone: shops.length === 0 ? "white" : short.length > 0 ? "bad" : "good",
  });
  return kpis;
}

/** The people line for one shop: "Name · Name (off) · Name (also at Other)". */
export function shopPeopleLine(shop: TeamOverviewShop): string {
  if (shop.people.length === 0) return "No one assigned";
  return shop.people
    .map((p) => {
      if (p.offToday) return `${p.name} (off)`;
      return p.otherShops.length > 0 ? `${p.name} (also at ${p.otherShops.join(", ")})` : p.name;
    })
    .join(" · ");
}
