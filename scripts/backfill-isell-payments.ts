/**
 * One-off, safe to re-run: records Travana payments from each booking's NEWEST iSell check.
 *
 * iSell is the source of truth for what a customer has paid. For every live booking that has an iSell check, if Travana has
 * less recorded as paid (payments plus wallet credit, the Balances rule) than iSell's deposit-paid figure, ONE payment for
 * the difference is added, marked "From iSell". A booking that already matches, or where Travana has MORE recorded than
 * iSell, is left alone, so running it twice creates nothing the second time. It prints counts only (no names).
 *
 *   npx tsx --env-file-if-exists=.env scripts/backfill-isell-payments.ts
 */
import { isellCheckService } from "../server/v2/modules/isell-check/isell-check.service";
import { pool } from "../server/v2/config/database";

async function main(): Promise<void> {
  console.log("Recording payments from each booking's latest iSell check...");
  const r = await isellCheckService.backfillPayments();
  console.log(`Bookings with a check: ${r.checked}`);
  console.log(`Payments created:      ${r.created} (total ${(r.createdPence / 100).toFixed(2)} GBP)`);
  console.log(`iSell shows LESS than Travana has recorded (left alone, flagged on the booking): ${r.lessThanRecorded}`);
  console.log(`Skipped (not live, or an error):  ${r.skipped}`);
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
