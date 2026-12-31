/**
 * A loopback HTTP server that stands in for the two message providers, so a spec can prove "exactly one WhatsApp
 * template send to +44..., zero SMS" without anything leaving this machine:
 *
 *  - Connexa (SMS):  POST /connexa/api/issue-token, POST /connexa/api/schedule-message
 *  - SendSeven (WhatsApp, the workspace API):
 *      GET  /sendseven/channels, /channels/types, /channels/health
 *      POST /sendseven/channel-connect-tokens               (a connect link; the url is about:blank#..., so nothing can be opened)
 *      POST /sendseven/channel-connect-tokens/delegate      (the "email a colleague" link; no email is sent)
 *      DELETE /sendseven/channels/:id                       (removes the channel from the fake's list)
 *      GET  /sendseven/whatsapp-templates
 *      POST /sendseven/whatsapp-templates                   (create: the template starts PENDING, like Meta's review)
 *      POST /sendseven/whatsapp-templates/sync              (a no-op that answers the counts)
 *      DELETE /sendseven/whatsapp-templates/:id
 *      POST /sendseven/whatsapp-templates/:name/send        (a template send)
 *      POST /sendseven/conversations/check-existing         (is there an open chat / is the 24h window open)
 *      POST /sendseven/messages                             (a plain text message)
 *      GET  /sendseven/conversations?contact_id=|search=    (the chats of the contacts in `contactPhones`)
 *  - Stripe (billing): every /v1/* call of the server's Stripe SDK (see helpers/fake-stripe.ts); arranged and read
 *    through the `fakeStripe` client at the bottom of this file. The server reaches it via STRIPE_API_HOST/PORT.
 *
 * Every call is recorded. The suite starts it once (global-setup.ts) and the test server is pointed at it through
 * CONNEXA_BASE_URL (env.ts). SendSeven is reached through a per-agency integration row whose base_url is
 * `${FAKE_PROVIDERS_URL}/sendseven` (see helpers/messaging.ts), so it is only used by agencies that a spec sets up.
 *
 * Specs talk to it over HTTP (they run in worker processes), through the `fakeProviders` client below.
 * Connexa answers 401 until a spec arms it, so an existing spec that triggers an SMS still ends in a failed row.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { FAKE_PROVIDERS_PORT, FAKE_PROVIDERS_URL } from "./env";
import { E2E_STRIPE_KEY_PREFIX, FAKE_CONNEXA_EMAIL, FAKE_CONNEXA_PASSWORD } from "./safety-guard";
import {
  answerStripe,
  completeCheckout,
  createFakeStripeState,
  parseStripeForm,
  putObject,
  type PutKind,
  type StripeObj,
  type StripeReply,
} from "./fake-stripe";

export { FAKE_CONNEXA_EMAIL, FAKE_CONNEXA_PASSWORD, FAKE_PROVIDERS_PORT, FAKE_PROVIDERS_URL };
/** The SendSeven token written (encrypted) into a spec's integration row. */
export const FAKE_SENDSEVEN_TOKEN = "e2e-fake-sendseven-token";
/**
 * A second token the fake treats as "WhatsApp needs reconnecting": channel health flags the number as disconnected
 * (token_invalidated). It is decided per token, so one agency can look dropped without touching any other spec's agency.
 */
export const FAKE_RECONNECT_TOKEN = "e2e-fake-sendseven-token-needs-reconnect";
/** A SendSeven contact id with this prefix has an open 24 hour window on the fake (see the check-existing answer). */
export const FAKE_OPEN_WINDOW_CONTACT_PREFIX = "e2e-open-";

export interface RecordedCall {
  seq: number;
  provider: "connexa" | "sendseven" | "stripe";
  method: string;
  /** Path below the provider prefix, e.g. "/api/schedule-message" or "/whatsapp-templates/booking_ok/send". */
  path: string;
  query: Record<string, string>;
  body: unknown;
  /** The Bearer token the caller presented. */
  token: string | null;
  /** The HTTP status the fake answered with (set once it has answered). */
  status?: number;
  /** Stripe only: the Idempotency-Key header of a write. */
  idempotencyKey?: string | null;
}

