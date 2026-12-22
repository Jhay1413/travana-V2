import type { Request, Response } from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { INTEGRATION_TOKEN_KIND_ISELL_PLATFORM, type IntegrationTokenKind } from "@shared/schema";
import { ISELL_LIMITS } from "@shared/isell-check/isell-check.contract";
import { isellSettingsService } from "../isell-settings/isell-settings.service";
import { registerPlatformTools } from "../isell-platform/isell-platform.mcp";
import { isellCheckService } from "./isell-check.service";
import { parseBatchChecks, parseIsellCheck } from "./isell-check.validator";
import { failure, ok, toolError } from "./isell-mcp.result";

// MCP connector for the agency's Grok Bot: the same three operations as the REST endpoints, over Streamable HTTP in
// stateless mode (one McpServer + transport per request, no sessions). The agency comes from the Bearer token that
// requireIntegrationToken already verified; a tool never sees another agency. Results carry no personal data: the
// request log and Grok's own transcript both keep them.

export const ISELL_MCP_TOOL_NAMES = ["list_pending_checks", "submit_booking_check", "submit_booking_checks_batch"] as const;

const PAYLOAD_HELP =
  "Booking-check payload. The overview payload is the normal one (fast: read ONLY the iSell Overview tab): scope \"overview\", isell_reference (HAY-1234567), checked_at (ISO 8601 with offset), departure_date, payment_due_date (YYYY-MM-DD), " +
  "payments{currency,amount_paid (total paid so far),deposit_method and deposit_date (of that payment: only if the Overview tab shows them, else null),balance_due,balance_status(due|overdue|paid)}, optional pricing{currency,gross_total_price} only if the Overview tab shows a total, optional flags[]. " +
  "The full spec 2.0 payload (hotel, flights, passengers, costings: omit scope or send scope \"full\") is still accepted unchanged: isell_reference, account_holder, hm_booking_reference, checked_at, " +
  "accommodation{hotel_name,resort,nights,room_code,room_type,board_basis}, transfers_included, flights{outbound,return}{flight_number,departure_airport,departure_datetime,arrival_airport,arrival_datetime}, " +
  "party{adults,children,infants,total_passengers}, passengers[]{title,first_name,last_name,date_of_birth,lead}, lead_contact{email,email_source}, " +
  "pricing{currency,gross_package_price,promo_discount,service_charge,gross_total_price}, departure_date, payment_due_date, " +
  "payments{currency,deposit_paid,deposit_method,deposit_date,costings_deposit,balance_due,balance_status,direct_debit}, flags[]. " +
  "Money is a number with at most 2 decimals; send null for a missing value. " +
  "flags[] and deposit_method are short free text: they must NEVER include names, dates of birth, email addresses or phone numbers (anything like that is removed).";

/** Looser than the REST contract on purpose: the field-by-field checks run in the handler so a bad booking becomes a readable tool error. */
const bookingArgs = z.object({}).passthrough();
const batchArgs = z.object({
  checked_at: z.string().optional().describe("Default checked_at for bookings that do not carry their own"),
  bookings: z.array(z.record(z.string(), z.unknown())).describe(`1 to ${ISELL_LIMITS.batchMax} booking-check payloads`),
});

/** Who is connected: an agency token (its agency) or the platform token (no agency). `kind` absent = an agency token. */
export interface IsellMcpToken {
  id: string;
  orgId: string | null;
  kind?: IntegrationTokenKind;
}

/**
 * A fresh MCP server bound to one token. The tools depend on the KIND of token: an agency token gets the three agency
 * tools for its own agency; the platform token gets the platform tools and nothing else (and an agency token can never
 * call a platform tool, nor the platform token an agency tool: the tool simply does not exist for it). Exported for tests.
 */
export function buildIsellMcpServer(token: IsellMcpToken): McpServer {
  if (token.kind === INTEGRATION_TOKEN_KIND_ISELL_PLATFORM) {
    const platformServer = new McpServer({ name: "travana-isell-platform", version: "1.0.0" });
    registerPlatformTools(platformServer, { id: token.id });
    return platformServer;
  }
  const server = new McpServer({ name: "travana-isell-check", version: "1.0.0" });
  if (!token.orgId) return server; // an agency token always has its agency; with none there is nothing to offer
  registerAgencyTools(server, { id: token.id, orgId: token.orgId });
  return server;
}

function registerAgencyTools(server: McpServer, token: { id: string; orgId: string }): void {
  server.registerTool(
    "list_pending_checks",
    {
      title: "List pending iSell checks",
      description: "Bookings Travana is waiting on a check for: HAY reference, why (after_booking, pre_balance, or manual when a staff member pressed Check iSell now) and the date it is for. No customer names.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        await isellSettingsService.assertOwnGrokAllowed(token.orgId);
        const checks = await isellCheckService.pendingChecks(token.orgId);
        return ok({ checks });
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "submit_booking_check",
    {
      title: "Submit one booking check",
      description: `Store the read-only iSell check of ONE booking. ${PAYLOAD_HELP}`,
      inputSchema: bookingArgs,
    },
    async (args) => {
      try {
        await isellSettingsService.assertOwnGrokAllowed(token.orgId);
        const parsed = parseIsellCheck(args);
        if (!parsed.ok) return toolError({ error: "Validation failed", status: 400, code: "ISELL_INVALID", errors: parsed.errors });
        const result = await isellCheckService.submit(token.orgId, token.id, parsed.data);
        return ok({ isell_reference: parsed.data.haysRef, status: result.status, check_id: result.checkId, flags: result.serverFlags });
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "submit_booking_checks_batch",
    {
      title: "Submit many booking checks",
      description: `Store the checks of up to ${ISELL_LIMITS.batchMax} bookings. One status per booking (created, updated, stale, unmatched, ambiguous, invalid); one bad booking never rejects the others. Each booking: ${PAYLOAD_HELP}`,
      inputSchema: batchArgs,
    },
    async (args) => {
      try {
        await isellSettingsService.assertOwnGrokAllowed(token.orgId);
        const parsed = parseBatchChecks(args);
        if (!parsed.ok) return toolError({ error: "Validation failed", status: 400, code: "ISELL_INVALID", errors: parsed.errors });
        const results = await isellCheckService.submitBatch(token.orgId, token.id, parsed.items);
        return ok({ results });
      } catch (err) {
        return failure(err);
      }
    },
  );
}

const NOT_ALLOWED = { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null };

export const isellMcpController = {
  /** POST /isell/mcp: one stateless JSON-RPC exchange. */
  async handle(req: Request, res: Response): Promise<void> {
    const token = req.integrationToken;
    if (!token) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const server = buildIsellMcpServer({ id: token.id, orgId: token.orgId, kind: token.kind });
    // JSON replies (no SSE stream): nothing server-initiated exists in a stateless connector.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      // express.json already consumed the stream: hand the SDK the parsed body.
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("[isell-mcp] transport failed:", err instanceof Error ? err.message : "unknown error");
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  },

  /** GET / DELETE: stateless mode has no server-initiated stream and no session to end. */
  notAllowed(_req: Request, res: Response): void {
    res.setHeader("Allow", "POST");
    res.status(405).json(NOT_ALLOWED);
  },
};
