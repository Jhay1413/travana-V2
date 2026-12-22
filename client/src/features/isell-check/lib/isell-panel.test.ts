import { describe, expect, it } from "vitest";
import {
  isWaitingForIsell,
  checkedLine,
  costingsFigures,
  requestButtonState,
  withManualRequest,
  comparisonValue,
  depositLine,
  disagreements,
  email,
  fullCheckFlags,
  paidLabel,
  bookingDetailsNote,
  hotelLine,
  partyLine,
  scopeLabel,
  flagMessages,
  pounds,
  reasonLabel,
  requestState,
  shortDay,
  stamp,
  statusLine,
  dueDay,
} from "./isell-panel";
import type { IsellComparisonLine, IsellRequestView } from "../types";

const request = (over: Partial<IsellRequestView> = {}): IsellRequestView => ({
  id: "r1",
  reason: "after_booking",
  targetDate: "2026-12-16",
  firstRequestedOn: "2026-12-18",
  requestedAt: "2026-12-18T09:00:00.000Z",
  status: "open",
  attempts: 0,
  dispatchStatus: "sent",
  ...over,
});

describe("pounds and dates", () => {
  it("formats whole pence", () => {
    expect(pounds(0)).toBe("£0");
    expect(pounds(50000)).toBe("£500");
    expect(pounds(128508)).toBe("£1,285.08");
    expect(pounds(5)).toBe("£0.05");
  });

  it("formats days and stamps, and survives bad input", () => {
    expect(shortDay("2026-11-26")).toBe("26 Nov 2026");
    expect(shortDay("2026-12-18T09:18:00.000Z")).toBe("18 Dec 2026");
    expect(shortDay(null)).toBe("");
    expect(shortDay("nonsense")).toBe("");
    expect(stamp("2026-12-18T09:18:00.000Z")).toContain("09:18");
    expect(stamp("2026-06-18T09:18:00.000Z")).toContain("10:18"); // BST
    expect(stamp("garbage")).toBe("");
  });
});

describe("no iSell due date", () => {
  it("states the balance only, never due or overdue", () => {
    expect(statusLine({ balanceStatus: null, balanceDuePence: 144711 })).toEqual({ text: "Balance £1,447.11", tone: "due" });
  });

  it("shows a missing due date as Not set", () => {
    expect(dueDay(null)).toBe("Not set");
    expect(dueDay("2027-07-14")).toBe("14 Jul 2027");
  });
});

describe("statusLine", () => {
  it("Paid, Balance Due £X, Balance overdue £X", () => {
    expect(statusLine({ balanceStatus: "paid", balanceDuePence: 0 })).toEqual({ text: "Paid", tone: "paid" });
    expect(statusLine({ balanceStatus: "due", balanceDuePence: 128508 })).toEqual({ text: "Balance Due £1,285.08", tone: "due" });
    expect(statusLine({ balanceStatus: "overdue", balanceDuePence: 50000 })).toEqual({ text: "Balance overdue £500", tone: "overdue" });
  });
});

describe("depositLine", () => {
  it("leaves out what is not known", () => {
    expect(depositLine({ depositPaidPence: 50000, depositMethod: "Cash", depositDate: "2026-11-26" })).toBe("£500 by Cash on 26 Nov 2026");
    expect(depositLine({ depositPaidPence: 50000, depositMethod: null, depositDate: null })).toBe("£500");
    expect(depositLine({ depositPaidPence: 0, depositMethod: "Visa Debit", depositDate: null })).toBe("£0 by Visa Debit");
  });
});

describe("flagMessages", () => {
  it("server flags first, then Grok's, de-duplicated ignoring case, no blanks", () => {
    const out = flagMessages({
      serverFlags: [{ code: "costings_deposit_mismatch", message: "Costings deposit differs from the deposit paid on Receipts" }],
      grokFlags: ["No email address shown", "  no email address shown ", "", "Costings deposit differs from the deposit paid on Receipts"],
    });
    expect(out).toEqual(["Costings deposit differs from the deposit paid on Receipts", "No email address shown"]);
  });

  it("an unknown code still reads as its message", () => {
    expect(flagMessages({ serverFlags: [{ code: "x", message: "x" }], grokFlags: [] })).toEqual(["x"]);
  });
});

