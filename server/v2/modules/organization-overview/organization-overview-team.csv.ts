import { guardFormula, quoteCell } from "../tour-operator/tour-operator-csv";
import type { PeriodFigures, TeamSalesResponse } from "./organization-overview-team.types";

export const TEAM_SALES_CSV_HEADERS = [
  "Name",
  "Type",
  "Branch",
  "Profit today",
  "Sales today",
  "Bookings today",
  "Profit this week",
  "Sales this week",
  "Bookings this week",
  "Profit this month",
  "Sales this month",
  "Bookings this month",
  "Avg profit per booking",
  "Month target",
  "To go",
] as const;

const money = (n: number): string => n.toFixed(2);

function figures(p: PeriodFigures): string[] {
  return [money(p.profit), money(p.sales), String(p.bookings)];
}

/** UTF-8 with BOM, CRLF, RFC 4180 quoting, formula-injection guard on every cell. */
export function buildTeamSalesCsv(data: TeamSalesResponse): string {
  const lines: string[][] = [[...TEAM_SALES_CSV_HEADERS]];
  for (const r of data.rows) {
    lines.push([
      r.name,
      r.isHomeworker ? "Homeworker" : "Shop staff",
      r.branches.map((b) => b.name).join("; "),
      ...figures(r.today),
      ...figures(r.week),
      ...figures(r.month),
      money(r.avgPerBooking),
      r.target > 0 ? money(r.target) : "",
      r.target > 0 ? money(r.toGo) : "",
    ]);
  }
  // No "Other / unassigned" row: every deal is expected to have an owner. The total is still the server's true
  // total, so any unassigned figures stay in it (rows may then add up to less than the total).
  const t = data.totals;
  lines.push([
    "Team total",
    "",
    "",
    ...figures(t.today),
    ...figures(t.week),
    ...figures(t.month),
    money(t.avgPerBooking),
    t.target > 0 ? money(t.target) : "",
    t.target > 0 ? money(t.toGo) : "",
  ]);
  const body = lines.map((cells) => cells.map((c) => quoteCell(guardFormula(c))).join(",")).join("\r\n");
  return `﻿${body}\r\n`;
}

/** Lower-case letters, digits and hyphens only, at most 40 characters; empty when nothing usable is left. */
export function slugifyBranchName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

/** team-sales-YYYY-MM-DD.csv, or team-sales-{branch-slug}-YYYY-MM-DD.csv for a branch view. */
export function teamSalesFilename(ymd: string, branchName?: string | null): string {
  const slug = branchName ? slugifyBranchName(branchName) : "";
  return slug ? `team-sales-${slug}-${ymd}.csv` : `team-sales-${ymd}.csv`;
}
