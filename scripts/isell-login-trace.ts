/**
 * One-off: where does iSell send a plain-HTTP login? Prints only addresses' paths, setting NAMES (never values), status
 * codes and cookie names. Never prints the login, cookies or page text. Follows NO redirects and opens no other page.
 *
 *   npx tsx --env-file=.env scripts/isell-login-trace.ts
 */
import * as cheerio from "cheerio";

const BASE = "https://hay.isell.traveltek.net";
const username = process.env.ISELL_USERNAME ?? "";
const password = process.env.ISELL_PASSWORD ?? "";

/** "https same-host /extranet/ ?keys=a,b" — no values, no foreign host names. */
function describe(raw: string | null, current: string): string {
  if (!raw) return "(none)";
  const u = new URL(raw, current);
  const keys = [...new Set(u.searchParams.keys())];
  return `${u.protocol.replace(":", "")} ${u.host === new URL(BASE).host ? "same-host" : "OTHER-HOST"} ${u.pathname}${keys.length ? ` ?keys=${keys.join(",")}` : ""}`;
}

const cookieNames = (res: Response) => res.headers.getSetCookie().map((c) => c.split("=")[0]);

/** What kind of page came back, without printing its content. */
function pageSummary(html: string, current: string): string {
  const $ = cheerio.load(html);
  const parts = [`title="${$("title").first().text().trim().slice(0, 60)}"`];
  parts.push($('input[type="password"]').length ? "has password box" : "no password box");
  const meta = $('meta[http-equiv="refresh" i]').attr("content");
  if (meta) {
    const target = /url\s*=\s*['"]?([^'";]+)/i.exec(meta)?.[1] ?? null;
    parts.push(`meta-refresh → ${describe(target, current)}`);
  }
  const jsRedirect = /location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/i.exec(html)?.[1] ?? null;
  if (jsRedirect) parts.push(`script redirect → ${describe(jsRedirect, current)}`);
  const red = $(".error, .errormessage, .redtext, font[color=red]").first().text().trim();
  if (red) parts.push(`message="${red.slice(0, 80)}"`);
  return parts.join(" | ");
}

async function main(): Promise<void> {
  if (!username || !password) throw new Error("Set ISELL_USERNAME and ISELL_PASSWORD in .env");
  const loginUrl = `${BASE}/extranet/login.pl`;

  const get = await fetch(loginUrl, { redirect: "manual" });
  const getHtml = await get.text();
  console.log(`1. GET  /extranet/login.pl → ${get.status}; cookies set: ${cookieNames(get).join(",") || "none"}`);
  const $ = cheerio.load(getHtml);
  const pass = $('input[type="password"]').first();
  const form = pass.closest("form");
  const fields: Record<string, string> = {};
  form.find("input").each((_, el) => {
    const name = $(el).attr("name");
    const type = ($(el).attr("type") ?? "text").toLowerCase();
    if (!name || type === "button") return;
    if (type === "hidden" || type === "submit") fields[name] = $(el).attr("value") ?? "";
  });
  const userField = form.find('input[type="text"]').first().attr("name") ?? "username";
  fields[userField] = username;
  fields[pass.attr("name") ?? "password"] = password;
  console.log(`   form action → ${describe(form.attr("action") ?? loginUrl, loginUrl)}; fields: ${Object.keys(fields).join(",")}`);
  const empties = Object.entries(fields).filter(([k, v]) => v === "" && k !== userField).map(([k]) => k);
  if (empties.length) console.log(`   empty hidden fields (a browser script may fill them): ${empties.join(",")}`);

  const cookie = get.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const post = await fetch(new URL(form.attr("action") ?? loginUrl, loginUrl), {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams(fields).toString(),
  });
  const postHtml = await post.text();
  console.log(`2. POST login → ${post.status}; cookies set: ${cookieNames(post).join(",") || "none"}`);
  console.log(`   Location → ${describe(post.headers.get("location"), loginUrl)}`);
  if (post.status === 200) console.log(`   page: ${pageSummary(postHtml, loginUrl)}`);
  console.log("\nStopped here on purpose: no redirect was followed and nothing else was opened.");
}

main().catch((err: Error) => {
  console.error(`Failed: ${err.message.replace(password, "[PASSWORD]").replace(username, "[USER]")}`);
  process.exit(1);
});