describe("comparison", () => {
  const lines: IsellComparisonLine[] = [
    { field: "total", label: "Total price", ours: 178508, theirs: 178508, unit: "pence", differs: false },
    { field: "paid", label: "Paid so far", ours: 60000, theirs: 50000, unit: "pence", differs: true },
    { field: "dueDate", label: "Balance due date", ours: "2027-01-30", theirs: "2027-02-06", unit: "date", differs: true },
    { field: "stillToPay", label: "Still to pay", ours: null, theirs: 128508, unit: "pence", differs: true },
  ];

  it("shows pence as pounds, dates as days and missing as Not set", () => {
    expect(comparisonValue(lines[1], "ours")).toBe("£600");
    expect(comparisonValue(lines[1], "theirs")).toBe("£500");
    expect(comparisonValue(lines[2], "theirs")).toBe("6 Feb 2027");
    expect(comparisonValue(lines[3], "ours")).toBe("Not set");
  });

  it("picks only the disagreements", () => {
    expect(disagreements(lines).map((l) => l.field)).toEqual(["paid", "dueDate", "stillToPay"]);
    expect(disagreements(null)).toEqual([]);
  });
});

describe("requestState", () => {
  it("is null when Travana never asked", () => {
    expect(requestState([])).toBeNull();
  });

  it("an open request is waiting, with how often it was asked", () => {
    expect(requestState([request()])).toEqual({ text: "Check requested on 18 Dec 2026, waiting for iSell", tone: "waiting" });
    expect(requestState([request({ attempts: 2 })])?.text).toContain("asked 2 times");
    expect(requestState([request({ attempts: 1 })])?.text).toContain("asked 1 time,");
  });

  it("an expired request is 'no reply'", () => {
    expect(requestState([request({ status: "no_reply", attempts: 3 })])).toEqual({ text: "iSell could not be read for the check requested on 18 Dec 2026", tone: "no_reply" });
  });

  it("an answered request is done, and an open one wins over an older no reply", () => {
    expect(requestState([request({ status: "fulfilled" })])?.tone).toBe("done");
    expect(requestState([request({ id: "new" }), request({ id: "old", status: "no_reply" })])?.tone).toBe("waiting");
  });
});

describe("costings figures", () => {
  const latest = {
    depositPaidPence: 50000,
    depositMethod: "Cash",
    depositDate: "2026-11-26",
    balanceDuePence: 128508,
    balanceStatus: "due" as const,
    paymentDueDate: "2027-01-30",
  };

  it("deposit with method and date, balance with its derived status and the iSell due date", () => {
    expect(costingsFigures(latest as never)).toEqual({
      depositAmount: "£500",
      depositDetail: "by Cash on 26 Nov 2026",
      balanceAmount: "£1,285.08",
      balanceStatus: { text: "Balance Due £1,285.08", tone: "due" },
      dueText: "iSell due date 30 Jan 2027",
    });
  });

  it("paid and overdue, and a deposit with no method or date", () => {
    expect(costingsFigures({ ...latest, balanceStatus: "paid", balanceDuePence: 0 } as never).balanceStatus.text).toBe("Paid");
    expect(costingsFigures({ ...latest, balanceStatus: "overdue" } as never).balanceStatus).toEqual({ text: "Balance overdue £1,285.08", tone: "overdue" });
    expect(costingsFigures({ ...latest, depositMethod: null, depositDate: null } as never).depositDetail).toBe("");
  });
});

describe("checkedLine", () => {
  const now = new Date("2026-12-18T10:30:00Z");
  it("not checked yet, checked, and a waiting request wins", () => {
    expect(checkedLine(null, [], now)).toBe("Not checked yet");
    expect(checkedLine({ checkedAt: "2026-12-15T13:15:00.000Z" }, [], now)).toBe("Checked 15 Dec 2026");
    expect(checkedLine({ checkedAt: "2026-12-15T13:15:00.000Z" }, [request({ requestedAt: "2026-12-18T10:20:00.000Z" })], now)).toBe("Check requested 10 min ago");
    expect(checkedLine(null, [request({ requestedAt: "2026-12-18T07:00:00.000Z" })], now)).toContain("18 Dec 2026");
  });
  it("a fulfilled or expired request does not show as waiting", () => {
    expect(checkedLine(null, [request({ status: "no_reply" })], now)).toBe("Not checked yet");
    expect(checkedLine(null, [request({ status: "fulfilled" })], now)).toBe("Not checked yet");
  });
});

