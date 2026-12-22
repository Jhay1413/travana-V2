/**
 * The Stripe half of the loopback fake (hosted by helpers/fake-providers.ts on the same port).
 *
 * The test server's Stripe SDK is pointed here with STRIPE_API_HOST/PORT/PROTOCOL (helpers/env.ts), so every `/v1/*` call
 * the billing gateway makes lands in this file and nothing reaches the real Stripe. State is in memory; specs read what
 * the server asked for through `fakeProviders.stripeCalls()` and arrange state through the `/__control/stripe/*` helpers.
 *
 * Covered (only what stripe-gateway.ts uses): customers (+ tax ids, payment methods, balance transactions), checkout
 * sessions, payment methods, subscriptions, subscription schedules, invoice preview, invoices, promotion codes,
 * products and prices. Anything else answers 404 in Stripe's error shape.
 */

export type StripeObj = Record<string, unknown>;

export interface StripeCall {
  method: string;
  /** Path below the host, e.g. "/v1/subscriptions/sub_fake_3". */
  path: string;
  query: Record<string, string>;
  /** The form body, decoded into nested objects / arrays (Stripe's `a[b][0][c]=v` encoding). */
  body: StripeObj;
  idempotencyKey: string | null;
}

export interface StripeReply {
  status: number;
  body: unknown;
}

interface Sub {
  id: string;
  customer: string;
  status: string;
  priceId: string;
  itemId: string;
  cancel_at_period_end: boolean;
  canceled_at: number | null;
  pause_collection: { behavior: string; resumes_at: number | null } | null;
  default_payment_method: string | null;
  schedule: string | null;
  latest_invoice: string | null;
  trial_end: number | null;
  period_start: number;
  period_end: number;
  metadata: StripeObj;
  /** Promotion codes applied to the subscription ({ promotion_code }). */
  discounts?: { promotion_code?: string }[];
}

export interface FakeStripeState {
  seq: number;
  customers: Map<string, StripeObj>;
  subscriptions: Map<string, Sub>;
  schedules: Map<string, StripeObj>;
  invoices: Map<string, StripeObj>;
  prices: Map<string, StripeObj>;
  products: Map<string, StripeObj>;
  paymentMethods: Map<string, StripeObj>;
  sessions: Map<string, StripeObj>;
  promotionCodes: Map<string, StripeObj>;
  taxIds: Map<string, StripeObj[]>;
}

export function createFakeStripeState(): FakeStripeState {
  return {
    seq: 0,
    customers: new Map(),
    subscriptions: new Map(),
    schedules: new Map(),
    invoices: new Map(),
    prices: new Map(),
    products: new Map(),
    paymentMethods: new Map(),
    sessions: new Map(),
    promotionCodes: new Map(),
    taxIds: new Map(),
  };
}

const DAY = 86_400;
const nowSec = (): number => Math.floor(Date.now() / 1000);
const nextId = (s: FakeStripeState, prefix: string): string => `${prefix}_fake_${++s.seq}`;
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const rec = (v: unknown): StripeObj => (v && typeof v === "object" && !Array.isArray(v) ? (v as StripeObj) : {});

/** Decodes `application/x-www-form-urlencoded` the way Stripe reads it: a[b]=1&a[c][0]=x -> { a: { b: "1", c: ["x"] } }. */
export function parseStripeForm(text: string): StripeObj {
  const root: StripeObj = {};
  if (!text) return root;
  for (const pair of text.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const rawKey = decodeURIComponent((eq === -1 ? pair : pair.slice(0, eq)).replace(/\+/g, " "));
    const value = decodeURIComponent((eq === -1 ? "" : pair.slice(eq + 1)).replace(/\+/g, " "));
    const parts = rawKey.split(/\]\[|\[|\]/).filter((p) => p !== "");
    let node: StripeObj | unknown[] = root;
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      const asIndex = Array.isArray(node) ? Number(part) : null;
      const slot = (asIndex ?? part) as never;
      if (last) {
        (node as Record<string, unknown>)[slot] = value;
        return;
      }
      const container = node as Record<string, unknown>;
      if (container[slot] === undefined) container[slot] = /^\d+$/.test(parts[i + 1] ?? "") ? [] : {};
      node = container[slot] as StripeObj | unknown[];
    });
  }
  return root;
}

