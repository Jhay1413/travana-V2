import * as cheerio from "cheerio";
import type {
  IsellOverview,
  IsellOverviewAnyElement,
  IsellOverviewCruise,
  IsellOverviewElement,
  IsellOverviewFinancials,
  IsellOverviewFlight,
  IsellOverviewPassenger,
  IsellPassengerType,
} from "@shared/isell-import/isell-overview.contract";
import { assertNotBlocked, changed, clean, headerIndex, parseMoneyToPence, parseUkDate, readDetails, type Cheerio$, type Sel } from "./isell-reader.parser";

// Pure parsing of the Overview page of ONE iSell booking (boportfolios.pl?action=edit&id=...). Same rules as the receipts parser:
// everything is found by LABEL or COLUMN HEADER, a missing core label throws site_changed (fail closed), and raw HTML never
// leaves this file. An element block that cannot be read is not an error: it comes back as {kind:"unknown"} with its text
// stripped of passenger names, dates of birth, phones and emails (the only thing the AI fallback may ever see).

const HEADER_LABELS = ["Portfolio Reference", "Booked On", "Departure Date", "Booking Status", "Due Date", "Balance Due", "Trading Name", "Branch"] as const;
const FINANCIAL_LABELS = ["Holiday Price", "Supplements", "Total Cost", "Total Due", "Due to Suppliers", "VAT", "Total Amount Paid", "Outstanding", "Profit", "Refund"] as const;
const OVERVIEW_LABELS: ReadonlySet<string> = new Set<string>([...HEADER_LABELS, ...FINANCIAL_LABELS]);

const PASSENGER_COLUMNS = ["Passenger Name", "Date of Birth", "Type", "Lead", "Telephone", "Mobile", "Email"] as const;
const TITLES = new Set(["mr", "mrs", "miss", "ms", "mstr", "master", "dr", "prof", "rev", "sir", "lady", "lord", "mx", "dame"]);

// Labels are matched case-insensitively. Hotels appear with two label sets: "Hotel Name" / "From" and (live pages)
// "Accommodation Name" / "Checkin" / "Checkout"; a cruise has Cruise, Embarkation, Disembarkation, Cabin ... and "Day N" rows.
const ELEMENT_LABELS: ReadonlySet<string> = new Set(
  ["Booking Reference", "Operator Reference", "From", "Hotel Name", "Accommodation Name", "Address", "Checkin", "Checkout", "Resort", "Number of Nights", "Description", "Transfers Included", "Gross Price", "Room Type", "Board Basis", "Cruise", "Embarkation", "Disembarkation", "Cabin No.", "Cabin Type", "Cabin Grade", "Cabin Description", "Bedding"].map((l) => l.toLowerCase()),
);
const DAY_LABEL = /^day\s+(\d{1,3})$/i;
const MAX_TEXT = 4000;
const MAX_FREE_TEXT = 500;

class ElementUnreadable extends Error {}

// ---------- passengers ----------

function splitName(raw: string): { title: string | null; firstName: string; lastName: string } {
  const tokens = clean(raw).split(" ").filter(Boolean);
  let title: string | null = null;
  if (tokens.length > 1 && TITLES.has(tokens[0].replace(/\.$/, "").toLowerCase())) title = tokens.shift() ?? null;
  if (tokens.length === 0) return { title, firstName: "", lastName: "" };
  if (tokens.length === 1) return { title, firstName: tokens[0], lastName: "" };
  const lastName = tokens[tokens.length - 1];
  return { title, firstName: tokens.slice(0, -1).join(" "), lastName };
}

function passengerType(raw: string): IsellPassengerType {
  const t = clean(raw).toLowerCase();
  if (t === "adult" || t === "child" || t === "infant") return t;
  throw changed("passenger type not recognised");
}