export interface FakeChannel {
  id: string;
  channel_type: string;
  name?: string;
  is_active: boolean;
  is_verified: boolean;
  identifier?: string | null;
  phone_number_formatted?: string | null;
  created_at?: string;
  activation_status?: string | null;
  setup_pending_reason?: string | null;
}

/** One entry of the channel health report. */
export interface FakeHealthEntry {
  id: string;
  name: string;
  channel_type: string;
  connection_status: string;
  last_error: string | null;
  last_error_at: string | null;
}

export interface FakeTemplate {
  id: string;
  channel_id: string;
  name: string;
  language: string;
  category: string;
  header_type: string | null;
  header_text: string | null;
  body_text: string;
  footer_text: string | null;
  buttons: null;
  status: string;
  /** What Meta said when it rejected the template (the server reads rejected_reason). */
  rejected_reason?: string | null;
  quality_score: null;
  parameter_format: "positional";
  last_synced_at: null;
  created_at: string;
  updated_at: string;
}

export interface FakeConfig {
  /** Connexa accepts logins and messages only while armed. */
  connexaArmed: boolean;
  /** The channels SendSeven lists. */
  channels: FakeChannel[];
  /** The channel types SendSeven says can be connected (the Integrations page offers these). */
  channelTypes: string[];
  /** The health report. null = the old behaviour (clean, or every channel dropped for FAKE_RECONNECT_TOKEN). */
  health: FakeHealthEntry[] | null;
  /** The approved templates SendSeven lists. */
  templates: FakeTemplate[];
  /** A template send answers success:false. */
  templateSendFails: boolean;
  /** A template send answers an HTTP error. */
  templateSendErrors: boolean;
  /** WhatsApp number of each SendSeven contact that has a chat (contact id -> number), read by GET /conversations. */
  contactPhones: Record<string, string>;
}

export const FAKE_WHATSAPP_CHANNEL: FakeChannel = { id: "fake-wa-channel", channel_type: "whatsapp", name: "E2E WhatsApp", is_active: true, is_verified: true };