const list = (data: unknown[], url = "/v1/list"): StripeObj => ({ object: "list", data, has_more: false, url });
const notFound = (what: string): StripeReply => ({ status: 404, body: { error: { type: "invalid_request_error", code: "resource_missing", message: `No such ${what}` } } });
const bad = (message: string): StripeReply => ({ status: 400, body: { error: { type: "invalid_request_error", message } } });
const ok = (body: unknown): StripeReply => ({ status: 200, body });

function priceJson(s: FakeStripeState, id: string): StripeObj {
  return s.prices.get(id) ?? { id, object: "price", unit_amount: 0, currency: "gbp", recurring: { interval: "month" }, active: true };
}

function subJson(s: FakeStripeState, sub: Sub): StripeObj {
  return {
    id: sub.id,
    object: "subscription",
    customer: sub.customer,
    status: sub.status,
    cancel_at_period_end: sub.cancel_at_period_end,
    canceled_at: sub.canceled_at,
    pause_collection: sub.pause_collection,
    default_payment_method: sub.default_payment_method,
    schedule: sub.schedule,
    latest_invoice: sub.latest_invoice,
    trial_end: sub.trial_end,
    metadata: sub.metadata,
    items: list([
      { id: sub.itemId, object: "subscription_item", quantity: 1, price: priceJson(s, sub.priceId), current_period_start: sub.period_start, current_period_end: sub.period_end },
    ]),
  };
}

function periodEndFor(price: StripeObj, from: number): number {
  return from + (rec(price.recurring).interval === "year" ? 365 : 30) * DAY;
}

/** Creates a subscription on a price (used by the checkout-completion helper and by specs). */
export function createSubscription(
  s: FakeStripeState,
  input: { id?: string; customer: string; priceId: string; status?: string; metadata?: StripeObj; defaultPaymentMethod?: string | null; overrides?: Partial<Sub> },
): Sub {
  const start = nowSec();
  const sub: Sub = {
    id: input.id ?? nextId(s, "sub"),
    customer: input.customer,
    status: input.status ?? "active",
    priceId: input.priceId,
    itemId: nextId(s, "si"),
    cancel_at_period_end: false,
    canceled_at: null,
    pause_collection: null,
    default_payment_method: input.defaultPaymentMethod ?? null,
    schedule: null,
    latest_invoice: null,
    trial_end: null,
    period_start: start,
    period_end: periodEndFor(priceJson(s, input.priceId), start),
    metadata: input.metadata ?? {},
    ...input.overrides,
  };
  s.subscriptions.set(sub.id, sub);
  return sub;
}

/** What "the customer finished Checkout" does on Stripe's side: a subscription (or a saved card) appears. */
export function completeCheckout(s: FakeStripeState, sessionId: string): StripeReply {
  const session = s.sessions.get(sessionId);
  if (!session) return notFound("checkout session");
  const customer = str(session.customer) as string;
  if (session.mode === "subscription") {
    const priceId = str(rec(((session.line_items as StripeObj[]) ?? [])[0]).price) as string;
    const pm = addPaymentMethod(s, customer, { type: "card", card: { brand: "visa", last4: "4242" } });
    const sub = createSubscription(s, { customer, priceId, metadata: rec(session.subscription_data_metadata), defaultPaymentMethod: pm.id as string });
    session.subscription = sub.id;
  } else if (session.mode === "setup") {
    const allowed = Array.isArray(session.allowed_payment_method_types) ? (session.allowed_payment_method_types as unknown[]) : [];
    const pm = addPaymentMethod(s, customer, allowed[0] === "bacs_debit" ? { type: "bacs_debit", bacs_debit: { last4: "1234" } } : { type: "card", card: { brand: "visa", last4: "4242" } });
    const cust = s.customers.get(customer);
    if (cust) cust.invoice_settings = { default_payment_method: pm.id };
  }
  session.status = "complete";
  return ok({ id: session.id, subscription: session.subscription ?? null, customer });
}