function parsePassengers($: Cheerio$): IsellOverviewPassenger[] {
  let table: Sel | null = null;
  $("h3").each((_, h) => {
    if (table || !/passenger details/i.test(clean($(h).text()))) return;
    const t = $(h).nextAll("table.listtable").first();
    table = t.length > 0 ? t : null;
  });
  if (!table) throw changed("passenger table not found");
  const grid: Sel = table;
  const header = grid.find("tr.listheader").first();
  const idx = new Map<string, number>();
  for (const name of PASSENGER_COLUMNS) {
    const i = headerIndex($, header, name);
    if (i < 0) throw changed(`passenger column missing: ${name}`);
    idx.set(name, i);
  }
  const out: IsellOverviewPassenger[] = [];
  grid.find("tr.listrow").each((_, row) => {
    const cells = $(row).children("td");
    const cell = (name: string): string => clean(cells.eq(idx.get(name) ?? -1).text());
    const dobMatch = /^(\d{2}\/\d{2}\/\d{4})/.exec(cell("Date of Birth"));
    const leadRaw = cell("Lead").toLowerCase();
    if (leadRaw !== "yes" && leadRaw !== "no") throw changed("passenger lead flag not recognised");
    const name = splitName(cell("Passenger Name"));
    if (name.firstName === "" && name.lastName === "") throw changed("passenger name empty");
    out.push({
      ...name,
      dateOfBirth: dobMatch ? parseUkDate(dobMatch[1]) : null,
      type: passengerType(cell("Type")),
      lead: leadRaw === "yes",
      telephone: cell("Telephone") || null,
      mobile: cell("Mobile") || null,
      email: cell("Email") || null,
    });
  });
  return out;
}

// ---------- redaction ----------

const EMAIL_RE = /[^\s@<>()[\],;:]+@[^\s@<>()[\],;:]+\.[^\s@<>()[\],;:]*[^\s@<>()[\],;:.]/g;
const PHONE_RE = /(?<![\d/])\+?\d[\d\s().-]{7,}\d(?![\d/])/g;
const DATE_RE = /\b\d{2}\/\d{2}\/\d{4}\b/g;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Removes what must never reach the AI: every passenger's names, their dates of birth (and any "Born" date), emails and
 * phone-looking numbers. A date that is not a passenger's date of birth (a flight date) is kept.
 */
export function redactElementText(text: string, passengers: IsellOverviewPassenger[]): string {
  // Emails, phones and dates first: a name that is also a word inside an email address must not break the email match.
  let out = text.replace(EMAIL_RE, "[email]").replace(PHONE_RE, (m) => (m.replace(/\D/g, "").length >= 9 ? "[phone]" : m));
  const dobs = new Set(passengers.map((p) => p.dateOfBirth).filter((d): d is string => d !== null));
  out = out.replace(/(born|dob|d\.o\.b\.?)\s*:?\s*\d{2}\/\d{2}\/\d{4}/gi, "$1 [dob]");
  out = out.replace(DATE_RE, (m) => (dobs.has(parseUkDate(m) ?? "") ? "[dob]" : m));
  const names = new Set<string>();
  for (const p of passengers) for (const token of [p.firstName, p.lastName, ...p.firstName.split(" ")]) if (token.trim().length >= 2) names.add(token.trim());
  for (const n of Array.from(names).sort((x, y) => y.length - x.length)) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, "giu"), "[name]");
  return out;
}

// ---------- elements ----------

/** "25/08/2027 - City Name (XXX), 06:50" -> { airport: "XXX", at: "2027-08-25T06:50" }. */
function parseFlightLeg(raw: string): { airport: string; at: string } {
  const m = /^(\d{2}\/\d{2}\/\d{4})\s*-\s*.*?\(([A-Za-z]{3})\)\s*,\s*(\d{1,2}):(\d{2})$/.exec(clean(raw));
  const date = m ? parseUkDate(m[1]) : null;
  if (!m || !date || Number(m[3]) > 23 || Number(m[4]) > 59) throw new ElementUnreadable("flight leg");
  return { airport: m[2].toUpperCase(), at: `${date}T${m[3].padStart(2, "0")}:${m[4]}` };
}

/** Rows that hold a label and its value directly (no table nested inside): the building block of an element's detail block. */
function leafRows($: Cheerio$, root: Sel): Sel {
  return root.find("tr").filter((_, tr) => $(tr).children("td").find("table").length === 0);
}

function readFlights($: Cheerio$, detail: Sel): IsellOverviewFlight[] {
  const flights: IsellOverviewFlight[] = [];
  let current: IsellOverviewFlight | null = null;
  leafRows($, detail).each((_, tr) => {
    const cells = $(tr).children("td");
    if (cells.length < 1) return;
    const first = clean(cells.eq(0).text());
    const flightHead = /^Flight\s+([A-Za-z0-9]{1,8})$/i.exec(first);
    if (flightHead && cells.eq(0).find("strong, b").length > 0) {
      current = { flightNumber: flightHead[1].trim().slice(0, 12) || null, departureAirport: null, departureDateTime: null, arrivalAirport: null, arrivalDateTime: null };
      flights.push(current);
      return;
    }
    if (!current) return;
    if (first === "Departs") {
      const leg = parseFlightLeg(cells.eq(1).text());
      current.departureAirport = leg.airport;
      current.departureDateTime = leg.at;
    } else if (first === "Arrives") {
      const leg = parseFlightLeg(cells.eq(1).text());
      current.arrivalAirport = leg.airport;
      current.arrivalDateTime = leg.at;
    }
  });
  for (const f of flights) if (!f.departureAirport || !f.arrivalAirport) throw new ElementUnreadable("flight incomplete");
  return flights;
}

