/**
 * One-off live check of Travana's iSell reader (read only, no database, nothing saved).
 * Logs into iSell with ISELL_USERNAME / ISELL_PASSWORD from .env, searches one HAY reference, opens its Receipts page and
 * prints what the reader understood: money, dates and receipts only (no names, no card details).
 *
 *   npx tsx --env-file=.env scripts/isell-reader-smoke.ts HAY-1000001 [--debug]
 *
 * Only the reader's allow-listed requests are possible: login, search, receipts. Nothing in iSell is changed.
 */
import { IsellClient } from "../server/v2/modules/isell-reader/isell-reader.client";
import { IsellReaderError } from "../server/v2/modules/isell-reader/isell-reader.errors";
import { parseReceipts, parseSearch } from "../server/v2/modules/isell-reader/isell-reader.parser";

const debug = process.argv.includes("--debug");
const ref = (process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "").trim().toUpperCase();
const username = process.env.ISELL_USERNAME ?? "";
const password = process.env.ISELL_PASSWORD ?? "";

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const step = (msg: string) => console.log(`- ${msg}`);

async function main(): Promise<void> {
  if (!/^HAY-?\d{7,8}$/.test(ref)) throw new Error("Pass a HAY reference, e.g. HAY-1000001");
  if (!username || !password) throw new Error("Set ISELL_USERNAME and ISELL_PASSWORD in .env");

  // --debug prints every request and redirect hop: method, status, path and query KEY names only (never values, cookies or bodies).
  const client = new IsellClient({
    onHop: debug ? (h) => console.log(`  hop ${h.method} ${h.status ?? "-"} ${h.scheme} ${h.sameHost ? "same-host" : "OTHER-HOST"} ${h.path}${h.queryKeys.length ? ` ?keys=${h.queryKeys.join(",")}` : ""}`) : undefined,
  });
  const t0 = Date.now();

  const { tradingName } = await client.login(username, password);
  step(`Logged in (${Date.now() - t0} ms). Trading name seen: ${tradingName ?? "(none found)"}`);

  const t1 = Date.now();
  const found = await client.search(ref);
  let bookingId = found.portfolioId;
  if (!bookingId) {
    const parsed = parseSearch(found.html, ref);
    if (parsed.kind === "none") throw new Error("Search found no booking for that reference");
    if (parsed.kind === "many") throw new Error(`Search found ${parsed.bookingIds.length} bookings: ambiguous`);
    bookingId = parsed.bookingId;
  }
  step(`Search found iSell booking id ${bookingId} (${Date.now() - t1} ms)`);

  const t2 = Date.now();
  const page = parseReceipts(await client.getReceiptsHtml(bookingId));
  step(`Receipts page read (${Date.now() - t2} ms)`);

  const paid = page.receipts.reduce((sum, r) => sum + r.totalPence, 0);
  console.log(`
Reference       ${page.reference}${page.reference === ref ? "" : "   <-- DOES NOT MATCH the reference searched"}
Booked on       ${page.bookedOn}
Departure       ${page.departureDate}
Status          ${page.bookingStatus}
Due date        ${page.dueDate ?? "(none)"}
Balance due     ${pounds(page.balanceDuePence)}
Trading name    ${page.tradingName}   Branch: ${page.branch}
Paid (receipts) ${pounds(paid)}   Total (paid + balance): ${pounds(paid + page.balanceDuePence)}

Receipts (${page.receipts.length}):`);
  for (const r of page.receipts) console.log(`  #${r.id}  ${r.date}  ${r.method.padEnd(28)} ${pounds(r.totalPence)}`);
  console.log(`Refunds (${page.refunds.length})`);
  console.log(`\nAll done in ${Date.now() - t0} ms.`);
}

main().catch((err: unknown) => {
  if (err instanceof IsellReaderError) console.error(`Reader error: ${err.code}${err.detail ? ` (${err.detail})` : ""}`);
  else console.error((err as Error).message);
  process.exit(1);
});
