import * as cheerio from "cheerio";
import type { IsellReaderReceipt, IsellReaderRefund } from "@shared/isell-check/isell-reader.contract";
import { IsellReaderError } from "./isell-reader.errors";

// Pure parsing of the iSell pages the reader is allowed to read. Everything is found by LABEL or COLUMN HEADER, never by
// position, and a missing label or header throws site_changed (fail closed). Raw HTML never leaves this file: not in an
// error, not in a return value. Card numbers, expiry, auth codes, customer, contact and consultant names are never read.

export type Cheerio$ = cheerio.CheerioAPI;
export type Sel = ReturnType<Cheerio$>;

export const clean = (s: string): string => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
export const changed = (detail: string): IsellReaderError => new IsellReaderError("site_changed", detail);

/**
 * iSell's "Access Blocked" page (seen live 21 Dec 2026 at /backoffice/boblocked.pl, and in place of search results): the login
 * may not open that part or that booking. Read as no_access for this booking, never as a changed site.
 */
export function assertNotBlocked($: Cheerio$): void {
  const text = clean($("body").text());
  // No word boundaries: on the real page the heading text runs into the text before it ("...MainAccess Blocked").
  if (/Access\s*Blocked/i.test(text) && /do not have permission/i.test(text)) {
    throw new IsellReaderError("no_access", "iSell says this login may not open this booking");
  }
}

// ---------- money and dates ----------

/**
 * "£1,320.40" to whole pence. A single LEADING minus ("-£5.00") or brackets ("(£5.00)") give NEGATIVE pence (callers route a
 * negative to a flag, never to a payment). A second minus, a minus after the pound sign, or anything else is null.
 */
export function parseMoneyToPence(raw: string): number | null {
  let text = clean(raw);
  let negative = false;
  const bracket = /^\((.*)\)$/.exec(text);
  if (bracket) {
    negative = true;
    text = bracket[1].trim();
  } else if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1).trim();
  }
  const m = /^£?\s*(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/.exec(text);
  if (!m) return null;
  const pence = Number(m[1].replace(/,/g, "")) * 100 + Number(m[2]);
  return negative ? -pence : pence;
}

/** "DD/MM/YYYY" (an optional " HH:MM" is ignored) to "YYYY-MM-DD", or null when it is not a real date. */
export function parseUkDate(raw: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+\d{1,2}:\d{2})?$/.exec(clean(raw));
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

// ---------- login page and page state ----------

export interface ParsedLoginForm {
  /** The path of the form's action (host and query are ignored: the client only ever posts to its allowlisted login path). */
  actionPath: string;
  /** Every hidden input of the form, by name. */
  hidden: Record<string, string>;
  usernameField: string;
  passwordField: string;
  submit: { name: string; value: string } | null;
  /** The a#enable-isell-auth link that reveals the username/password fields (informational). */
  hasPasswordLoginLink: boolean;
}

export function parseLoginPage(html: string): ParsedLoginForm {
  const $ = cheerio.load(html);
  const password = $('input[type="password"]').first();
  const form = password.closest("form");
  if (password.length === 0 || form.length === 0) throw changed("login form not found");
  const usernameField = form.find('input[type="text"]').first().attr("name");
  const passwordField = password.attr("name");
  if (!usernameField || !passwordField) throw changed("login fields not found");

  const hidden: Record<string, string> = {};
  form.find('input[type="hidden"]').each((_, el) => {
    const name = $(el).attr("name");
    if (name) hidden[name] = $(el).attr("value") ?? "";
  });
  const submitEl = form.find('input[type="submit"]').first();
  const submitName = submitEl.attr("name");
  let actionPath = "/extranet/login.pl";
  const action = form.attr("action");
  if (action) {
    try {
      actionPath = new URL(action, "https://placeholder.invalid/extranet/").pathname;
    } catch {
      throw changed("login form action unreadable");
    }
  }
  return {
    actionPath,
    hidden,
    usernameField,
    passwordField,
    submit: submitName ? { name: submitName, value: submitEl.attr("value") ?? "" } : null,
    hasPasswordLoginLink: $("a#enable-isell-auth").length > 0,
  };
}

export type IsellPageState = "logged_in" | "login_page" | "login_refused" | "locked" | "mfa" | "captcha" | "unknown";

const CAPTCHA_SELECTOR = ".g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*='recaptcha'], iframe[src*='hcaptcha'], [data-sitekey]";
const MFA_INPUT_SELECTOR = "input[name*='mfa' i], input[name*='otp' i], input[name*='totp' i], input[name*='verificationcode' i], input[name*='securitycode' i], input[autocomplete='one-time-code']";