/** "11/05/2027 15:00" -> "2027-05-11T15:00" (time optional -> "T00:00"); null when it is not a real date. */
function parseUkDateTime(raw: string): string | null {
  const text = clean(raw);
  const date = parseUkDate(text);
  if (!date) return null;
  const t = /\s(\d{1,2}):(\d{2})$/.exec(text);
  if (!t) return `${date}T00:00`;
  if (Number(t[1]) > 23 || Number(t[2]) > 59) return null;
  return `${date}T${t[1].padStart(2, "0")}:${t[2]}`;
}

/** "Barcelona 11/05/2027 05:00" -> { port: "Barcelona", date: "2027-05-11" }. An unreadable text keeps the port text and a null date. */
function parsePortAndDate(raw: string): { port: string | null; date: string | null } {
  const text = clean(raw);
  const m = /^(.*?)\s*(\d{2}\/\d{2}\/\d{4}(?:\s+\d{1,2}:\d{2})?)$/.exec(text);
  const date = m ? parseUkDate(m[2]) : null;
  if (!m || !date) return { port: text.slice(0, 120) || null, date: null };
  return { port: m[1].trim() || null, date };
}

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** "7 Night Spain & Morocco Cruise on the ship Mariner of the Seas" -> nights, the cruise's name, the ship. */
function parseCruiseTitle(raw: string): { name: string; nights: number | null; ship: string | null } {
  const text = clean(raw);
  if (text === "") return { name: "", nights: null, ship: null };
  const m = /^(.*?)\s+on the ship\s+(.+)$/i.exec(text);
  const name = (m ? m[1] : text).trim();
  const nights = /^(\d{1,3})\s*-?\s*nights?\b/i.exec(name);
  return { name, nights: nights ? Number(nights[1]) : null, ship: m ? m[2].trim() || null : null };
}

function parseCruise(labelled: Map<string, string>, days: Array<{ day: number; text: string }>, rowTitle: string | null): IsellOverviewCruise {
  const title = parseCruiseTitle(labelled.get("cruise") ?? "");
  const embark = parsePortAndDate(labelled.get("embarkation") ?? "");
  const disembark = parsePortAndDate(labelled.get("disembarkation") ?? "");
  const text = (label: string): string | null => labelled.get(label) || null;
  // Nights: the cruise's own "N Night" text, else the days between embarkation and disembarkation (never a hotel's nights).
  const span = embark.date && disembark.date ? daysBetween(embark.date, disembark.date) : null;
  return {
    name: (title.name || rowTitle || "Cruise").slice(0, MAX_FREE_TEXT),
    nights: title.nights ?? (span !== null && span > 0 ? span : null),
    ship: title.ship,
    embarkationPort: embark.port,
    embarkationDate: embark.date,
    disembarkationPort: disembark.port,
    disembarkationDate: disembark.date,
    cabinNumber: text("cabin no."),
    cabinType: text("cabin type"),
    cabinGrade: text("cabin grade"),
    cabinDescription: text("cabin description")?.slice(0, MAX_FREE_TEXT) ?? null,
    bedding: text("bedding"),
    itinerary: days.sort((a, b) => a.day - b.day),
  };
}

