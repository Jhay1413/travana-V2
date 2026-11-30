import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The Import Deal bookmarklet (public/capture-bookmarklet.js) run against static fixture pages in a real
 * browser (it needs innerText / offsetParent / shadow DOM, which jsdom lacks). No app server, no database:
 * the clipboard and alert are stubbed and the captured payload is read back. Standalone config:
 * playwright.bookmarklet.config.ts (npm run test:e2e:bookmarklet); also picked up by the main config.
 */
const SOURCE = readFileSync(path.resolve(process.cwd(), "public/capture-bookmarklet.js"), "utf8");

interface Payload {
  text: string;
  deepText?: string;
  apiJson?: unknown;
  flightsText?: string;
  picked?: { field: string; value: string; textIndex: number; lineIndex: number }[];
  packageType?: string;
}

interface Captured {
  payload: Payload;
  json: string;
  alertMsg: string;
}

interface StubWindow {
  __copied: string | null;
  __alert: string;
}

/** n distinct lines of ordinary visible prose, about `perLine` characters each. */
function prose(n: number, label: string, perLine = 60): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(`<p>${label} paragraph ${i} ${"lorem ipsum dolor ".repeat(Math.ceil(perLine / 18)).slice(0, perLine)}</p>`);
  return out.join("\n");
}

const ITINERARY = Array.from(
  { length: 30 },
  (_, i) => `<li>Day ${i + 1}: Port of Call number ${i + 1} - arrives 0${(i % 9) + 1}:30 departs 1${i % 9}:45 with a long descriptive line about the day</li>`,
).join("\n");

function html(body: string): string {
  return `<!doctype html><html><head><title>Fixture deal</title></head><body>${body}</body></html>`;
}

/** Stubs the clipboard + alert, then injects the bookmarklet (which shows its chooser). */
async function install(pg: Page, content: string): Promise<void> {
  await pg.setContent(content);
  await pg.evaluate(() => {
    const w = window as unknown as StubWindow;
    w.__copied = null;
    w.__alert = "";
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: (t: string) => ((w.__copied = t), Promise.resolve()) },
      configurable: true,
    });
    window.alert = (m?: unknown) => {
      w.__alert = String(m);
    };
  });
  await pg.addScriptTag({ content: SOURCE });
}

async function readCopied(pg: Page): Promise<Captured> {
  await expect.poll(() => pg.evaluate(() => (window as unknown as StubWindow).__copied), { timeout: 15_000 }).not.toBeNull();
  const json = (await pg.evaluate(() => (window as unknown as StubWindow).__copied)) as string;
  const alertMsg = await pg.evaluate(() => (window as unknown as StubWindow).__alert);
  return { payload: JSON.parse(json) as Payload, json, alertMsg };
}

async function instantCapture(pg: Page, content: string): Promise<Captured> {
  await install(pg, content);
  await pg.getByRole("button", { name: "Instant capture" }).click();
  return await readCopied(pg);
}