describe("requestButtonState", () => {
  const now = new Date("2026-12-18T10:30:00Z");
  const manual = (minutesBefore: number) => request({ reason: "manual", requestedAt: new Date(now.getTime() - minutesBefore * 60_000).toISOString() });

  it("enabled with nothing in the way", () => {
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [], now })).toEqual({ disabled: false, tooltip: null, label: "Check iSell now" });
  });
  it("no HAY reference, then no iSell login", () => {
    expect(requestButtonState({ hasHaysRef: false, grokSetUp: false, requests: [], now })).toMatchObject({ disabled: true, tooltip: "Add a HAY reference to this booking first" });
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: false, requests: [], now })).toMatchObject({ disabled: true, tooltip: "Save your iSell login on the Integrations page" });
  });
  it("the server's block (platform paused or not connected, plan) is the tooltip and disables it, after the HAY check", () => {
    const paused = "iSell paused: Travana needs a login code — contact support";
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: false, blockedMessage: paused, requests: [], now })).toEqual({ disabled: true, tooltip: paused, label: "Check iSell now" });
    expect(requestButtonState({ hasHaysRef: false, grokSetUp: false, blockedMessage: paused, requests: [], now }).tooltip).toBe("Add a HAY reference to this booking first");
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, blockedMessage: null, requests: [], now }).disabled).toBe(false);
  });
  it("requested in the last 10 minutes: disabled and says how long ago; from 10 minutes it is enabled again", () => {
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [manual(3)], now })).toEqual({ disabled: true, tooltip: "Requested 3 min ago", label: "Requested 3 min ago" });
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [manual(0)], now }).label).toBe("Requested 1 min ago");
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [manual(10)], now }).disabled).toBe(false);
  });
  it("a fresh manual request that is still not_configured (routine off, waiting to be pulled) disables it at once", () => {
    const fresh = request({ reason: "manual", status: "open", attempts: 0, dispatchStatus: "not_configured", requestedAt: now.toISOString() });
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [fresh], now })).toEqual({ disabled: true, tooltip: "Requested 1 min ago", label: "Requested 1 min ago" });
  });
  it("a request stamped slightly in the future (the server's clock is ahead of the browser's) still counts as just requested", () => {
    const ahead = request({ reason: "manual", requestedAt: new Date(now.getTime() + 45_000).toISOString() });
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [ahead], now })).toMatchObject({ disabled: true, label: "Requested 1 min ago" });
    // A wildly different clock (more than the 10 minute window ahead) is not trusted.
    const wild = request({ reason: "manual", requestedAt: new Date(now.getTime() + 11 * 60_000).toISOString() });
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [wild], now }).disabled).toBe(false);
  });
  it("only manual requests count (the daily ones do not block it)", () => {
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: [request({ reason: "after_booking", requestedAt: now.toISOString() })], now }).disabled).toBe(false);
  });
});

describe("withManualRequest", () => {
  const view = { latest: null, history: [], comparison: null, requests: [request({ id: "old" })], grokSetUp: true };
  const result = { requestedAt: "2026-12-18T10:30:00.000Z", dispatched: false, dispatchStatus: "not_configured" as const };

  it("puts an open manual request first, from the POST reply, and keeps the others", () => {
    const out = withManualRequest(view, result);
    expect(out.requests.map((r) => r.id)).toEqual(["pending-manual-2026-12-18T10:30:00.000Z", "old"]);
    expect(out.requests[0]).toMatchObject({ reason: "manual", status: "open", requestedAt: result.requestedAt, targetDate: "2026-12-18", dispatchStatus: "not_configured" });
    // The helper now sees it: the button is disabled straight away and the line says a check was requested.
    const now = new Date("2026-12-18T10:30:20.000Z");
    expect(requestButtonState({ hasHaysRef: true, grokSetUp: true, requests: out.requests, now }).label).toBe("Requested 1 min ago");
    expect(checkedLine(null, out.requests, now)).toBe("Check requested 1 min ago");
  });

  it("replaces an older manual row of the same day instead of stacking two", () => {
    const first = withManualRequest(view, result);
    const second = withManualRequest(first, { ...result, requestedAt: "2026-12-18T10:45:00.000Z" });
    expect(second.requests.filter((r) => r.reason === "manual")).toHaveLength(1);
    expect(second.requests[0].requestedAt).toBe("2026-12-18T10:45:00.000Z");
  });
});