export function addPaymentMethod(s: FakeStripeState, customer: string | null, fields: StripeObj): StripeObj {
  const id = str(fields.id) ?? nextId(s, "pm");
  const pm: StripeObj = { object: "payment_method", customer, ...fields, id };
  s.paymentMethods.set(id, pm);
  return pm;
}

function customerJson(c: StripeObj): StripeObj {
  return c;
}

const ROUTES: { method: string; re: RegExp; handle: (s: FakeStripeState, m: RegExpExecArray, call: StripeCall) => StripeReply }[] = [];
const route = (method: string, re: RegExp, handle: (s: FakeStripeState, m: RegExpExecArray, call: StripeCall) => StripeReply): void => {
  ROUTES.push({ method, re, handle });
};

// ── Customers ────────────────────────────────────────────────────────────────
route("POST", /^\/v1\/customers$/, (s, _m, call) => {
  const id = nextId(s, "cus");
  const c: StripeObj = { id, object: "customer", name: call.body.name ?? null, email: call.body.email ?? null, balance: 0, metadata: rec(call.body.metadata), invoice_settings: { default_payment_method: null }, address: null };
  s.customers.set(id, c);
  return ok(customerJson(c));
});
route("GET", /^\/v1\/customers\/([^/]+)$/, (s, m) => {
  const c = s.customers.get(m[1]);
  return c ? ok(customerJson(c)) : notFound("customer");
});
route("POST", /^\/v1\/customers\/([^/]+)$/, (s, m, call) => {
  const c = s.customers.get(m[1]);
  if (!c) return notFound("customer");
  for (const key of ["name", "email", "phone", "address"] as const) if (call.body[key] !== undefined) c[key] = call.body[key];
  const settings = rec(call.body.invoice_settings);
  if (settings.default_payment_method !== undefined || settings.custom_fields !== undefined) {
    // Merge: setting the PO number must not forget the default payment method, and the other way round.
    c.invoice_settings = {
      ...rec(c.invoice_settings),
      ...(settings.default_payment_method !== undefined ? { default_payment_method: settings.default_payment_method } : {}),
      ...(settings.custom_fields !== undefined ? { custom_fields: settings.custom_fields === "" ? null : settings.custom_fields } : {}),
    };
  }
  return ok(customerJson(c));
});
route("GET", /^\/v1\/customers\/([^/]+)\/tax_ids$/, (s, m) => ok(list(s.taxIds.get(m[1]) ?? [])));
route("POST", /^\/v1\/customers\/([^/]+)\/tax_ids$/, (s, m, call) => {
  const t: StripeObj = { id: nextId(s, "txi"), object: "tax_id", type: call.body.type, value: call.body.value };
  s.taxIds.set(m[1], [...(s.taxIds.get(m[1]) ?? []), t]);
  return ok(t);
});
route("DELETE", /^\/v1\/customers\/([^/]+)\/tax_ids\/([^/]+)$/, (s, m) => {
  s.taxIds.set(m[1], (s.taxIds.get(m[1]) ?? []).filter((t) => t.id !== m[2]));
  return ok({ id: m[2], object: "tax_id", deleted: true });
});
route("GET", /^\/v1\/customers\/([^/]+)\/payment_methods$/, (s, m, call) => {
  const type = call.query.type;
  return ok(list([...s.paymentMethods.values()].filter((p) => p.customer === m[1] && (!type || p.type === type))));
});
route("POST", /^\/v1\/customers\/([^/]+)\/balance_transactions$/, (s, m, call) => {
  const c = s.customers.get(m[1]);
  if (!c) return notFound("customer");
  c.balance = Number(c.balance ?? 0) + Number(call.body.amount ?? 0);
  return ok({ id: nextId(s, "cbtxn"), object: "customer_balance_transaction", amount: Number(call.body.amount ?? 0), customer: m[1], description: call.body.description ?? null });
});

