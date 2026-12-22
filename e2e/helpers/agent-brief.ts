/**
 * Helpers for the Agent brief specs (e2e/daily-brief/agent-brief*.spec.ts): the brief as the page asks for it.
 */
import type { Page } from "@playwright/test";
import { dataOf } from "./deals";
import { expect } from "./fixtures";

export const AB = "/api/v2/agent-brief";

export interface AgentBriefPayload {
  day: string;
  date: string;
  agent: { id: string; name: string; firstName: string; role: string; base: string; onlineSince: string | null };
  switcher: Array<{ id: string; name: string; lateCount: number }>;
  kpis: { dayProfit: number; dayBookings: number };
  bookings: Array<{ id: string; profit: number; price: number; payment: string }>;
  quotes: Array<{ id: string; profit: number; price: number; status: string }>;
  tasks: { items: Array<{ id: string; title: string; daysLate: number }> };
  payments: Array<{ bookingId: string; amount: number; daysOverdue: number }>;
  note: { body: string; updatedAt: string | null };
}

/** The brief of one person, read as whoever the page is signed in as. */
export async function fetchAgentBrief(page: Page, userId: string, day: "today" | "yesterday" = "today"): Promise<AgentBriefPayload> {
  return dataOf<AgentBriefPayload>(await page.request.get(`${AB}/${userId}?day=${day}`, { timeout: 60_000 }), 200);
}

/** Opens a person's brief and waits for it to load. */
export async function openAgentBrief(page: Page, userId: string, query = ""): Promise<void> {
  await page.goto(`/agency/daily-brief/agents/${userId}${query}`);
  await expect(page.getByTestId("agent-brief-page")).toBeVisible({ timeout: 90_000 });
}