describe("misc wording", () => {
  it("email and reason", () => {
    expect(email({ emailPresent: true })).toBe("Email on file in iSell");
    expect(email({ emailPresent: false })).toBe("No email address in iSell");
    expect(email({ emailPresent: null })).toBe("");
    expect(reasonLabel("after_booking")).toBe("After booking");
    expect(reasonLabel("pre_balance")).toBe("Before balance due");
    expect(reasonLabel("manual")).toBe("Manual");
  });
});

describe("overview checks and the merged panel", () => {
  it("labels an overview check and nothing else", () => {
    expect(scopeLabel({ scope: "overview" })).toBe("Overview");
    expect(scopeLabel({ scope: "full" })).toBe("");
    expect(scopeLabel({ scope: "receipts" })).toBe("Receipts");
  });

  it("says where the booking details come from", () => {
    expect(bookingDetailsNote({ checkedAt: "2026-12-15T13:15:00.000Z" })).toBe("Booking details from the full check on 15 Dec 2026");
    expect(bookingDetailsNote(null)).toBe("Overview check only — no booking details read");
  });

  it("formats party and hotel, and copes with nulls", () => {
    expect(partyLine({ adults: 2, children: 1, infants: 1, total: 4 })).toBe("4 (2 adults, 1 child, 1 infant)");
    expect(partyLine(null)).toBe("");
    expect(hotelLine({ hotelName: "Flamingo", resort: "Benidorm" })).toBe("Flamingo, Benidorm");
    expect(hotelLine({ hotelName: null, resort: null })).toBe("");
    expect(hotelLine(null)).toBe("");
  });

  it("an overview check with no method or date reads as just the amount", () => {
    expect(depositLine({ depositPaidPence: 50000, depositMethod: null, depositDate: null })).toBe("£500");
  });

  it("a comparison line with no iSell figure shows Not set and does not differ", () => {
    const line: IsellComparisonLine = { field: "total", label: "Total price", ours: 178508, theirs: null, unit: "pence", differs: false };
    expect(comparisonValue(line, "theirs")).toBe("Not set");
    expect(disagreements([line])).toEqual([]);
  });
});

describe("fullCheckFlags and paidLabel", () => {
  const v = (id: string, serverFlags: string[], grokFlags: string[] = []) => ({ id, checkedAt: "2026-12-15T13:15:00.000Z", serverFlags: serverFlags.map((m) => ({ code: m, message: m })), grokFlags });
  it("shows the full check's flags under its date, without repeating what latest already shows", () => {
    const out = fullCheckFlags(v("o1", ["Due after departure"]), v("f1", ["Passenger numbers do not add up", "Due after departure"], ["No email"]));
    expect(out).toEqual({ heading: "From the full check on 15 Dec 2026", flags: ["Passenger numbers do not add up", "No email"] });
  });
  it("is null when latest is the full check, there is no full check, or nothing is new", () => {
    expect(fullCheckFlags(v("f1", ["x"]), v("f1", ["x"]))).toBeNull();
    expect(fullCheckFlags(v("o1", []), null)).toBeNull();
    expect(fullCheckFlags(v("o1", ["A"]), v("f1", ["a"]))).toBeNull();
  });
  it("labels the paid figure by scope", () => {
    expect(paidLabel({ scope: "overview" })).toBe("Paid so far");
    expect(paidLabel({ scope: "full" })).toBe("Deposit paid");
    expect(paidLabel({ scope: "receipts" })).toBe("Paid so far");
  });
});

describe("isWaitingForIsell (the panel polls only while this is true)", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  const req = (status: "open" | "fulfilled" | "no_reply", minutesAgo: number) => ({ status, requestedAt: new Date(now.getTime() - minutesAgo * 60_000).toISOString() });

  it("is true for an open request made in the last 15 minutes", () => {
    expect(isWaitingForIsell([req("open", 1)], now)).toBe(true);
    expect(isWaitingForIsell([req("fulfilled", 1), req("open", 14)], now)).toBe(true);
  });

  it("is false once answered, for an old open request, or with nothing asked", () => {
    expect(isWaitingForIsell([req("fulfilled", 1)], now)).toBe(false);
    expect(isWaitingForIsell([req("no_reply", 1)], now)).toBe(false);
    expect(isWaitingForIsell([req("open", 16)], now)).toBe(false);
    expect(isWaitingForIsell([], now)).toBe(false);
    expect(isWaitingForIsell(undefined, now)).toBe(false);
    expect(isWaitingForIsell([{ status: "open", requestedAt: "not a date" }], now)).toBe(false);
  });
});