test.describe("capture bookmarklet v19 payload", () => {
  test("a thin page still sends deepText, and the alert points at Import Deal", async ({ page: pg }) => {
    const { payload, alertMsg } = await instantCapture(pg, html(`<h1>Thin deal</h1>${prose(8, "thin")}<div style="display:none">hidden thin line</div>`));
    expect(payload.text.length).toBeGreaterThan(200);
    expect(payload.text.length).toBeLessThan(20_000);
    expect(payload.deepText).toContain("hidden thin line");
    expect(alertMsg).toContain("v19");
    expect(alertMsg).toContain("Import Deal");
    expect(alertMsg).not.toContain("Capture from supplier page");
  });

  test("a full page with no hidden travel content omits deepText", async ({ page: pg }) => {
    const { payload } = await instantCapture(pg, html(`<h1>Big deal</h1>${prose(600, "big")}<div style="display:none">cookie banner text that is hidden</div>`));
    expect(payload.text.length).toBeGreaterThan(20_000);
    expect(payload.deepText).toBeUndefined();
  });

  test("a full page with a collapsed itinerary still sends deepText", async ({ page: pg }) => {
    // Plain display:none with no drawer/accordion class and no [hidden]: the bookmarklet's unfurl step does not open it.
    const { payload } = await instantCapture(pg, html(`<h1>Cruise</h1>${prose(600, "cruise")}<div role="tabpanel" style="display:none"><ul>${ITINERARY}</ul></div>`));
    expect(payload.text).not.toContain("Port of Call number 3");
    expect(payload.deepText).toContain("Port of Call number 3");
    expect(payload.deepText?.length ?? 0).toBeLessThanOrEqual(120_000);
  });

  test("an itinerary inside a drawer-classed panel is unfurled into text, so deepText is not needed", async ({ page: pg }) => {
    const { payload } = await instantCapture(pg, html(`<h1>Cruise</h1>${prose(600, "cruise")}<div class="RcgDrawer_content" style="display:none"><ul>${ITINERARY}</ul></div>`));
    expect(payload.text).toContain("Port of Call number 3");
    expect(payload.deepText).toBeUndefined();
  });

  test("text is capped at 120,000 characters in document order", async ({ page: pg }) => {
    const { payload } = await instantCapture(pg, html(`<h1>Huge</h1>${prose(3000, "huge", 80)}`));
    expect(payload.text.length).toBe(120_000);
    expect(payload.text.startsWith("Huge")).toBe(true);
    expect(payload.text).toContain("huge paragraph 5 ");
  });

  test("a small deal JSON blob is sent as-is", async ({ page: pg }) => {
    const blob = { booking: { totalPrice: 1299, hotel: "Sea View", itinerary: [{ day: 1, port: "Lisbon" }] } };
    const { payload } = await instantCapture(pg, html(`<h1>Deal</h1>${prose(10, "j")}<script type="application/json" id="d">${JSON.stringify(blob)}</script>`));
    expect(payload.apiJson).toEqual(blob);
  });

  test("a non-deal JSON blob is not sent", async ({ page: pg }) => {
    const { payload } = await instantCapture(
      pg,
      html(`<h1>Deal</h1>${prose(10, "j")}<script type="application/json">{"theme":"dark","analytics":{"id":"abc","sampling":0.5}}</script>`),
    );
    expect(payload.apiJson ?? null).toBeNull();
  });

  test("a ~1.5MB deal JSON blob is pruned (25 items per array, long strings dropped) and the payload stays small", async ({ page: pg }) => {
    const rooms = Array.from({ length: 500 }, (_, i) => ({ id: i, name: `Room ${i}`, price: i, note: "x".repeat(600), huge: "y".repeat(2500) }));
    const raw = JSON.stringify({ hotel: "Big Hotel", price: 999, rooms });
    expect(raw.length).toBeGreaterThan(1_000_000);
    expect(raw.length).toBeLessThan(2_000_000);
    const { payload, json } = await instantCapture(pg, html(`<h1>Deal</h1>${prose(20, "j")}<script type="application/json">${raw}</script>`));
    const api = payload.apiJson as { hotel: string; rooms: { id: number; huge?: string }[] };
    expect(api.hotel).toBe("Big Hotel");
    expect(api.rooms).toHaveLength(25);
    expect(api.rooms[0].huge).toBeUndefined();
    expect(json.length).toBeLessThan(300_000);
  });

  test("a ~3MB script blob is omitted and the payload stays under 200KB", async ({ page: pg }) => {
    const raw = JSON.stringify({ hotel: "Enormous", price: 1, rows: Array.from({ length: 3000 }, (_, i) => ({ id: i, price: i, text: "z".repeat(1000) })) });
    expect(raw.length).toBeGreaterThan(3_000_000);
    const { payload, json } = await instantCapture(pg, html(`<h1>Deal</h1>${prose(20, "j")}<script type="application/json">${raw}</script>`));
    expect(payload.apiJson ?? null).toBeNull();
    expect(json.length).toBeLessThan(200_000);
  });

  test("a blob still over 300KB after pruning is omitted", async ({ page: pg }) => {
    // 1,000 distinct 1,900-char strings: none is dropped (under 2,000) and there are no arrays to trim.
    const blob: Record<string, string> = { hotel: "Wide Hotel" };
    for (let i = 0; i < 1000; i++) blob[`field${i}`] = "q".repeat(1900);
    const raw = JSON.stringify(blob);
    expect(raw.length).toBeLessThan(2_000_000);
    const { payload } = await instantCapture(pg, html(`<h1>Deal</h1>${prose(20, "j")}<script type="application/json">${raw}</script>`));
    expect(payload.apiJson ?? null).toBeNull();
  });

  test("a jsonData blob is trusted even without deal words, and a large image gallery array survives pruning", async ({ page: pg }) => {
    const blob = { packageData: { accomStartDate: "2027-05-01", imageUrls: Array.from({ length: 60 }, (_, i) => `https://img.example.com/p${i}.jpg`) } };
    const pad = { filler: Array.from({ length: 4000 }, (_, i) => ({ k: i, v: "w".repeat(80) })) };
    const raw = JSON.stringify({ ...blob, ...pad });
    expect(raw.length).toBeGreaterThan(300_000);
    const { payload } = await instantCapture(pg, html(`<h1>Deal</h1>${prose(20, "j")}<script>var jsonData = ${raw};</script>`));
    const api = payload.apiJson as { packageData: { accomStartDate: string; imageUrls: string[] }; filler: unknown[] };
    expect(api.packageData.accomStartDate).toBe("2027-05-01");
    expect(api.packageData.imageUrls).toHaveLength(60);
    expect(api.filler).toHaveLength(25);
  });
});