// ── Checkout ─────────────────────────────────────────────────────────────────
route("POST", /^\/v1\/checkout\/sessions$/, (s, _m, call) => {
  const id = nextId(s, "cs");
  const lineItems = Array.isArray(call.body.line_items) ? (call.body.line_items as StripeObj[]) : [];
  const session: StripeObj = {
    id,
    object: "checkout.session",
    mode: call.body.mode,
    customer: call.body.customer,
    client_reference_id: call.body.client_reference_id ?? null,
    metadata: rec(call.body.metadata),
    status: "open",
    subscription: null,
    url: `about:blank#fake-checkout-${id}`,
    line_items: lineItems,
    subscription_data_metadata: rec(rec(call.body.subscription_data).metadata),
    allowed_payment_method_types: call.body.allowed_payment_method_types ?? null,
    allow_promotion_codes: call.body.allow_promotion_codes === "true",
    success_url: call.body.success_url ?? null,
    cancel_url: call.body.cancel_url ?? null,
  };
  s.sessions.set(id, session);
  return ok(session);
});
route("GET", /^\/v1\/checkout\/sessions\/([^/]+)$/, (s, m) => {
  const session = s.sessions.get(m[1]);
  return session ? ok(session) : notFound("checkout session");
});

// ── Payment methods ──────────────────────────────────────────────────────────
route("GET", /^\/v1\/payment_methods\/([^/]+)$/, (s, m) => {
  const pm = s.paymentMethods.get(m[1]);
  return pm ? ok(pm) : notFound("payment method");
});
route("POST", /^\/v1\/payment_methods\/([^/]+)\/detach$/, (s, m) => {
  const pm = s.paymentMethods.get(m[1]);
  if (!pm) return notFound("payment method");
  pm.customer = null;
  return ok(pm);
});

// ── Subscriptions ────────────────────────────────────────────────────────────
route("GET", /^\/v1\/subscriptions\/([^/]+)$/, (s, m) => {
  const sub = s.subscriptions.get(m[1]);
  return sub ? ok(subJson(s, sub)) : notFound("subscription");
});
route("POST", /^\/v1\/subscriptions\/([^/]+)$/, (s, m, call) => {
  const sub = s.subscriptions.get(m[1]);
  if (!sub) return notFound("subscription");
  const items = Array.isArray(call.body.items) ? (call.body.items as StripeObj[]) : [];
  const newPrice = str(items[0]?.price);
  if (newPrice) {
    if (!s.prices.has(newPrice)) return notFound("price");
    sub.priceId = newPrice;
    const start = nowSec();
    sub.period_start = start;
    sub.period_end = periodEndFor(priceJson(s, newPrice), start);
  }
  if (call.body.cancel_at_period_end !== undefined) {
    sub.cancel_at_period_end = call.body.cancel_at_period_end === "true";
    sub.canceled_at = sub.cancel_at_period_end ? nowSec() : null;
  }
  if (call.body.pause_collection !== undefined) {
    const pause = call.body.pause_collection;
    sub.pause_collection = pause === "" ? null : { behavior: String(rec(pause).behavior ?? "void"), resumes_at: rec(pause).resumes_at ? Number(rec(pause).resumes_at) : null };
  }
  if (str(call.body.default_payment_method)) sub.default_payment_method = str(call.body.default_payment_method);
  if (Array.isArray(call.body.discounts)) {
    sub.discounts = (call.body.discounts as StripeObj[]).map((d) => ({ promotion_code: str(d.promotion_code) ?? undefined }));
  }
  return ok(subJson(s, sub));
});