export function fakeTemplate(name: string, bodyText: string, over: Partial<FakeTemplate> = {}): FakeTemplate {
  return {
    id: `tpl-${name}`,
    channel_id: FAKE_WHATSAPP_CHANNEL.id,
    name,
    language: "en_GB",
    category: "UTILITY",
    header_type: null,
    header_text: null,
    body_text: bodyText,
    footer_text: null,
    buttons: null,
    status: "APPROVED",
    quality_score: null,
    parameter_format: "positional",
    last_synced_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

function defaultConfig(): FakeConfig {
  return {
    connexaArmed: false,
    channels: [FAKE_WHATSAPP_CHANNEL],
    channelTypes: ["whatsapp"],
    health: null,
    templates: [
      fakeTemplate("booking_confirmed", "Hi {{1}}, your booking to {{2}} is confirmed."),
      fakeTemplate("portal_ready_msg", "Hi {{1}}, your portal is ready: {{2}}"),
      fakeTemplate("balance_reminder_msg", "Hi {{1}}, your balance for {{2}} is due on {{3}}."),
      fakeTemplate("departure_reminder_msg", "Hi {{1}}, you fly to {{2}} on {{3}}. Booking {{4}}."),
    ],
    templateSendFails: false,
    templateSendErrors: false,
    contactPhones: {},
  };
}

/** Pure request handler state, so it is unit-testable without a socket. */
export function createFakeProvidersState() {
  let config = defaultConfig();
  let calls: RecordedCall[] = [];
  let seq = 0;
  let stripe = createFakeStripeState();
  let stripeReplays = new Map<string, StripeReply>();
  return {
    config: () => config,
    calls: () => calls,
    /** The in-memory Stripe (customers, subscriptions, prices ...) and its idempotent-write replay cache. */
    stripe: () => ({ state: stripe, replays: stripeReplays }),
    reset(): void {
      config = defaultConfig();
      calls = [];
      seq = 0;
      stripe = createFakeStripeState();
      stripeReplays = new Map();
    },
    configure(patch: Partial<FakeConfig>): void {
      config = { ...config, ...patch };
    },
    record(call: Omit<RecordedCall, "seq">): number {
      seq += 1;
      calls.push({ ...call, seq });
      return seq;
    },
    setStatus(n: number, status: number): void {
      const c = calls.find((x) => x.seq === n);
      if (c) c.status = status;
    },
  };
}
export type FakeProvidersState = ReturnType<typeof createFakeProvidersState>;

type Reply = { status: number; body: unknown };
const ok = (body: unknown): Reply => ({ status: 200, body });

/** Answers one request and notes the answer on the recorded call. Exported for the unit test. */
export function answer(state: FakeProvidersState, call: Omit<RecordedCall, "seq">): Reply {
  const n = state.record(call);
  const reply = route(state, call, n);
  state.setStatus(n, reply.status);
  return reply;
}

function route(state: FakeProvidersState, call: Omit<RecordedCall, "seq">, n: number): Reply {
  const cfg = state.config();
  if (call.provider === "stripe") {
    // Only the fake test key is accepted, like the safety guard demands of the server.
    if (!call.token?.startsWith(E2E_STRIPE_KEY_PREFIX)) return { status: 401, body: { error: { type: "invalid_request_error", message: "Invalid API Key provided" } } };
    const { state: stripeState, replays } = state.stripe();
    return answerStripe(stripeState, replays, {
      method: call.method,
      path: call.path,
      query: call.query,
      body: (call.body ?? {}) as StripeObj,
      idempotencyKey: call.idempotencyKey ?? null,
    });
  }
  // A SendSeven workspace whose WhatsApp login was invalidated refuses every send, like the real one does.
  if (call.provider === "sendseven" && call.token === FAKE_RECONNECT_TOKEN && call.method === "POST") {
    return { status: 401, body: { detail: "token_invalidated" } };
  }

  if (call.provider === "connexa") {
    if (!cfg.connexaArmed) return { status: 401, body: { error: "fake provider is not armed" } };
    // expires_in of 1 second: the server only caches a token that outlives its 30 second refresh lead, so every send
    // asks for a fresh one (a spec can count exactly one token request per attempt, whatever ran before it).
    if (call.path === "/api/issue-token") return ok({ access_token: "fake-connexa-token", expires_in: 1 });
    if (call.path === "/api/schedule-message") return ok({ response: { status: "accepted", data: { uuid: `fake-sms-${n}` } } });
    return { status: 404, body: { error: "unknown connexa path" } };
  }

  if (call.method === "GET" && call.path === "/channels") return ok(cfg.channels);
  if (call.method === "GET" && call.path === "/channels/types") {
    return ok({ available: cfg.channelTypes, coming_soon: [], all_types: cfg.channelTypes.map((t) => ({ value: t, display_name: t, is_available: true })) });
  }
  if (call.method === "POST" && call.path === "/channel-connect-tokens") {
    const allowed = (call.body as { allowed_channel_types?: string[] } | null)?.allowed_channel_types ?? [];
    return { status: 201, body: { id: `fake-token-${n}`, connect_url: `about:blank#fake-connect-${n}`, token: `fake-connect-token-${n}`, expires_at: new Date(Date.now() + 86_400_000).toISOString(), allowed_channel_types: allowed } };
  }
  if (call.method === "POST" && call.path === "/channel-connect-tokens/delegate") {
    const email = (call.body as { email?: string } | null)?.email ?? "";
    return { status: 201, body: { success: true, token_id: `fake-token-${n}`, connect_url: `about:blank#fake-delegate-${n}`, expires_at: new Date(Date.now() + 86_400_000).toISOString(), email_sent: true, sent_to: email } };
  }
  const delChannel = /^\/channels\/([^/]+)$/.exec(call.path);
  if (call.method === "DELETE" && delChannel) {
    const id = decodeURIComponent(delChannel[1]);
    state.configure({ channels: cfg.channels.filter((c) => c.id !== id) });
    return ok({ ok: true });
  }
  if (call.method === "GET" && call.path === "/channels/health") {
    if (cfg.health) {
      const integrations = cfg.health.map((h) => ({ ...h, integration_type: null, email_address: null }));
      return ok({ has_errors: integrations.length > 0, error_count: integrations.length, integrations });
    }
    if (call.token === FAKE_RECONNECT_TOKEN) {
      const integrations = cfg.channels.map((c) => ({
        id: c.id,
        name: c.name ?? c.id,
        channel_type: c.channel_type,
        integration_type: null,
        connection_status: "disconnected",
        last_error: "token_invalidated",
        last_error_at: null,
        email_address: null,
      }));
      return ok({ has_errors: true, error_count: integrations.length, integrations });
    }
    return ok({ has_errors: false, error_count: 0, integrations: [] });
  }
  if (call.method === "POST" && call.path === "/whatsapp-templates") {
    const b = (call.body ?? {}) as {
      channel_id?: string;
      name?: string;
      category?: string;
      language?: string;
      components?: { type: string; text?: string }[];
    };
    if (!b.name) return { status: 422, body: { detail: "name is required" } };
    const parts = b.components ?? [];
    const header = parts.find((c) => c.type === "HEADER");
    const body = parts.find((c) => c.type === "BODY");
    const footer = parts.find((c) => c.type === "FOOTER");
    const channelId = b.channel_id ?? FAKE_WHATSAPP_CHANNEL.id;
    if (cfg.templates.some((t) => t.name === b.name && t.channel_id === channelId)) {
      return ok({ success: false, error: "A template with this name already exists", error_code: 2388024 });
    }
    const created = fakeTemplate(b.name, body?.text ?? "", {
      channel_id: channelId,
      language: b.language ?? "en",
      category: b.category ?? "UTILITY",
      header_type: header ? "TEXT" : null,
      header_text: header?.text ?? null,
      footer_text: footer?.text ?? null,
      status: "PENDING",
    });
    state.configure({ templates: [...cfg.templates, created] });
    return ok({ success: true, id: created.id, template_id: `meta-${created.id}`, status: "PENDING", error: null });
  }
  if (call.method === "POST" && call.path === "/whatsapp-templates/sync") return ok({ synced: cfg.templates.length, added: 0, updated: 0, removed: 0, errors: [] });
  const del = /^\/whatsapp-templates\/([^/]+)$/.exec(call.path);
  if (call.method === "DELETE" && del) {
    const id = decodeURIComponent(del[1]);
    state.configure({ templates: cfg.templates.filter((t) => t.id !== id) });
    return ok({ success: true });
  }
  if (call.method === "GET" && call.path === "/whatsapp-templates") {
    const channelId = call.query.channel_id;
    const templates = cfg.templates.filter((t) => !channelId || t.channel_id === channelId);
    return ok({ templates, total: templates.length });
  }
  const send = /^\/whatsapp-templates\/([^/]+)\/send$/.exec(call.path);
  if (call.method === "POST" && send) {
    if (cfg.templateSendErrors) return { status: 500, body: { detail: "fake provider error" } };
    if (cfg.templateSendFails) {
      return ok({ success: false, message_id: null, external_id: null, conversation_id: "", error: "rejected", error_code: 131000, error_details: "fake provider rejected the template" });
    }
    return ok({ success: true, message_id: `fake-wa-${n}`, external_id: `wamid.fake${n}`, conversation_id: `fake-conv-${n}`, error: null, error_code: null, error_details: null });
  }
  if (call.method === "POST" && call.path === "/conversations/check-existing") {
    // A contact whose id starts with "e2e-open-" has the 24 hour window open (a plain text goes out, not a template).
    const contactId = (call.body as { contact_id?: string } | null)?.contact_id ?? "";
    if (contactId.startsWith(FAKE_OPEN_WINDOW_CONTACT_PREFIX)) {
      return ok({ has_existing_open: true, existing_open_conversation_id: `fake-open-conv-${contactId}`, requires_template: false, window_status: { in_window: true, requires_template: false } });
    }
    return ok({ has_existing_open: false, existing_open_conversation_id: null, requires_template: true });
  }
  if (call.method === "GET" && call.path === "/conversations") {
    // Which number a linked contact has, and whether a chat exists for a number (matched on its digits).
    const { contact_id: contactId, search } = call.query as Record<string, string | undefined>;
    const items = Object.entries(cfg.contactPhones)
      .filter(([id, phone]) => (contactId ? id === contactId : !!search && phone.replace(/\D/g, "").includes(search)))
      .map(([id, phone]) => ({ id: `fake-open-conv-${id}`, channel_id: FAKE_WHATSAPP_CHANNEL.id, channel_type: "whatsapp", status: "open", contact_id: id, contact: { id, phone } }));
    return ok({ items, pagination: { total: items.length, page: 1, page_size: 50, total_pages: 1, has_next: false, has_prev: false } });
  }
  const conv = /^\/conversations\/([^/]+)$/.exec(call.path);
  if (call.method === "GET" && conv) {
    const id = decodeURIComponent(conv[1]);
    return ok({
      id,
      tenant_id: "fake-tenant",
      channel_id: FAKE_WHATSAPP_CHANNEL.id,
      channel_type: "whatsapp",
      status: "open",
      contact_id: `contact-of-${id}`,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
  }
  if (call.method === "GET" && call.path === "/messages") {
    // Outbound messages the fake already took for this conversation (so "someone already answered" can be read back).
    const conversationId = call.query.conversation_id;
    const items = state
      .calls()
      .filter((c) => c.provider === "sendseven" && c.method === "POST" && c.path === "/messages" && (c.body as { conversation_id?: string } | null)?.conversation_id === conversationId)
      .map((c) => ({ id: `fake-msg-${c.seq}`, conversation_id: conversationId, direction: "outbound", created_at: new Date().toISOString(), meta: (c.body as { meta?: unknown }).meta ?? null }));
    return ok({ items, pagination: { total: items.length, page: 1, page_size: 50, total_pages: 1, has_next: false, has_prev: false } });
  }
  if (call.method === "POST" && call.path === "/messages") return ok({ id: `fake-msg-${n}`, status: "sent", error_message: null });
  return { status: 404, body: { detail: `unknown fake sendseven path ${call.method} ${call.path}` } };
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve(null);
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve(text);
      }
    });
  });
}

