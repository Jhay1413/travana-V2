/**
 * One-off iSell page capture (local discovery only, NOT part of the app).
 *
 * Opens a VISIBLE Chrome, logs into iSell with ISELL_URL / ISELL_USERNAME / ISELL_PASSWORD from .env (never printed or
 * saved), then records what you click while you search a HAY number and open its Overview and Receipts tabs. Each time
 * you press Enter in this terminal it saves the current page (all frames) with personal data removed, so the page reader
 * can be built from the saved copies.
 *
 *   npx tsx --env-file=.env scripts/isell-capture.ts              (you click; press Enter to save each page)
 *   npx tsx --env-file=.env scripts/isell-capture.ts HAY-1000001  (automatic: login → search → booking → Receipts)
 *
 * Optional env:
 *   ISELL_REDACT="Smith,Jane"   names (or any words) to blank out, e.g. the lead passenger of the booking you open
 *   ISELL_SCREENSHOTS=true      also save screenshots (NOT redacted: check them before sharing)
 *
 * Output: isell-capture/<time>/ (git-ignored): NN-label.html, NN-label.frames.json, trace.json.
 * Read only: do not change, pay or cancel anything in iSell while it runs.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import puppeteer, { type Browser, type Frame, type Page } from "puppeteer";

const url = process.env.ISELL_URL?.trim();
const username = process.env.ISELL_USERNAME ?? "";
const password = process.env.ISELL_PASSWORD ?? "";
const extraWords = (process.env.ISELL_REDACT ?? "")
  .split(",")
  .map((w) => w.trim())
  .filter((w) => w.length >= 2);
const screenshots = process.env.ISELL_SCREENSHOTS === "true";

if (!url || !username || !password) {
  console.error("Set ISELL_URL, ISELL_USERNAME and ISELL_PASSWORD in .env, then run: npx tsx --env-file=.env scripts/isell-capture.ts");
  process.exit(1);
}

const outDir = path.join(process.cwd(), "isell-capture", new Date().toISOString().replace(/[:.]/g, "-"));
mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------- redaction

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Removes personal data and secrets from saved HTML / text. Errs on the side of removing too much. */
function redact(input: string): string {
  let s = input;
  // The login itself, in case a page echoes it back.
  for (const secret of [password, username]) if (secret.length >= 3) s = s.split(secret).join("[LOGIN]");
  // ASP.NET / framework state blobs can hold encoded customer data.
  s = s.replace(/(name="(?:__VIEWSTATE|__EVENTVALIDATION|__VIEWSTATEGENERATOR|__PREVIOUSPAGE)"[^>]*value=")[^"]*"/gi, '$1[STATE]"');
  s = s.replace(/(id="(?:__VIEWSTATE|__EVENTVALIDATION)"[^>]*value=")[^"]*"/gi, '$1[STATE]"');
  // Whatever is typed into form fields.
  s = s.replace(/(<input\b[^>]*\bvalue=")([^"]*)(")/gi, (m, a: string, v: string, c: string) => (/^HAY-?\d{7,8}$/i.test(v.trim()) || v === "" ? m : `${a}[VALUE]${c}`));
  // Emails and phone numbers.
  s = s.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]");
  s = s.replace(/(?:\+44\s?|\b0)(?:\d[\s-]?){9,10}\b/g, "[PHONE]");
  // Dates of birth: a date shortly after a birth / DOB label.
  s = s.replace(/((?:birth|d\.?o\.?b\.?)[^0-9]{0,120}?)(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})/gi, "$1[DOB]");
  // A date followed by an age, as in the passenger table: "06/06/1983 (43)".
  s = s.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{4}(\s*(?:<[^>]*>\s*)*\(\d{1,3}\))/g, "[DOB]$1");
  // Names you listed, and title + name pairs (Mr John Smith).
  for (const w of extraWords) s = s.replace(new RegExp(escapeRe(w), "gi"), "[NAME]");
  s = s.replace(/\b(Mr|Mrs|Miss|Ms|Mstr|Master|Dr)\.?\s+[A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,3}/g, "$1 [NAME]");
  return s;
}

