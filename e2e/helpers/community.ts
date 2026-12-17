/**
 * Helpers for the Community Posts specs: a signed call to the scraper's ingest API, and a few readers.
 * The signature is HMAC-SHA256(secret, `${timestamp}.${METHOD}.${originalUrl}.${rawBody}`), sent as "sha256=<lower-case hex>" with the
 * unix-second timestamp. originalUrl is the exact request path (and query), METHOD is upper case, a DELETE has an empty body.
 * The server refuses an exact replay of a signature, so every call here gets a timestamp no earlier call in this process used.
 * The secret is the one the test server is started with (buildServerEnv in env.ts).
 */
import crypto from "node:crypto";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import bcrypt from "bcryptjs";
import { makeUser } from "../../server/v2/test/factories";
import { expect, expectLoginOk } from "./fixtures";
import { E2E_COMMUNITY_INGEST_SECRET } from "./env";
import { TEST_PASSWORD, unique, uniqueEmail } from "./seed";

export interface SeededDealFinder {
  id: string;
  email: string;
  name: string;
  password: string;
}

/** A Deal finder: user.role 'deal_finder', no organisation, no shop, email verified. */
export async function seedDealFinder(opts: { firstName?: string; lastName?: string; password?: string } = {}): Promise<SeededDealFinder> {
  const firstName = opts.firstName ?? "Grok";
  const lastName = opts.lastName ?? unique("Bot");
  const password = opts.password ?? TEST_PASSWORD;
  const created = await makeUser({
    name: `${firstName} ${lastName}`,
    email: uniqueEmail("dealfinder"),
    firstName,
    lastName,
    phoneNumber: "07700900123",
    role: "deal_finder",
    password: bcrypt.hashSync(password, 4),
    emailVerified: true,
  });
  return { id: created.id, email: created.email, name: created.name, password };
}

/** Signs the request context in as a deal finder (the same login as everyone) and returns their id. */
export async function signInDealFinder(request: APIRequestContext, df: Pick<SeededDealFinder, "email" | "password">): Promise<string> {
  await expectLoginOk(request, df.email, df.password);
  const me = await request.get("/api/auth/user");
  expect(me.status(), await me.text()).toBe(200);
  return ((await me.json()) as { id: string }).id;
}

export const INGEST_BASE = "/api/v2/ingest/community-posts";

export interface IngestBody {
  title: string;
  subtitle?: string;
  destination?: string;
  country?: string;
  hotelName?: string;
  tourOperator?: string;
  departureAirport?: string;
  boardBasis?: string;
  nights?: number;
  travelDate?: string;
  price?: number;
  priceBasis?: "pp" | "total";
  currency?: string;
  dealUrl?: string;
  hashtags?: string[];
  /** Community card extras (optional): a short hook, a caption and who the deal is for. */
  hook?: string;
  caption?: string;
  whoFor?: "Families" | "Couples" | "Adults only" | "Groups";
  /** The holiday type name; "cruise", "hot tub" and "lodge" decide the type tile before the country does. */
  holidayType?: string;
  images?: string[];
  sourceUpdatedAt?: string;
}

export interface SignOptions {
  /** Unix seconds; default now. */
  timestamp?: number;
  secret?: string;
  /** Replace the computed signature (a bad one). */
  signature?: string;
  /** Leave a header out. */
  omit?: "timestamp" | "signature";
  /** Sign as this method / for this path instead of the one really sent. */
  signMethod?: string;
  signUrl?: string;
}