function parseElementBlock($: Cheerio$, el: Sel): IsellOverviewElement {
  const row = el.children("table.listtable").first();
  const detail = el.children("div").first();
  if (row.length === 0 || detail.length === 0) throw new ElementUnreadable("no row or detail block");

  // First occurrence of each label wins: an element's own figures come before its sub-items'. Keys are lower case.
  const labelled = new Map<string, string>();
  const days: Array<{ day: number; text: string }> = [];
  // The hotel's address may be the value of "Address" or the lines (one cell each) printed under it.
  let addressLines: string[] | null = null;
  const addressParts: string[] = [];
  leafRows($, detail).each((_, tr) => {
    const cells = $(tr).children("td");
    if (cells.length === 1 && addressLines) {
      const line = clean(cells.eq(0).text());
      if (line !== "" && addressLines.length < 3) addressLines.push(line);
      return;
    }
    if (cells.length !== 2) return;
    addressLines = null;
    const label = clean(cells.eq(0).text());
    const key = label.toLowerCase();
    if (key === "address") {
      addressLines = addressParts;
      if (clean(cells.eq(1).text()) !== "") addressParts.push(clean(cells.eq(1).text()));
    }
    const day = DAY_LABEL.exec(label);
    if (day) {
      const value = clean(cells.eq(1).text());
      if (value !== "" && !days.some((d) => d.day === Number(day[1]))) days.push({ day: Number(day[1]), text: value.slice(0, 120) });
      return;
    }
    // A later row only fills a label that is still empty (a sub-block header may repeat the label with no value).
    if (ELEMENT_LABELS.has(key) && !labelled.get(key)) labelled.set(key, clean(cells.eq(1).text()));
  });
  if (!labelled.has("operator reference") && !labelled.has("booking reference") && !labelled.has("gross price")) throw new ElementUnreadable("no known labels");

  const money = (label: string): number | null => {
    const raw = labelled.get(label.toLowerCase());
    if (raw === undefined || raw === "") return null;
    const v = parseMoneyToPence(raw);
    if (v === null) throw new ElementUnreadable(`money: ${label}`);
    return v;
  };
  const text = (label: string): string | null => labelled.get(label.toLowerCase()) || null;

  const checkIn = labelled.get("checkin") ?? "";
  const checkOut = labelled.get("checkout") ?? "";
  const checkInAt = checkIn === "" ? null : parseUkDateTime(checkIn);
  const checkOutAt = checkOut === "" ? null : parseUkDateTime(checkOut);
  if ((checkIn !== "" && !checkInAt) || (checkOut !== "" && !checkOutAt)) throw new ElementUnreadable("check-in or check-out");
  const fromRaw = labelled.get("from") ?? "";
  const fromDate = fromRaw !== "" ? parseUkDate(fromRaw) : checkInAt ? checkInAt.slice(0, 10) : null;
  if (fromRaw !== "" && !fromDate) throw new ElementUnreadable("from date");
  const nightsRaw = labelled.get("number of nights") ?? "";
  const nightsMatch = /^(\d{1,3})\b/.exec(nightsRaw);
  if (nightsRaw !== "" && !nightsMatch) throw new ElementUnreadable("nights");
  const transfersRaw = (labelled.get("transfers included") ?? "").toLowerCase();
  if (transfersRaw !== "" && transfersRaw !== "yes" && transfersRaw !== "no") throw new ElementUnreadable("transfers flag");
  const paxText = clean(row.find(".iboselementpaxcount").first().text());
  const supplierCell = row.find("a[href*='action=supplier']").first().closest("td");
  const typeCell = row.find("tr").first().children("td").eq(3);
  const nett = row.find(".nettprice").first().text();
  const gross = row.find(".grossprice").first().text();
  const nettPence = clean(nett) === "" ? null : parseMoneyToPence(nett);
  const grossPence = clean(gross) === "" ? null : parseMoneyToPence(gross);
  if ((clean(nett) !== "" && nettPence === null) || (clean(gross) !== "" && grossPence === null)) throw new ElementUnreadable("row money");

  const flights = readFlights($, detail);
  const hotelName = text("Hotel Name") ?? text("Accommodation Name");
  const typeLabel = clean(typeCell.text()) || null;
  const title = clean(row.find("a[onclick*='toggle']").first().text()) || null;
  // A cruise is the element labelled "Cruise" (the first cell), or one that carries the cruise's own labels.
  const isCruise = /^cruise$/i.test(typeLabel ?? "") || labelled.has("cruise") || labelled.has("embarkation");
  const cruise = isCruise ? parseCruise(labelled, days, title) : null;
  const kind: IsellOverviewElement["kind"] = isCruise ? "cruise" : hotelName ? "accommodation" : flights.length > 0 ? "flight" : /transfer/i.test(`${typeLabel ?? ""} ${title ?? ""}`) ? "transfer" : "other";

  return {
    kind,
    typeLabel,
    title,
    supplier: clean(row.find("a[href*='action=supplier']").first().text()) || null,
    supplierReference: clean(supplierCell.next("td").text()) || text("Booking Reference"),
    operatorReference: text("Operator Reference"),
    pax: /^\d{1,3}$/.test(paxText) ? Number(paxText) : null,
    nettPence,
    grossPence: grossPence ?? money("Gross Price"),
    fromDate: cruise ? cruise.embarkationDate : fromDate,
    hotelName: isCruise ? null : hotelName,
    resort: text("Resort"),
    nights: cruise ? cruise.nights : nightsMatch ? Number(nightsMatch[1]) : null,
    roomType: text("Room Type"),
    boardBasis: text("Board Basis"),
    transfersIncluded: transfersRaw === "" ? null : transfersRaw === "yes",
    description: text("Description")?.slice(0, MAX_FREE_TEXT) ?? null,
    flights,
    checkIn: checkInAt,
    checkOut: checkOutAt,
    address: addressParts.length > 0 ? addressParts.join(", ").slice(0, 200) : null,
    cruise,
  };
}