// ---------------------------------------------------------------- click / navigation trace

interface TraceEvent {
  at: string;
  kind: "navigate" | "click" | "input" | "snapshot";
  frameUrl?: string;
  detail: Record<string, unknown>;
}
const trace: TraceEvent[] = [];
const record = (e: Omit<TraceEvent, "at">) => trace.push({ at: new Date().toISOString(), ...e });
const saveTrace = () => writeFileSync(path.join(outDir, "trace.json"), redact(JSON.stringify(trace, null, 2)));

/** Runs inside every page and frame: reports clicks and field changes as selectors (no typed values except HAY refs). */
const RECORDER = `(() => {
  if (window.__travanaRecorder) return; window.__travanaRecorder = true;
  const cssPath = (el) => {
    const parts = [];
    while (el && el.nodeType === 1 && parts.length < 6) {
      let p = el.tagName.toLowerCase();
      if (el.id) { parts.unshift(p + '#' + el.id); break; }
      if (el.getAttribute('name')) p += '[name="' + el.getAttribute('name') + '"]';
      else if (el.classList.length) p += '.' + [...el.classList].slice(0, 2).join('.');
      parts.unshift(p); el = el.parentElement;
    }
    return parts.join(' > ');
  };
  const describe = (el) => ({
    selector: cssPath(el), tag: el.tagName.toLowerCase(), id: el.id || null, name: el.getAttribute('name'),
    type: el.getAttribute('type'), href: el.getAttribute('href'), onclick: (el.getAttribute('onclick') || '').slice(0, 200) || null,
    text: (el.innerText || el.value || '').trim().replace(/\\s+/g, ' ').slice(0, 60),
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('a,button,input,select,td,th,li,span,div') || e.target;
    window.__travanaRecord && window.__travanaRecord(JSON.stringify({ kind: 'click', frameUrl: location.href, detail: describe(el) }));
  }, true);
  document.addEventListener('change', (e) => {
    const el = e.target; const d = describe(el); const v = String(el.value || '');
    d.text = el.type === 'password' ? '[PASSWORD]' : (/^HAY-?\\d{7,8}$/i.test(v.trim()) ? v.trim() : (v ? '[TYPED]' : ''));
    window.__travanaRecord && window.__travanaRecord(JSON.stringify({ kind: 'input', frameUrl: location.href, detail: d }));
  }, true);
})();`;

async function attachRecorder(page: Page): Promise<void> {
  await page.exposeFunction("__travanaRecord", (json: string) => {
    try {
      const e = JSON.parse(json) as Omit<TraceEvent, "at">;
      record(e);
      const d = e.detail as { selector?: string; text?: string };
      console.log(`  ${e.kind}: ${d.selector ?? ""}${d.text ? `  "${redact(String(d.text))}"` : ""}`);
    } catch {
      /* ignore a malformed event */
    }
  });
  await page.evaluateOnNewDocument(RECORDER);
  page.on("framenavigated", (f: Frame) => {
    record({ kind: "navigate", frameUrl: f.url(), detail: { main: f === page.mainFrame() } });
    void f.evaluate(RECORDER).catch(() => undefined);
  });
}

// ---------------------------------------------------------------- login