test.describe("capture bookmarklet v19 hidden itinerary rule", () => {
  const SEVEN_PORTS = Array.from({ length: 7 }, (_, i) => `<li>Day ${i + 1}: Port of Call ${i + 1}, arrives 0${i + 1}:30 departs 17:45</li>`).join("\n");

  test("a short (7-port, under 1,000 chars) hidden itinerary on a full page is still sent", async ({ page: pg }) => {
    const { payload } = await instantCapture(pg, html(`<h1>Cruise</h1>${prose(600, "cruise")}<div role="tabpanel" style="display:none"><ul>${SEVEN_PORTS}</ul></div>`));
    expect(payload.text).not.toContain("Day 3: Port of Call 3");
    expect(payload.deepText).toContain("Day 3: Port of Call 3");
  });

  test("hidden cookie / menu noise does not trigger deepText", async ({ page: pg }) => {
    const noise = ["Support centre", "Report a problem", "Accept all cookies", "Manage cookie preferences", "Privacy policy and terms of use", "Contact customer support team", "Sign in to your account"].join("</p><p>");
    const { payload } = await instantCapture(pg, html(`<h1>Big</h1>${prose(600, "big")}<div style="display:none"><p>${noise}</p></div>`));
    expect(payload.deepText).toBeUndefined();
  });

  test("a huge hidden DOM is handled in bounded time and still decides deterministically", async ({ page: pg }) => {
    const hidden = Array.from({ length: 40_000 }, (_, i) => `<span>hidden filler node number ${i} with some words</span>`).join("");
    const started = Date.now();
    const { payload } = await instantCapture(pg, html(`<h1>Big</h1>${prose(600, "big")}<div style="display:none">${hidden}</div>`));
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(payload.text.length).toBeGreaterThan(20_000);
    // No travel words in the filler, so it is omitted.
    expect(payload.deepText).toBeUndefined();
  });

  test("a huge hidden DOM that does hold an itinerary sends capped deepText", async ({ page: pg }) => {
    const hidden = Array.from({ length: 40_000 }, (_, i) => `<span>hidden filler node ${i} with some words</span>`).join("");
    const { payload } = await instantCapture(pg, html(`<h1>Big</h1>${prose(600, "big")}<div style="display:none"><ul>${SEVEN_PORTS}</ul>${hidden}</div>`));
    expect(payload.deepText).toContain("Day 2: Port of Call 2");
    expect(payload.deepText?.length ?? 0).toBeLessThanOrEqual(120_000);
  });
});

test.describe("capture bookmarklet v19 field picker", () => {
  test("a price picked in a sidebar locates in the exact text that is sent, even with deepText omitted", async ({ page: pg }) => {
    await install(
      pg,
      html(
        `<div style="display:flex"><aside id="side" style="width:300px"><div>Price summary</div><div id="price">£1,299</div><div>per person</div></aside><main>${prose(600, "main")}</main></div>`,
      ),
    );
    await pg.getByRole("button", { name: "Field picker mode" }).click();
    await pg.getByRole("button", { name: "Package Holiday" }).click();
    await pg.getByText("Sales Price", { exact: true }).click();
    await pg.locator("#price").click();
    await pg.getByRole("button", { name: "Done — copy" }).click();

    const { payload } = await readCopied(pg);
    expect(payload.deepText).toBeUndefined();
    expect(payload.packageType).toBe("package-holiday");
    const pick = payload.picked?.find((p) => p.field === "sales_price");
    expect(pick?.value).toBe("£1,299");
    expect(pick && payload.text.slice(pick.textIndex, pick.textIndex + pick.value.length)).toBe("£1,299");
    expect(pick && payload.text.split("\n")[pick.lineIndex]).toContain("£1,299");
  });
});
