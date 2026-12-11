import { existsSync, readFileSync } from "node:fs";
import { BROWSER_LOG, CANARY_FILE, OUTBOUND_LOG } from "../helpers/env";
import { FAKE_PROVIDERS_URL } from "../helpers/fake-providers";
import { expect, test } from "../helpers/fixtures";
import { pointWorkerAtFakes } from "../helpers/messages";
import { readOutboundAttempts } from "../helpers/outbound-report";
import { queryRows } from "../helpers/seed";

/**
 * Safety checks for the Messages page work: nothing it does can reach a real provider. Reads the outbound log and the canary the
 * server wrote, and proves the worker that runs the sweeps is pointed only at the loopback fakes. Runs in the serial lane, which starts
 * after every parallel spec has finished.
 */
test.describe("Messages page: nothing real can be sent", () => {
  test("the outbound log (server) and the browser log are empty, and the canary connection was refused", { tag: "@smoke" }, async () => {
    expect(readOutboundAttempts(OUTBOUND_LOG)).toEqual([]);
    expect(readOutboundAttempts(BROWSER_LOG)).toEqual([]);
    await expect.poll(() => existsSync(CANARY_FILE), { timeout: 15_000 }).toBe(true);
    expect(JSON.parse(readFileSync(CANARY_FILE, "utf8"))).toMatchObject({ refused: true, code: "E2E_OUTBOUND_BLOCKED" });
  });

  test("the process that runs the sweeps and the release is pointed only at this machine", async () => {
    pointWorkerAtFakes();
    expect(process.env.CONNEXA_BASE_URL).toBe(`${FAKE_PROVIDERS_URL}/connexa`);
    expect(process.env.PUBLIC_BASE_URL).toMatch(/^http:\/\/localhost:\d+$/);
    expect(process.env.EMAIL_PROVIDER).toBe("console");
    expect(process.env.RESEND_API_KEY).toBeUndefined();
  });

  test("every WhatsApp workspace written for a Messages spec points at the loopback fake", async () => {
    const rows = await queryRows<{ base_url: string | null }>(`select base_url from sendseven_integrations`);
    for (const row of rows) expect(row.base_url ?? "", "a SendSeven address that is not the loopback fake").toMatch(new RegExp(`^${FAKE_PROVIDERS_URL}/sendseven$`));
  });
});