async function tryLogin(page: Page): Promise<boolean> {
  // iSell (Traveltek) hides the username/password form behind this link.
  const reveal = await page.$("a#enable-isell-auth");
  if (reveal) {
    await reveal.click();
    await page.waitForSelector('input[name="username"]', { visible: true, timeout: 10_000 }).catch(() => undefined);
  }
  for (const frame of page.frames()) {
    const pass = await frame.$('input[type="password"]');
    if (!pass) continue;
    // The username box: the last visible text/email field before the password field.
    const userHandle = await frame.evaluateHandle((pw) => {
      const fields = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="text"],input[type="email"],input:not([type])'));
      const before = fields.filter((f) => f.offsetParent !== null && f.compareDocumentPosition(pw as Node) & Node.DOCUMENT_POSITION_FOLLOWING);
      return before[before.length - 1] ?? null;
    }, pass);
    const user = userHandle.asElement() as import("puppeteer").ElementHandle<Element> | null;
    if (!user) continue;
    await user.click({ count: 3 });
    await user.type(username, { delay: 40 });
    await pass.click({ count: 3 });
    await pass.type(password, { delay: 40 });
    await Promise.all([page.waitForNavigation({ timeout: 30_000 }).catch(() => undefined), pass.press("Enter")]);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- snapshots

let count = 0;
async function snapshot(page: Page, label: string): Promise<void> {
  count += 1;
  const base = `${String(count).padStart(2, "0")}-${label.replace(/[^a-z0-9-]+/gi, "-").toLowerCase() || "page"}`;
  const html = await page.content();
  writeFileSync(path.join(outDir, `${base}.html`), redact(html));
  const frames: { url: string; name: string; html: string }[] = [];
  for (const f of page.frames()) {
    if (f === page.mainFrame()) continue;
    const content = await f.content().catch(() => "");
    frames.push({ url: f.url(), name: f.name(), html: redact(content) });
  }
  writeFileSync(path.join(outDir, `${base}.frames.json`), JSON.stringify(frames, null, 2));
  if (screenshots) await page.screenshot({ path: path.join(outDir, `${base}.png`), fullPage: true });
  record({ kind: "snapshot", frameUrl: page.url(), detail: { file: base, frames: frames.length } });
  saveTrace();
  console.log(`Saved ${base} (${frames.length} frame${frames.length === 1 ? "" : "s"})`);
}

// ---------------------------------------------------------------- automatic route (read only)

/** A HAY reference passed as the first argument switches on the automatic route: search → booking → Receipts. */
const autoRef = (process.argv[2] ?? "").trim().toUpperCase() || null;
if (autoRef && !/^HAY-?\d{7,8}$/.test(autoRef)) {
  console.error(`"${autoRef}" is not a HAY reference (e.g. HAY-1000001).`);
  process.exit(1);
}

/** Clicks and waits for the page to settle (a click may or may not navigate). */
async function clickAndSettle(page: Page, selector: string): Promise<void> {
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30_000 }).catch(() => undefined), page.click(selector)]);
}

async function closePopup(page: Page): Promise<void> {
  const close = await page.$("a#lightwindow_title_bar_close_link");
  if (close && (await close.boundingBox())) {
    await close.click();
    await new Promise((r) => setTimeout(r, 800));
    console.log("Closed the pop-up over the booking.");
  }
}

/** The links of the booking's sub-menu (Overview, Receipts, …), so the next steps can be planned. */
async function submenuLinks(page: Page): Promise<{ text: string; href: string | null }[]> {
  return page.$$eval("div#submenu a", (as) => as.map((a) => ({ text: (a.textContent ?? "").trim(), href: a.getAttribute("href") })));
}

/**
 * The route recorded by hand on 21 Dec: search box in the header → Go → "Edit Booking" on the result row → close the
 * pop-up → the booking (Overview) → "Receipts" in the sub-menu. Only these clicks; nothing is edited, paid or cancelled.
 */