/** What a page says about the login: are we in, was it refused, is a code or a captcha needed. */
export function detectState(html: string): IsellPageState {
  const $ = cheerio.load(html);
  const hasPassword = $('input[type="password"]').length > 0;
  if (!hasPassword && ($("input#bookingsearchreference").length > 0 || /Logged in as/i.test($("#footer").text()))) return "logged_in";

  const text = clean($("body").text()).toLowerCase();
  if ($(CAPTCHA_SELECTOR).length > 0 || /\bcaptcha\b/.test(text)) return "captcha";
  if ($(MFA_INPUT_SELECTOR).length > 0 || /verification code|authenticator app|two-factor|2-step|one-time (?:code|passcode)/.test(text)) return "mfa";

  if (hasPassword) {
    // The red notice paragraph under the fields holds iSell's own message ("Login failed ...").
    const message = clean($("p[style*='red']").first().text()).toLowerCase();
    if (/locked|too many|disabled|suspended/.test(message)) return "locked";
    if (message !== "") return "login_refused";
    return "login_page";
  }
  return "unknown";
}

/** The trading name in the footer ("Logged in as <login> / <trading name> (Logout)"), or null. */
export function parseFooterTradingName(html: string): string | null {
  const $ = cheerio.load(html);
  const m = /Logged in as\s+.+?\s\/\s(.+?)\s*\(\s*Logout/i.exec(clean($("#footer").text()));
  return m ? clean(m[1]) : null;
}

// ---------- search ----------

export type ParsedSearch = { kind: "none" } | { kind: "one"; bookingId: string; reference: string } | { kind: "many"; bookingIds: string[] };

/** The booking rows of a search results page (tr#r<id> with an "Edit Booking" link), narrowed to the exact reference. */
export function parseSearch(html: string, hayRef: string): ParsedSearch {
  const $ = cheerio.load(html);
  assertNotBlocked($);
  const header = $("tr.listheader").first();
  const rowEls = $("tr.listrow").filter((_, el) => /^r\d+$/.test($(el).attr("id") ?? ""));

  if (rowEls.length === 0) {
    const text = clean($("body").text());
    if (header.length > 0 || /no (?:portfolios|bookings|results)[^.]*found/i.test(text) || /Showing items 0 to 0/i.test(text)) return { kind: "none" };
    throw changed("search results not recognised");
  }

  const refIndex = headerIndex($, header, "Reference");
  if (refIndex < 0) throw changed("search column missing: Reference");
  const wanted = hayRef.trim().toUpperCase();
  const matches: { bookingId: string; reference: string }[] = [];
  rowEls.each((_, el) => {
    const row = $(el);
    const bookingId = /^r(\d+)$/.exec(row.attr("id") ?? "")?.[1];
    const editHref = row.find("a").filter((__, a) => clean($(a).text()) === "Edit Booking").first().attr("href") ?? "";
    const linkId = /[?&]id=(\d+)/.exec(editHref)?.[1];
    if (!bookingId || linkId !== bookingId) return;
    const reference = clean(row.children("td").eq(refIndex).text());
    if (reference.toUpperCase() === wanted) matches.push({ bookingId, reference });
  });
  const ids = Array.from(new Set(matches.map((m) => m.bookingId)));
  if (ids.length === 0) return { kind: "none" };
  if (ids.length === 1) return { kind: "one", bookingId: ids[0], reference: matches[0].reference };
  return { kind: "many", bookingIds: ids };
}

// ---------- receipts page ----------

export interface ParsedReceiptsPage {
  reference: string;
  bookedOn: string;
  departureDate: string;
  bookingStatus: string;
  dueDate: string | null;
  balanceDuePence: number;
  tradingName: string;
  branch: string;
  receipts: IsellReaderReceipt[];
  refunds: IsellReaderRefund[];
}

export function headerIndex($: Cheerio$, headerRow: Sel, name: string): number {
  let found = -1;
  headerRow.children("td, th").each((i, el) => {
    if (found < 0 && clean($(el).text()).toLowerCase() === name.toLowerCase()) found = i;
  });
  return found;
}

// ONLY these labels of the booking header are ever read (never Customer Name, Contact Name, Sales Consultant, ...).
const DETAIL_LABELS = new Set(["Portfolio Reference", "Booked On", "Departure Date", "Booking Status", "Due Date", "Balance Due", "Trading Name", "Branch"]);

/** label -> value of the whitelisted labels of the booking header table (td.detailslabel followed by its value cell). */
export function readDetails($: Cheerio$, labels: ReadonlySet<string> = DETAIL_LABELS): Map<string, string> {
  const map = new Map<string, string>();
  $("table.detailstable td.detailslabel").each((_, el) => {
    const label = clean($(el).text());
    if (!labels.has(label) || map.has(label)) return;
    map.set(label, clean($(el).next("td").text()));
  });
  return map;
}

// "Reference" is required (a layout check) but its free text is never returned or stored.
const RECEIPT_COLUMNS = ["ID", "Reference", "Date", "Payment Method", "Total Value", "Card Fee", "Unapportioned Amount"] as const;

export interface Section {
  /** The first listtable between the heading and the next heading, or null. */
  table: Sel | null;
  /** The section says "No ... found." */
  none: boolean;
}

/**
 * The section under a heading: only what sits between the heading and the NEXT heading (h1–h4) counts, so another section's
 * table is never taken. Null when no such heading exists.
 */
export function readSection($: Cheerio$, headingPattern: RegExp): Section | null {
  let section: Section | null = null;
  $("h1, h2, h3, h4").each((_, heading) => {
    if (section || !headingPattern.test(clean($(heading).text()))) return;
    const found: Section = { table: null, none: false };
    $(heading)
      .nextAll()
      .each((__, el) => {
        if (found.table) return false;
        if (/^h[1-4]$/i.test((el as { tagName?: string }).tagName ?? "")) return false;
        if ($(el).is("table.listtable")) {
          found.table = $(el);
          return false;
        }
        if (/^no\b.{0,60}\bfound\.?$/i.test(clean($(el).text()))) found.none = true;
        return undefined;
      });
    section = found;
  });
  return section;
}

function parseReceiptRows($: Cheerio$, table: Sel): IsellReaderReceipt[] {
  const header = table.find("tr.listheader").first();
  const idx = new Map<string, number>();
  for (const name of RECEIPT_COLUMNS) {
    const i = headerIndex($, header, name);
    if (i < 0) throw changed(`receipts column missing: ${name}`);
    idx.set(name, i);
  }
  const receipts: IsellReaderReceipt[] = [];
  table.find("tr.listrow").each((_, el) => {
    const cells = $(el).children("td");
    const cell = (name: string): string => clean(cells.eq(idx.get(name) ?? -1).text());
    const id = cell("ID");
    if (!/^\d+$/.test(id)) throw changed("receipt id not numeric");
    const date = parseUkDate(cell("Date"));
    const totalPence = parseMoneyToPence(cell("Total Value"));
    const cardFeePence = parseMoneyToPence(cell("Card Fee"));
    const unapportionedPence = parseMoneyToPence(cell("Unapportioned Amount"));
    if (!date) throw changed("receipt date unreadable");
    if (totalPence === null || cardFeePence === null || unapportionedPence === null) throw changed("receipt amount unreadable");
    receipts.push({ id, date, method: cell("Payment Method"), totalPence, cardFeePence, unapportionedPence });
  });
  return receipts;
}

function parseRefunds($: Cheerio$): IsellReaderRefund[] {
  const section = readSection($, /refund/i);
  if (!section) {
    // The real page has no refunds heading, only a "No refunds found." line when there are none.
    if (/no refunds found/i.test(clean($("body").text()))) return [];
    throw changed("refunds section not found");
  }
  if (!section.table) {
    if (section.none) return [];
    throw changed("refunds table not found");
  }
  const header = section.table.find("tr.listheader").first();
  const col = (...names: string[]): number => {
    for (const n of names) {
      const i = headerIndex($, header, n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const idI = col("ID");
  const amountI = col("Total Value", "Amount", "Value");
  if (idI < 0) throw changed("refunds column missing: ID");
  if (amountI < 0) throw changed("refunds column missing: amount");
  const dateI = col("Date");
  const methodI = col("Payment Method", "Method");
  const refunds: IsellReaderRefund[] = [];
  section.table.find("tr.listrow").each((_, el) => {
    const cells = $(el).children("td");
    const text = (i: number): string | null => (i < 0 ? null : clean(cells.eq(i).text()) || null);
    const id = text(idI);
    const amountPence = parseMoneyToPence(text(amountI) ?? "");
    if (!id || amountPence === null) throw changed("refund row unreadable");
    const dateRaw = text(dateI);
    refunds.push({ id, date: dateRaw ? parseUkDate(dateRaw) : null, method: text(methodI), amountPence });
  });
  return refunds;
}

export function parseReceipts(html: string): ParsedReceiptsPage {
  const $ = cheerio.load(html);
  assertNotBlocked($);
  const details = readDetails($);
  const need = (label: string): string => {
    const v = details.get(label);
    if (v === undefined) throw changed(`missing label: ${label}`);
    return v;
  };

  const reference = need("Portfolio Reference");
  const bookedOn = parseUkDate(need("Booked On"));
  const departureDate = parseUkDate(need("Departure Date"));
  const bookingStatus = need("Booking Status");
  const dueRaw = need("Due Date");
  const balanceDuePence = parseMoneyToPence(need("Balance Due"));
  const tradingName = need("Trading Name");
  const branch = need("Branch");
  if (reference === "") throw changed("empty Portfolio Reference");
  if (!bookedOn) throw changed("Booked On unreadable");
  if (!departureDate) throw changed("Departure Date unreadable");
  if (balanceDuePence === null) throw changed("Balance Due unreadable");
  if (tradingName === "") throw changed("empty Trading Name");
  let dueDate: string | null = null;
  if (dueRaw !== "") {
    dueDate = parseUkDate(dueRaw);
    if (!dueDate) throw changed("Due Date unreadable");
  }

  const receiptsSection = readSection($, /portfolio receipts/i);
  if (!receiptsSection) throw changed("receipts section not found");
  let receipts: IsellReaderReceipt[];
  if (receiptsSection.table) receipts = parseReceiptRows($, receiptsSection.table);
  else if (receiptsSection.none) receipts = [];
  else throw changed("receipts table not found");

  return { reference, bookedOn, departureDate, bookingStatus, dueDate, balanceDuePence, tradingName, branch, receipts, refunds: parseRefunds($) };
}