function send(res: ServerResponse, reply: Reply): void {
  res.writeHead(reply.status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(reply.body));
}

export interface RunningFakeProviders {
  url: string;
  state: FakeProvidersState;
  close: () => Promise<void>;
}

/** Starts the server on 127.0.0.1 only. Throws if the port is taken (a leftover run). */
export async function startFakeProviders(port: number = FAKE_PROVIDERS_PORT): Promise<RunningFakeProviders> {
  const state = createFakeProvidersState();
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const body = await readBody(req);

    // Control surface for specs; never recorded.
    if (url.pathname === "/__control/calls" && req.method === "GET") return send(res, ok(state.calls()));
    if (url.pathname === "/__control/reset" && req.method === "POST") {
      state.reset();
      return send(res, ok({ ok: true }));
    }
    if (url.pathname === "/__control/template-status" && req.method === "POST") {
      const b = (body ?? {}) as { name?: string; status?: string; reason?: string | null };
      const cfg = state.config();
      if (!cfg.templates.some((t) => t.name === b.name)) return send(res, { status: 404, body: { error: `no fake template called ${String(b.name)}` } });
      state.configure({
        templates: cfg.templates.map((t) => (t.name === b.name ? { ...t, status: b.status ?? t.status, rejected_reason: b.reason ?? null, updated_at: new Date().toISOString() } : t)),
      });
      return send(res, ok({ ok: true }));
    }
    if (url.pathname === "/__control/add-template" && req.method === "POST") {
      const b = (body ?? {}) as { name?: string; bodyText?: string; status?: string };
      if (!b.name) return send(res, { status: 400, body: { error: "name is required" } });
      const cfg = state.config();
      state.configure({ templates: [...cfg.templates.filter((t) => t.name !== b.name), fakeTemplate(b.name, b.bodyText ?? "Hello {{1}}", { status: b.status ?? "APPROVED" })] });
      return send(res, ok({ ok: true }));
    }
    if (url.pathname === "/__control/config" && req.method === "POST") {
      state.configure((body ?? {}) as Partial<FakeConfig>);
      return send(res, ok(state.config()));
    }

    if (url.pathname === "/__control/stripe/put" && req.method === "POST") {
      const b = (body ?? {}) as { kind?: PutKind; object?: StripeObj };
      if (!b.kind || !b.object) return send(res, { status: 400, body: { error: "kind and object are required" } });
      const reply = putObject(state.stripe().state, b.kind, b.object);
      return send(res, reply);
    }
    if (url.pathname === "/__control/stripe/complete-checkout" && req.method === "POST") {
      const b = (body ?? {}) as { sessionId?: string };
      return send(res, completeCheckout(state.stripe().state, String(b.sessionId ?? "")));
    }

    const auth = req.headers.authorization;
    // Stripe: the SDK is told to use this host and port, so its paths are the plain /v1/* ones, form-encoded.
    if (url.pathname.startsWith("/v1/")) {
      const idem = req.headers["idempotency-key"];
      return send(
        res,
        answer(state, {
          provider: "stripe",
          method: req.method ?? "GET",
          path: url.pathname,
          query: Object.fromEntries(url.searchParams.entries()),
          body: typeof body === "string" ? parseStripeForm(body) : body,
          token: typeof auth === "string" ? auth.replace(/^Bearer\s+/i, "") : null,
          idempotencyKey: typeof idem === "string" ? idem : null,
        }),
      );
    }

    const m = /^\/(connexa|sendseven)(\/.*)$/.exec(url.pathname);
    if (!m) return send(res, { status: 404, body: { error: "unknown path" } });
    send(
      res,
      answer(state, {
        provider: m[1] as "connexa" | "sendseven",
        method: req.method ?? "GET",
        path: m[2],
        query: Object.fromEntries(url.searchParams.entries()),
        body,
        token: typeof auth === "string" ? auth.replace(/^Bearer\s+/i, "") : null,
      }),
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${actual}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ── The client specs use (they run in other processes than the server that hosts the fake) ──

async function control<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${FAKE_PROVIDERS_URL}/__control${path}`, init);
  if (!res.ok) throw new Error(`fake providers ${path} -> ${res.status}`);
  return (await res.json()) as T;
}

export interface TemplateSend {
  templateName: string;
  body: { whatsapp_id?: string; contact_id?: string; conversation_id?: string | null; channel_id?: string; language?: string | null; variable_values?: Record<string, string> };
}

export const fakeProviders = {
  /** Forget every call and put the configuration back to its default (disarmed Connexa, one WhatsApp channel, four templates). */
  reset: () => control<{ ok: true }>("/reset", { method: "POST" }),
  configure: (patch: Partial<FakeConfig>) =>
    control<FakeConfig>("/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }),
  /** Sets one template's status as Meta would (APPROVED, REJECTED with a reason, PAUSED, DISABLED, PENDING). Found by name. */
  setTemplateStatus: (name: string, status: "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED" | "PENDING", reason: string | null = null) =>
    control<{ ok: true }>("/template-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, status, reason }) }),
  /** Adds a template the way an older template written outside Travana would exist at Meta (default APPROVED). */
  addTemplate: (name: string, bodyText: string, status: string = "APPROVED") =>
    control<{ ok: true }>("/add-template", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, bodyText, status }) }),
  /** The templates the fake holds right now (every agency shares them, so use unique names). */
  async templates(): Promise<FakeTemplate[]> {
    return (await fakeProviders.configure({})).templates;
  },
  /** Connexa accepts logins and messages (an SMS can now be "sent" to the fake). */
  armConnexa: () => fakeProviders.configure({ connexaArmed: true }),
  calls: () => control<RecordedCall[]>("/calls"),
  /** The SMS actually accepted by the fake provider. */
  async sms(): Promise<{ to: string; message: string }[]> {
    return (await fakeProviders.calls())
      .filter((c) => c.provider === "connexa" && c.path === "/api/schedule-message")
      .map((c) => {
        const b = c.body as { contact_number: string; message: string };
        return { to: b.contact_number, message: b.message };
      });
  },
  /** Every WhatsApp template send the fake received. */
  async templateSends(): Promise<TemplateSend[]> {
    return (await fakeProviders.calls())
      .map((c) => ({ c, m: /^\/whatsapp-templates\/([^/]+)\/send$/.exec(c.path) }))
      .filter((x) => x.c.provider === "sendseven" && x.c.method === "POST" && x.m)
      .map((x) => ({ templateName: decodeURIComponent((x.m as RegExpExecArray)[1]), body: x.c.body as TemplateSend["body"] }));
  },
  /** Template sends the fake ACCEPTED (an invalidated login is refused, see FAKE_RECONNECT_TOKEN). */
  async deliveredTemplateSends(): Promise<TemplateSend[]> {
    return (await fakeProviders.calls())
      .map((c) => ({ c, m: /^\/whatsapp-templates\/([^/]+)\/send$/.exec(c.path) }))
      .filter((x) => x.c.provider === "sendseven" && x.c.method === "POST" && x.m && x.c.status === 200)
      .map((x) => ({ templateName: decodeURIComponent((x.m as RegExpExecArray)[1]), body: x.c.body as TemplateSend["body"] }));
  },
  /** Every plain WhatsApp text message the fake received. */
  async textMessages(): Promise<unknown[]> {
    return (await fakeProviders.calls()).filter((c) => c.provider === "sendseven" && c.method === "POST" && c.path === "/messages").map((c) => c.body);
  },
};

/** What a spec sees of the fake Stripe: every `/v1/*` call the server made, and ways to arrange Stripe's state. */
async function stripePut(kind: PutKind, object: StripeObj): Promise<void> {
  await control<{ ok: true }>("/stripe/put", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, object }) });
}