export function sign(method: string, url: string, rawBody: string, timestamp: number, secret: string = E2E_COMMUNITY_INGEST_SECRET): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(`${timestamp}.${method.toUpperCase()}.${url}.${rawBody}`).digest("hex")}`;
}

let lastTimestamp = 0;
/** Now in unix seconds, but never the same value twice in this process (so two identical calls never share a signature). */
export function freshTimestamp(): number {
  lastTimestamp = Math.max(Math.floor(Date.now() / 1000), lastTimestamp + 1);
  return lastTimestamp;
}

/** The headers of a signed call. opts.signMethod / opts.signUrl sign for something other than what is sent (a tampering case). */
function headersFor(method: string, url: string, rawBody: string, opts: SignOptions): Record<string, string> {
  const ts = opts.timestamp ?? freshTimestamp();
  const headers: Record<string, string> = {};
  if (opts.omit !== "timestamp") headers["X-Travana-Timestamp"] = String(ts);
  if (opts.omit !== "signature") headers["X-Travana-Signature"] = opts.signature ?? sign(opts.signMethod ?? method, opts.signUrl ?? url, rawBody, ts, opts.secret);
  return headers;
}

/** PUT one post. The body is serialised once so the bytes sent are the bytes signed. */
export function ingestUrl(externalId: string): string {
  return `${INGEST_BASE}/${encodeURIComponent(externalId)}`;
}

/** PUT one post. The body is serialised once so the bytes sent are the bytes signed. */
export async function ingestPut(request: APIRequestContext, externalId: string, body: IngestBody, opts: SignOptions = {}): Promise<APIResponse> {
  const raw = JSON.stringify(body);
  const url = ingestUrl(externalId);
  return request.put(url, { data: raw, headers: { ...headersFor("PUT", url, raw, opts), "Content-Type": "application/json" } });
}

/** DELETE (withdraw) one post: nothing in the body, so the signature covers the empty string. */
export async function ingestDelete(request: APIRequestContext, externalId: string, opts: SignOptions = {}): Promise<APIResponse> {
  const url = ingestUrl(externalId);
  return request.delete(url, { headers: headersFor("DELETE", url, "", opts) });
}

export async function ingestBatch(request: APIRequestContext, items: Array<IngestBody & { externalId: string }>, opts: SignOptions = {}): Promise<APIResponse> {
  const raw = JSON.stringify({ items });
  const url = `${INGEST_BASE}/batch`;
  return request.post(url, { data: raw, headers: { ...headersFor("POST", url, raw, opts), "Content-Type": "application/json" } });
}

/** A travel date this many days from today's UK date (the server's "past" rule uses the UK day), as YYYY-MM-DD. */
export function travelDateIn(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export interface CommunityFixture {
  externalId: string;
  title: string;
  body: IngestBody;
}

/** A valid post with a unique title (the staff search finds it among every other spec's posts). No images: the server would download them. */
export function communityFixture(overrides: Partial<IngestBody> = {}): CommunityFixture {
  const tag = unique("cp");
  const title = overrides.title ?? `E2E Sunny Escape ${tag}`;
  return {
    externalId: `e2e-${tag}`,
    title,
    body: {
      title,
      subtitle: "Seven nights all inclusive",
      destination: "Costa del Sol",
      country: "Spain",
      hotelName: "Hotel Playa Azul",
      tourOperator: "E2E Sun Holidays",
      // A 3-letter code the Import Deal mapper resolves to the seeded Newcastle airport. A plain city name that is not in the
      // catalogue would make a shop manager's add create a new global airport row (coded with the upper-cased name).
      departureAirport: "NCL",
      boardBasis: "All Inclusive",
      nights: 7,
      travelDate: travelDateIn(60),
      price: 499,
      priceBasis: "pp",
      currency: "GBP",
      dealUrl: "https://deals.example.com/costa-del-sol",
      hashtags: ["spain", "sunshine"],
      images: [],
      ...overrides,
    },
  };
}

/** PUTs a fixture with a good signature and returns the stored post id. */
export async function createCommunityPost(request: APIRequestContext, fx: CommunityFixture): Promise<string> {
  const res = await ingestPut(request, fx.externalId, fx.body);
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

export interface FeedItem {
  id: string;
  title: string;
  addedPostId: string | null;
  addedQuoteId: string | null;
}

/** The signed-in staff member's feed filtered by a search text (the feed is shared by every spec's posts). */
export async function feedSearch(request: APIRequestContext, search: string): Promise<FeedItem[]> {
  const res = await request.get(`/api/v2/community-posts?search=${encodeURIComponent(search)}&pageSize=100`);
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { data: { items: FeedItem[] } }).data.items;
}

export interface AddResult {
  /** The travel_deal row (the post). */
  postId: string;
  /** The social (free) quote the add made. */
  quoteId: string | null;
  alreadyAdded: boolean;
  generationFailed: boolean;
  warnings: string[];
}

export async function apiAdd(request: APIRequestContext, id: string): Promise<AddResult> {
  const res = await request.post(`/api/v2/community-posts/${id}/add-to-social`);
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { data: AddResult }).data;
}

export interface FreeQuoteCard {
  id: string;
  communitySourceWarning: string | null;
  community_post_id?: string | null;
}

/** The social quote's card row (the same one the Social Posts board uses), as the signed-in user. */
export async function freeQuoteCard(request: APIRequestContext, quoteId: string): Promise<FreeQuoteCard> {
  const res = await request.get(`/api/v2/quotes/free/${quoteId}`);
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { data: FreeQuoteCard }).data;
}