// ── Subscription schedules ───────────────────────────────────────────────────
route("POST", /^\/v1\/subscription_schedules$/, (s, _m, call) => {
  const sub = s.subscriptions.get(String(call.body.from_subscription ?? ""));
  if (!sub) return notFound("subscription");
  const id = nextId(s, "sub_sched");
  const schedule: StripeObj = {
    id,
    object: "subscription_schedule",
    status: "active",
    subscription: sub.id,
    current_phase: { start_date: sub.period_start, end_date: sub.period_end },
    phases: [
      {
        start_date: sub.period_start,
        end_date: sub.period_end,
        items: [{ price: sub.priceId, quantity: 1 }],
        // Stripe shape: a discount object plus the promotion code behind it.
        discounts: (sub.discounts ?? []).map((d, i) => ({ coupon: null, discount: `di_fake_${i}`, promotion_code: d.promotion_code ?? null })),
        metadata: sub.metadata,
      },
    ],
  };
  s.schedules.set(id, schedule);
  sub.schedule = id;
  return ok(schedule);
});
route("GET", /^\/v1\/subscription_schedules\/([^/]+)$/, (s, m) => {
  const schedule = s.schedules.get(m[1]);
  return schedule ? ok(schedule) : notFound("subscription schedule");
});
route("POST", /^\/v1\/subscription_schedules\/([^/]+)$/, (s, m, call) => {
  const schedule = s.schedules.get(m[1]);
  if (!schedule) return notFound("subscription schedule");
  const phases = Array.isArray(call.body.phases) ? (call.body.phases as StripeObj[]) : [];
  const first = rec((schedule.phases as StripeObj[])[0]);
  schedule.phases = phases.map((p, i) => {
    const price = str(rec((Array.isArray(p.items) ? (p.items as StripeObj[]) : [])[0]).price);
    const discounts = (Array.isArray(p.discounts) ? (p.discounts as StripeObj[]) : []).map((d) => ({ coupon: d.coupon ?? null, discount: d.discount ?? null, promotion_code: d.promotion_code ?? null }));
    const common = { items: [{ price, quantity: 1 }], discounts, metadata: rec(p.metadata) };
    return i === 0
      ? { start_date: Number(first.start_date), end_date: Number(first.end_date), ...common }
      : { start_date: Number(first.end_date), end_date: Number(first.end_date) + 30 * DAY, ...common };
  });
  return ok(schedule);
});
route("POST", /^\/v1\/subscription_schedules\/([^/]+)\/release$/, (s, m) => {
  const schedule = s.schedules.get(m[1]);
  if (!schedule) return notFound("subscription schedule");
  schedule.status = "released";
  const sub = s.subscriptions.get(String(schedule.subscription));
  if (sub) sub.schedule = null;
  return ok(schedule);
});

// ── Invoices ─────────────────────────────────────────────────────────────────
route("POST", /^\/v1\/invoices\/create_preview$/, (s, _m, call) => {
  const details = rec(call.body.subscription_details);
  const items = Array.isArray(details.items) ? (details.items as StripeObj[]) : [];
  // With no simulated change (the renewal preview) the invoice is for the subscription's own price.
  const subscription = s.subscriptions.get(str(call.body.subscription) ?? "");
  const price = s.prices.get(str(items[0]?.price) ?? (subscription ? subscription.priceId : ""));
  const net = Number(price?.unit_amount ?? 0);
  const tax = Math.round(net * 0.2);
  return ok({
    object: "invoice",
    currency: "gbp",
    subtotal: net,
    total_excluding_tax: net,
    total: net + tax,
    amount_due: net + tax,
    total_taxes: [{ amount: tax }],
    lines: list([{ description: "Fake proration", amount: net }]),
  });
});
route("GET", /^\/v1\/invoices\/([^/]+)$/, (s, m) => {
  const inv = s.invoices.get(m[1]);
  return inv ? ok(inv) : notFound("invoice");
});
route("GET", /^\/v1\/invoices$/, (s, _m, call) => ok(list([...s.invoices.values()].filter((i) => !call.query.customer || i.customer === call.query.customer))));

// ── Promotion codes ──────────────────────────────────────────────────────────
route("GET", /^\/v1\/promotion_codes$/, (s, _m, call) => ok(list([...s.promotionCodes.values()].filter((p) => p.code === call.query.code && p.active === true))));