export const fakeStripe = {
  /** Every call the server made to the fake Stripe, in order (reset with fakeProviders.reset()). */
  async calls(): Promise<RecordedCall[]> {
    return (await fakeProviders.calls()).filter((c) => c.provider === "stripe");
  },
  /** Writes (non-GET) only, e.g. to assert "exactly one subscription update". */
  async writes(): Promise<RecordedCall[]> {
    return (await fakeStripe.calls()).filter((c) => c.method !== "GET");
  },
  /** Stores a Stripe customer exactly as given. */
  putCustomer: (id: string, extra: StripeObj = {}) => stripePut("customer", { id, ...extra }),
  /** A price of a plan, so a subscription (or the server's sync) can refer to it. */
  putPrice: (id: string, amountCents: number, interval: "month" | "year", extra: StripeObj = {}) =>
    stripePut("price", { id, unit_amount: amountCents, recurring: { interval }, product: "prod_fake_e2e", ...extra }),
  /**
   * A subscription. Fields: customer, priceId, status, cancel_at_period_end, pause_collection ({ behavior, resumes_at }),
   * period_start / period_end (seconds), schedule, latest_invoice. Defaults: active, a period starting now.
   */
  putSubscription: (id: string, fields: { customer: string; priceId: string } & StripeObj) => stripePut("subscription", { id, ...fields }),
  /** An invoice in Stripe's own shape; the helper fills the fields the gateway reads. */
  putInvoice: (id: string, fields: { customer: string; subscription?: string | null } & StripeObj) => {
    const { subscription, ...rest } = fields;
    const now = Math.floor(Date.now() / 1000);
    return stripePut("invoice", {
      id,
      number: `FAKE-${id}`,
      status: "paid",
      currency: "gbp",
      subtotal: 10000,
      total: 12000,
      amount_paid: 12000,
      total_taxes: [{ amount: 2000 }],
      period_start: now,
      period_end: now + 30 * 86_400,
      attempt_count: 1,
      hosted_invoice_url: `http://127.0.0.1/fake-invoice/${id}`,
      invoice_pdf: `http://127.0.0.1/fake-invoice/${id}.pdf`,
      status_transitions: { finalized_at: now, paid_at: now },
      parent: subscription ? { type: "subscription_details", subscription_details: { subscription } } : null,
      ...rest,
    });
  },
  putPaymentMethod: (id: string, customer: string | null, extra: StripeObj = { type: "card", card: { brand: "visa", last4: "4242" } }) => stripePut("payment_method", { id, customer, ...extra }),
  putPromotionCode: (id: string, code: string, extra: StripeObj = { promotion: { type: "coupon", coupon: { id: "co_fake", percent_off: 10, amount_off: null, name: "10% off" } } }) =>
    stripePut("promotion_code", { id, code, ...extra }),
  /** The customer "finishes" a Checkout session the server created: a subscription (or a saved card) appears. */
  completeCheckout: (sessionId: string) =>
    control<{ id: string; subscription: string | null; customer: string }>("/stripe/complete-checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId }) }),
};