function unknownElementText($: Cheerio$, el: Sel, passengers: IsellOverviewPassenger[]): string {
  const rows: string[] = [];
  // The element's own row (type, supplier, reference, prices) sits in a table that also nests the action links.
  const head = el
    .children("table.listtable")
    .first()
    .find("tr")
    .first()
    .children("td")
    .map((_, td) => clean($(td).text()))
    .get()
    .filter((c) => c !== "");
  if (head.length > 0) rows.push(head.join(" | "));
  leafRows($, el).each((_, tr) => {
    const cells = $(tr)
      .children("td")
      .map((__, td) => clean($(td).text()))
      .get()
      .filter((c) => c !== "");
    // The passenger list inside an element holds names and dates of birth: that row is dropped whole.
    if (cells.length > 0 && !/^passengers?$/i.test(cells[0])) rows.push(cells.join(": "));
  });
  return redactElementText(rows.join("\n"), passengers).slice(0, MAX_TEXT);
}

function parseElements($: Cheerio$, passengers: IsellOverviewPassenger[]): IsellOverviewAnyElement[] {
  let heading = false;
  $("h3").each((_, h) => {
    if (/portfolio elements/i.test(clean($(h).text()))) heading = true;
  });
  const list = $("#elementlist");
  if (!heading || list.length === 0) throw changed("elements list not found");
  const out: IsellOverviewAnyElement[] = [];
  list.children("div.portfolioelement").each((_, node) => {
    const el = $(node);
    try {
      out.push(parseElementBlock($, el));
    } catch (err) {
      if (!(err instanceof ElementUnreadable)) throw err;
      out.push({ kind: "unknown", text: unknownElementText($, el, passengers) });
    }
  });
  return out;
}

// ---------- the page ----------

/**
 * Only the money of the Overview page (for the background check): "Total Cost" and "Profit" in pence, with the reference and
 * trading name so the caller can prove it is the right booking. Looks at nothing else, so a changed passenger or element layout
 * does not matter. A figure that is absent or unreadable is null.
 */
export function parseOverviewMoney(html: string): { reference: string; tradingName: string; totalCostPence: number | null; profitPence: number | null } {
  const $ = cheerio.load(html);
  assertNotBlocked($);
  const details = readDetails($, OVERVIEW_LABELS);
  const money = (label: string): number | null => {
    const raw = details.get(label);
    return raw === undefined || raw === "" ? null : parseMoneyToPence(raw);
  };
  return {
    reference: details.get("Portfolio Reference") ?? "",
    tradingName: details.get("Trading Name") ?? "",
    totalCostPence: money("Total Cost"),
    profitPence: money("Profit"),
  };
}

export function parseOverview(html: string): IsellOverview {
  const $ = cheerio.load(html);
  assertNotBlocked($);
  const details = readDetails($, OVERVIEW_LABELS);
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

  const money = (label: string): number | null => {
    const raw = details.get(label);
    return raw === undefined || raw === "" ? null : parseMoneyToPence(raw);
  };
  const financials: IsellOverviewFinancials = {
    holidayPrice: money("Holiday Price"),
    supplements: money("Supplements"),
    totalCost: money("Total Cost"),
    totalDue: money("Total Due"),
    dueToSuppliers: money("Due to Suppliers"),
    vat: money("VAT"),
    totalPaid: money("Total Amount Paid"),
    outstanding: money("Outstanding"),
    profit: money("Profit"),
    refund: money("Refund"),
  };

  const passengers = parsePassengers($);
  const elements = parseElements($, passengers);
  return { reference, bookedOn, departureDate, bookingStatus, dueDate, balanceDuePence, tradingName, branch, financials, passengers, elements };
}
