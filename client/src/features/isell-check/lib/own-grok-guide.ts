// The beginner's guide for connecting the agency's OWN Grok Bot (pure wording and rules, no React).
// Nothing here carries a secret: the token, the webhook key and the iSell login are pasted by the owner, never stored here.

/** Where an owner asks Travana to run the iSell check for them with Travana's platform Grok Bot. */
export const TRAVANA_SUPPORT_EMAIL = "support@travana.com";

/** The name the guide tells the owner to give their iSell login in Grok's vault (the prompt refers to it). */
export const OWN_VAULT_ENTRY_NAME = "iSell login";

/**
 * Grok Bot counts as connected once a token that still works has been used at least once (Grok has signed in to Travana).
 * Until then the step-by-step guide is shown open.
 */
export function ownGrokConnected(tokens: ReadonlyArray<{ revokedAt: string | null; lastUsedAt: string | null }> | undefined): boolean {
  return (tokens ?? []).some((t) => t.revokedAt === null && t.lastUsedAt !== null);
}

/** A ready email asking Travana to switch the agency to Travana's own Grok Bot. It asks for NO password: logins go privately. */
export function requestPlatformMailto(agencyName?: string | null): string {
  const subject = "Request: Travana Grok Bot for iSell booking checks";
  const body = [
    "Hello Travana support,",
    "",
    "Please set up the iSell booking check for our agency using Travana's own Grok Bot, so we don't have to set up our own.",
    "",
    `Agency name: ${agencyName?.trim() || ""}`,
    "Contact name:",
    "Best phone number to reach me:",
    "",
    "Please tell us how to send you our iSell login privately. (We have NOT put the password in this email.)",
    "",
    "Thank you",
  ].join("\n");
  return `mailto:${TRAVANA_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The routine prompt the owner pastes into their own Grok Bot. Plain text, no secret in it. */
export function ownGrokPrompt(): string {
  return [
    "You are our travel agency's iSell checker. You read the Hays iSell extranet READ ONLY and report what you see to Travana using the Travana connector. You never change anything in iSell.",
    "",
    "STEPS",
    "1. Call list_pending_checks on the Travana connector. It returns a list of checks {hays_ref, reason, target_date}. If the list is empty, stop.",
    `2. Log into iSell using the vault entry named "${OWN_VAULT_ENTRY_NAME}". Never type, read out, print or repeat a password, a login code or any secret anywhere (not in your reply, not in the summary, not in a tool call).`,
    "3. If iSell asks for a login code, refuses the login or shows a captcha, stop and say so in your summary. Do not retry the login.",
    "4. For each check, open the booking by its hays_ref (a HAY number such as HAY-1234567) and read ONLY the Overview tab: the amount paid so far, the balance due, the balance due date, the departure date and the status (and the total price, only if the Overview tab shows it). Do NOT open Package Detail, Passengers, Contact, Costings or Receipts. Do not read anything else.",
    "5. Build the overview payload: {\"scope\":\"overview\", isell_reference, checked_at, departure_date, payment_due_date, payments:{currency, amount_paid, deposit_method, deposit_date, balance_due, balance_status}, flags[]}. isell_reference MUST be the hays_ref you were given. If iSell shows a different booking for that number, skip it.",
    "6. Send the results with submit_booking_checks_batch, up to 200 bookings per call.",
    "7. Look at each result status. created and updated are done. stale means a newer check already exists (fine). unmatched, ambiguous and invalid: do not retry; list them in your summary.",
    "",
    "FIELD AND FORMAT RULES",
    "- Dates are YYYY-MM-DD. iSell shows DD/MM/YYYY, so convert. checked_at is an ISO 8601 date-time with the local offset (+00:00 GMT, +01:00 BST).",
    "- Money is a number with at most 2 decimals. Never a string and never with a pound sign. A missing value is null, never an empty string or a guess.",
    "- payments.amount_paid is the total paid so far, as the Overview tab shows it. payments.currency is GBP.",
    "- payments.deposit_method (short text such as Visa Debit or Cash) and payments.deposit_date (YYYY-MM-DD) are the method and date of the payment, only if the Overview tab shows them. If it does not, send null for each. Never guess, and do not open another tab to find them.",
    "- payments.balance_status is paid when balance_due is 0.00, overdue when the due date is before today (Europe/London) and balance_due is above 0, otherwise due.",
    "- Add pricing {currency, gross_total_price} only when the Overview tab itself shows a total price. Otherwise leave pricing out.",
    "- flags[] is short free text. It must NEVER include names, dates of birth, email addresses or phone numbers.",
    "",
    "RULES",
    "- Read only. Never write, pay, edit or cancel anything in iSell.",
    "- Finish with a short summary listing only HAY references and what happened to each (stored or skipped, and why). No customer names, no passwords, no login codes.",
  ].join("\n");
}
