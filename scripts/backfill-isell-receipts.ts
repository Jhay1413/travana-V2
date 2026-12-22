/**
 * One-off, safe to re-run: replaces old lump "From iSell" top-up payments by one payment per iSell receipt.
 *
 * It does NOT read iSell itself. For every live booking of an agency on Travana's own iSell reader that still carries a lump
 * top-up it queues a check request; the reader worker (ISELL_READER_ENABLED=true) then reads that booking's receipts at its
 * own pace and, in the same transaction that writes the receipts, soft-deletes the lump. A booking already converted has no
 * lump left, so running this twice queues nothing new. It prints counts only (no names, no references).
 *
 *   npx tsx --env-file-if-exists=.env scripts/backfill-isell-receipts.ts
 */
import { isellCheckService } from "../server/v2/modules/isell-check/isell-check.service";
import { pool } from "../server/v2/config/database";

async function main(): Promise<void> {
  console.log("Queueing iSell receipt reads for bookings that still have a lump top-up...");
  const r = await isellCheckService.enqueueReceiptBackfill();
  console.log(`Upcoming bookings with a lump top-up: ${r.withLumps}`);
  console.log(`Receipt reads queued:                 ${r.queued}`);
  console.log(`Skipped, agency not on the reader:    ${r.skippedNotReader}`);
  console.log(`Skipped, booking not live:            ${r.skippedNotLive}`);
  console.log(`Skipped, no valid HAY reference:      ${r.skippedNoRef}`);
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
