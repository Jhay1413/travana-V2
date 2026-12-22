import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ISELL_ERROR_CODES } from "@shared/isell-check/isell-check.contract";
import { ISELL_PLATFORM_LIMITS, ISELL_PLATFORM_PROBLEMS } from "@shared/isell-check/isell-settings.contract";
import { failure, ok, toolError } from "../isell-check/isell-mcp.result";
import { isellPlatformService } from "./isell-platform.service";
import type { PlatformToken } from "./isell-platform.types";

export const ISELL_PLATFORM_MCP_TOOL_NAMES = ["list_platform_jobs", "submit_platform_checks", "report_agency_problem"] as const;

const PAYLOAD_HELP =
  "booking = the booking-check payload (isell_reference MUST equal the job's hays_ref). The overview payload is the normal one (fast: read ONLY the iSell Overview tab): scope \"overview\", isell_reference (HAY-1234567), checked_at (ISO 8601 with offset), departure_date, payment_due_date (YYYY-MM-DD), " +
  "payments{currency,amount_paid (total paid so far),deposit_method and deposit_date (of that payment: only if the Overview tab shows them, else null),balance_due,balance_status(due|overdue|paid)}, optional pricing{currency,gross_total_price} only if the Overview tab shows a total, optional flags[]. " +
  "The full spec 2.0 payload (hotel, flights, passengers, costings: omit scope or send scope \"full\") is still accepted unchanged: isell_reference, account_holder, hm_booking_reference, checked_at, " +
  "accommodation{hotel_name,resort,nights,room_code,room_type,board_basis}, transfers_included, flights{outbound,return}{flight_number,departure_airport,departure_datetime,arrival_airport,arrival_datetime}, " +
  "party{adults,children,infants,total_passengers}, passengers[]{title,first_name,last_name,date_of_birth,lead}, lead_contact{email,email_source}, " +
  "pricing{currency,gross_package_price,promo_discount,service_charge,gross_total_price}, departure_date, payment_due_date, " +
  "payments{currency,deposit_paid,deposit_method,deposit_date,costings_deposit,balance_due,balance_status,direct_debit}, flags[]. " +
  "Money is a number with at most 2 decimals; send null for a missing value. " +
  "flags[] and deposit_method are short free text: they must NEVER include names, dates of birth, email addresses or phone numbers (anything like that is removed).";

// Looser than the REST contract on purpose: the field-by-field checks run in the service so a bad booking becomes a readable
// per-job status instead of a rejected call.
const submitArgs = z.object({
  checks: z
    .array(z.object({ job_id: z.string().describe("job_id from list_platform_jobs"), booking: z.record(z.string(), z.unknown()).describe("The booking-check payload") }))
    .describe(`1 to ${ISELL_PLATFORM_LIMITS.jobsMax} checks`),
});

const problemArgs = z.object({
  job_id: z.string().optional().describe("The job whose agency could not be read (or send vault_label)"),
  vault_label: z.string().optional().describe("The vault entry name of the agency (or send job_id)"),
  problem: z.enum(ISELL_PLATFORM_PROBLEMS).describe("needs_mfa (iSell asked for a login code), bad_login (login refused), captcha, or wrong_agency (the agency name shown in iSell is not the one in the job)"),
});

/**
 * The tools of the ONE platform Grok Bot. Registered only for the platform token: the bot has no agency, so every tool
 * works from job ids and Travana derives the agency itself. Replies carry job ids, HAY references and agency names only.
 */
export function registerPlatformTools(server: McpServer, token: PlatformToken): void {
  server.registerTool(
    "list_platform_jobs",
    {
      title: "List iSell jobs for all agencies",
      description:
        "The bookings Travana wants checked now, grouped by agency: {total, agencies:[{agency:{name, vault_label}, jobs:[{job_id, hays_ref, reason, target_date}]}]}. " +
        "Only agencies that are connected and not paused appear, at most 200 jobs per call, shared fairly between agencies. For each agency open its vault entry named exactly vault_label. No customer data.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return ok(await isellPlatformService.listJobs());
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "submit_platform_checks",
    {
      title: "Submit booking checks for jobs",
      description: `Store what iSell shows for the jobs you were given. One result per job: created, updated, stale, unmatched, ambiguous, invalid, unknown_job, job_closed, hay_mismatch or agency_not_ready; one bad job never rejects the others. ${PAYLOAD_HELP}`,
      inputSchema: submitArgs,
    },
    async (args) => {
      try {
        if (args.checks.length === 0 || args.checks.length > ISELL_PLATFORM_LIMITS.jobsMax) {
          return toolError({ error: `Send 1 to ${ISELL_PLATFORM_LIMITS.jobsMax} checks`, status: 400, code: ISELL_ERROR_CODES.invalid });
        }
        return ok({ results: await isellPlatformService.submitChecks(token, args.checks) });
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "report_agency_problem",
    {
      title: "Report a problem reading an agency",
      description:
        "Call this when you cannot read an agency's iSell: needs_mfa, bad_login, captcha, or wrong_agency (the agency name shown in iSell does not match). Travana pauses that agency and tells its owner and the Super Admins. Then skip that agency and carry on with the others. Send job_id or vault_label.",
      inputSchema: problemArgs,
    },
    async (args) => {
      try {
        return ok(await isellPlatformService.reportProblem(token, args));
      } catch (err) {
        return failure(err);
      }
    },
  );
}
