/**
 * Recording side of the QA journey (new-agency-journey.spec.ts). A `check` never stops the journey: a failed one is
 * written to e2e-results/qa/observations.jsonl and, unless it names a confirmed bug, fails the last test of the file.
 * Console errors, failed requests and slow actions are written to the same file.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type Page } from "@playwright/test";
import { E2E_STATE_DIR } from "../helpers/env";

export const QA_DIR = path.join(E2E_STATE_DIR, "qa");
const LOG = path.join(QA_DIR, "observations.jsonl");
const SERVER_LOG = path.join(E2E_STATE_DIR, "..", "test-results", "e2e-server.log");
export const SLOW_MS = 3_000;

export interface Observation {
  kind: "check-failed" | "known-bug" | "console" | "request" | "slow" | "note";
  step: string;
  what: string;
  detail?: string;
}

export function resetObservations(): void {
  mkdirSync(QA_DIR, { recursive: true });
  writeFileSync(LOG, "");
}

export function note(o: Observation): void {
  mkdirSync(QA_DIR, { recursive: true });
  appendFileSync(LOG, JSON.stringify(o) + "\n");
}

export function observations(): Observation[] {
  return readFileSync(LOG, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Observation);
}

const clean = (s: string): string => s.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 700);

/** Runs a check. `knownBug` marks a confirmed product bug: it is annotated and does not fail the run. */
export async function check(step: string, what: string, fn: () => Promise<unknown>, knownBug?: string): Promise<boolean> {
  try {
    await fn();
    if (knownBug) note({ kind: "note", step, what: `FIXED? known bug now passes: ${knownBug}` });
    return true;
  } catch (err) {
    note({ kind: knownBug ? "known-bug" : "check-failed", step, what, detail: clean((err as Error).message) });
    if (knownBug) test.info().annotations.push({ type: "known-bug", description: `${step}: ${knownBug}` });
    return false;
  }
}

/** Times an action (click plus its visible result). Over SLOW_MS is recorded. */
export async function timed(step: string, what: string, fn: () => Promise<unknown>): Promise<void> {
  const start = Date.now();
  await fn();
  const ms = Date.now() - start;
  if (ms > SLOW_MS) note({ kind: "slow", step, what, detail: `${ms} ms` });
}

/** Records console errors, page errors and 4xx/5xx answers of this page under the current step. */
export function watch(page: Page, step: () => string): void {
  page.on("pageerror", (e) => note({ kind: "console", step: step(), what: "uncaught page error", detail: clean(e.message) }));
  page.on("console", (m) => {
    // "Failed to load resource" repeats what the response listener records with the URL; blocked fonts are the harness.
    if (m.type() === "error" && !/Failed to load resource|ERR_BLOCKED_BY_CLIENT/.test(m.text())) {
      note({ kind: "console", step: step(), what: "console error", detail: clean(m.text()) });
    }
  });
  page.on("response", (r) => {
    // Signed-out pages ask who is signed in and get 401: expected.
    if (r.status() === 401 && new URL(r.url()).pathname === "/api/auth/user") return;
    if (r.status() >= 400) note({ kind: "request", step: step(), what: `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}` });
    else if (r.request().timing().responseStart > SLOW_MS && new URL(r.url()).pathname.startsWith("/api/")) {
      note({ kind: "slow", step: step(), what: `${r.request().method()} ${new URL(r.url()).pathname}`, detail: `${Math.round(r.request().timing().responseStart)} ms` });
    }
  });
}

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(QA_DIR, `${name}.png`), fullPage: true }).catch(() => {});
}

/** The link in the newest "email" to this address, as the console email provider printed it. */
export async function emailedLink(to: string, pathPart: string): Promise<string> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const log = readFileSync(SERVER_LOG, "utf8");
    const at = log.toLowerCase().lastIndexOf(`to:      ${to.toLowerCase()}`);
    if (at >= 0) {
      const block = log.slice(at, log.indexOf("───────", at + 20));
      const m = block.match(new RegExp(`https?://[^\\s"'<>]*${pathPart}[^\\s"'<>]*`));
      if (m) return m[0].replace(/&amp;/g, "&");
    }
    if (Date.now() > deadline) throw new Error(`no email with a ${pathPart} link was printed for ${to}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