// ── Products and prices ──────────────────────────────────────────────────────
route("POST", /^\/v1\/products$/, (s, _m, call) => {
  const id = nextId(s, "prod");
  const p: StripeObj = { id, object: "product", name: call.body.name, active: true, description: call.body.description ?? null, metadata: rec(call.body.metadata) };
  s.products.set(id, p);
  return ok(p);
});
route("POST", /^\/v1\/products\/([^/]+)$/, (s, m, call) => {
  const p = s.products.get(m[1]);
  if (!p) return notFound("product");
  for (const key of ["name", "description", "metadata"] as const) if (call.body[key] !== undefined) p[key] = call.body[key];
  p.active = call.body.active === undefined ? p.active : call.body.active === "true";
  return ok(p);
});
route("POST", /^\/v1\/prices$/, (s, _m, call) => {
  if (!s.products.has(String(call.body.product ?? ""))) return bad("product is required and must exist");
  const id = nextId(s, "price");
  const price: StripeObj = {
    id,
    object: "price",
    product: call.body.product,
    unit_amount: Number(call.body.unit_amount),
    currency: call.body.currency,
    recurring: { interval: rec(call.body.recurring).interval },
    active: true,
    metadata: rec(call.body.metadata),
  };
  s.prices.set(id, price);
  return ok(price);
});
route("GET", /^\/v1\/prices\/([^/]+)$/, (s, m) => {
  const price = s.prices.get(m[1]);
  return price ? ok(price) : notFound("price");
});
route("POST", /^\/v1\/prices\/([^/]+)$/, (s, m, call) => {
  const price = s.prices.get(m[1]);
  if (!price) return notFound("price");
  if (call.body.active !== undefined) price.active = call.body.active === "true";
  return ok(price);
});

/** Answers one `/v1/*` call. Idempotent writes: the same Idempotency-Key replays the first answer, like the real API. */
export function answerStripe(s: FakeStripeState, replays: Map<string, StripeReply>, call: StripeCall): StripeReply {
  const replayKey = call.idempotencyKey && call.method !== "GET" ? `${call.method} ${call.path} ${call.idempotencyKey}` : null;
  if (replayKey && replays.has(replayKey)) return replays.get(replayKey) as StripeReply;
  let reply: StripeReply = { status: 404, body: { error: { type: "invalid_request_error", message: `unknown fake stripe path ${call.method} ${call.path}` } } };
  for (const r of ROUTES) {
    if (r.method !== call.method) continue;
    const m = r.re.exec(call.path);
    if (m) {
      reply = r.handle(s, m, call);
      break;
    }
  }
  if (replayKey && reply.status < 300) replays.set(replayKey, reply);
  return reply;
}

// ── Arrangement helpers for specs (the /__control/stripe/put endpoint) ───────

export type PutKind = "customer" | "subscription" | "invoice" | "payment_method" | "promotion_code" | "price" | "product";

/** Stores an object exactly as given (specs build Stripe-shaped objects with the `fakeStripe` builders). */
export function putObject(s: FakeStripeState, kind: PutKind, obj: StripeObj): StripeReply {
  const id = str(obj.id);
  if (!id) return bad("id is required");
  switch (kind) {
    case "customer":
      s.customers.set(id, { object: "customer", balance: 0, metadata: {}, invoice_settings: { default_payment_method: null }, ...obj });
      break;
    case "subscription": {
      // `obj` is the simplified Sub shape (priceId, period_start/end, status, pause_collection ...), not Stripe's JSON.
      const { priceId, customer, ...overrides } = obj;
      createSubscription(s, { id, customer: String(customer), priceId: String(priceId), overrides: overrides as Partial<Sub> });
      break;
    }
    case "invoice":
      s.invoices.set(id, { object: "invoice", ...obj });
      break;
    case "payment_method":
      s.paymentMethods.set(id, { object: "payment_method", ...obj });
      break;
    case "promotion_code":
      s.promotionCodes.set(id, { object: "promotion_code", active: true, ...obj });
      break;
    case "price":
      s.prices.set(id, { object: "price", active: true, currency: "gbp", ...obj });
      break;
    case "product":
      s.products.set(id, { object: "product", active: true, ...obj });
      break;
  }
  return ok({ ok: true, id });
}
