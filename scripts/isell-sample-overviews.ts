/**
 * One-off, read only: for a list of HAY references, finds which ones this iSell login can open and saves a CLEANED copy of the
 * booking (Overview) page for the first few, so new booking layouts (hot tub breaks, cruises…) can be studied. Uses Travana's
 * own reader client, so only its allow-listed pages can ever be requested (login, search, overview, receipts).
 *
 *   npx tsx --env-file=.env scripts/isell-sample-overviews.ts [--save 2] HAY-1 HAY-2 …
 *
 * Prints per HAY only: opened / no access / not found, and the iSell element labels (e.g. "Hotel", "Cruise"). Never prints page
 * text, names or money. Saved pages go to isell-capture/samples/ (git-ignored) with names, DOBs, emails, phones and card data
 * removed — still check them, and delete the folder afterwards.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as cheerio from "cheerio";
import { IsellClient } from "../server/v2/modules/isell-reader/isell-reader.client";
import { IsellReaderError } from "../server/v2/modules/isell-reader/isell-reader.errors";
import { parseSearch } from "../server/v2/modules/isell-reader/isell-reader.parser";

const args = process.argv.slice(2);
const saveIdx = args.indexOf("--save");
const maxSave = saveIdx >= 0 ? Number(args[saveIdx + 1] ?? "2") : 2;
const refs = args.filter((a, i) => /^HAY-?\d{7,8}$/i.test(a) && i !== saveIdx + 1).map((a) => a.toUpperCase());
const username = process.env.ISELL_USERNAME ?? "";
const password = process.env.ISELL_PASSWORD ?? "";
const outDir = path.join(process.cwd(), "isell-capture", "samples");

function redact(html: string): string {
  let s = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
  for (const secret of [password, username]) if (secret.length >= 3) s = s.split(secret).join("[LOGIN]");
  s = s.replace(/(<input\b[^>]*\bvalue=")([^"]*)(")/gi, "$1[VALUE]$3");
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]");
  s = s.replace(/(?:\+44\s?|\b0)(?:\d[\s-]?){9,10}\b/g, "[PHONE]");
  s = s.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{4}(\s*(?:<[^>]*>\s*)*\(\d{1,3}\))/g, "[DOB]$1");
  s = s.replace(/\b(Mr|Mrs|Miss|Ms|Mstr|Master|Dr)\.?\s+[A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,3}/g, "$1 [NAME]");
  s = s.replace(/\b\d{6}\*{4,}\d{4}\b/g, "[CARD]");
  return s;
}

/** The iSell element type labels of a booking page ("Hotel", "Cruise", "Package"…), without any other text. */
function elementLabels(html: string): string[] {
  const $ = cheerio.load(html);
  const labels: string[] = [];
  $("a").filter((_, a) => $(a).text().trim() === "Show/Hide Detail").each((_, a) => {
    const row = $(a).closest("tr");
    const first = row.children("td").first().text().replace(/\s+/g, " ").trim();
    const label = first.replace(/\b[AT]\b/g, "").trim();
    if (label) labels.push(label.slice(0, 40));
  });
  return labels;
}

async function main(): Promise<void> {
  if (refs.length === 0) throw new Error("Pass HAY references");
  if (!username || !password) throw new Error("Set ISELL_USERNAME and ISELL_PASSWORD in .env");
  const client = new IsellClient();
  await client.login(username, password);
  mkdirSync(outDir, { recursive: true });
  let saved = 0;
  for (const ref of refs) {
    try {
      const found = await client.search(ref);
      let id = found.portfolioId;
      if (!id) {
        const parsed = parseSearch(found.html, ref);
        if (parsed.kind !== "one") {
          console.log(`${ref}: ${parsed.kind === "none" ? "not found" : "more than one match"}`);
          continue;
        }
        id = parsed.bookingId;
      }
      const html = await client.getOverviewHtml(id);
      const labels = elementLabels(html);
      let note = "";
      if (saved < maxSave) {
        writeFileSync(path.join(outDir, `${ref}-overview.html`), redact(html));
        saved += 1;
        note = "  (saved)";
      }
      console.log(`${ref}: opened · elements: ${labels.join(", ") || "(none found)"}${note}`);
    } catch (err) {
      console.log(`${ref}: ${err instanceof IsellReaderError ? err.code : "error"}`);
    }
    await new Promise((r) => setTimeout(r, 2000 + Math.floor(Math.random() * 2000)));
  }
  if (saved > 0) console.log(`\nSaved ${saved} cleaned page(s) in ${outDir}`);
}

main().catch((err: Error) => {
  console.error(err.message.replace(password, "[PASSWORD]").replace(username, "[USER]"));
  process.exit(1);
});