async function runAutoRoute(page: Page, ref: string): Promise<void> {
  await new Promise((r) => setTimeout(r, 1500));
  if (page.url().includes("login.pl") && (await page.$('input[name="password"]'))) {
    await snapshot(page, "login-failed");
    throw new Error("Still on the login page: the login was refused, or iSell asked for something more (code / captcha). Stopped.");
  }
  await snapshot(page, "after-login");

  await page.waitForSelector("input#bookingsearchreference", { timeout: 20_000 });
  await page.click("input#bookingsearchreference", { count: 3 });
  await page.type("input#bookingsearchreference", ref, { delay: 30 });
  await clickAndSettle(page, 'div#header div.right form input[name="submit"]');
  await snapshot(page, "search-results");

  const rows = await page.$$eval('tr[id^="r"] a', (as) => as.filter((a) => /edit booking/i.test(a.textContent ?? "")).length);
  console.log(`Search found ${rows} booking row${rows === 1 ? "" : "s"}.`);
  if (rows === 0) throw new Error("No 'Edit Booking' row for that reference. Stopped.");
  if (rows > 1) console.log("More than one row: opening the first one only.");
  const editHandle = await page.evaluateHandle(() =>
    Array.from(document.querySelectorAll('tr[id^="r"] a')).find((a) => /edit booking/i.test(a.textContent ?? "")) ?? null,
  );
  const edit = editHandle.asElement() as import("puppeteer").ElementHandle<Element> | null;
  if (!edit) throw new Error("Could not click 'Edit Booking'. Stopped.");
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30_000 }).catch(() => undefined), edit.click()]);
  await new Promise((r) => setTimeout(r, 1500));
  await snapshot(page, "booking-with-popup");
  await closePopup(page);
  await snapshot(page, "booking-overview");

  const links = await submenuLinks(page);
  record({ kind: "snapshot", frameUrl: page.url(), detail: { submenu: links } });
  console.log(`Sub-menu: ${links.map((l) => l.text).join(" | ")}`);

  const receipts = links.findIndex((l) => /^receipts$/i.test(l.text));
  if (receipts < 0) throw new Error("No 'Receipts' link in the sub-menu. Stopped.");
  const receiptsHandle = await page.evaluateHandle(() => Array.from(document.querySelectorAll("div#submenu a")).find((a) => /^\s*receipts\s*$/i.test(a.textContent ?? "")) ?? null);
  const receiptsLink = receiptsHandle.asElement() as import("puppeteer").ElementHandle<Element> | null;
  if (!receiptsLink) throw new Error("Could not click 'Receipts'. Stopped.");
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30_000 }).catch(() => undefined), receiptsLink.click()]);
  await new Promise((r) => setTimeout(r, 1000));
  await closePopup(page);
  await snapshot(page, "receipts");
}

// ---------------------------------------------------------------- main

async function main(): Promise<void> {
  let browser: Browser;
  try {
    browser = await puppeteer.launch({ headless: false, channel: "chrome", defaultViewport: null, args: ["--start-maximized"] });
  } catch {
    browser = await puppeteer.launch({ headless: false, defaultViewport: null, args: ["--start-maximized"] });
  }
  const page = (await browser.pages())[0] ?? (await browser.newPage());
  await attachRecorder(page);

  console.log("Opening iSell…");
  await page.goto(url as string, { waitUntil: "networkidle2", timeout: 60_000 });
  await snapshot(page, "login-page");

  const typed = await tryLogin(page);
  console.log(typed ? "Login submitted." : "Could not find the login form: log in by hand in the browser window.");

  if (autoRef) {
    await runAutoRoute(page, autoRef);
    saveTrace();
    await browser.close();
    console.log(`Done. Files are in ${outDir}. Open one .html and check no names are left before sharing it.`);
    return;
  }

  console.log(`
Now, in the browser window:
  1. Go to the booking search and search ONE HAY number.
  2. Open the booking, then its Overview tab, then its Receipts tab.
After EACH page, come back here and press Enter (or type a label such as "receipts" then Enter) to save it.
If iSell asks for a login code or shows a captcha, deal with it by hand; nothing is bypassed.
Type q then Enter to finish. Saving to: ${outDir}
`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  for await (const line of rl) {
    const text = line.trim();
    if (text.toLowerCase() === "q") break;
    try {
      await snapshot(page, text || `step-${count + 1}`);
    } catch (err) {
      console.error(`Could not save: ${(err as Error).message}`);
    }
  }
  rl.close();
  saveTrace();
  await browser.close();
  console.log(`Done. Files are in ${outDir}. Open one .html and check no names are left before sharing it.`);
}

// Ctrl+C still keeps the click record.
process.on("SIGINT", () => {
  saveTrace();
  console.log(`\nStopped. Files so far are in ${outDir}.`);
  process.exit(130);
});

main().catch((err: Error) => {
  saveTrace();
  console.error(redact(err.message));
  process.exit(1);
});
