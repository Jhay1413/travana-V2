import { mcpUrl, restBaseUrl, setupSteps } from "@/features/isell-check";
import { PAGE_CARD } from "../page-classes";
import { CopyField } from "./copy-field";

/** What Grok Bot needs to connect: the addresses (read only) and the setup steps. */
export function IsellConnectorCard() {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <section className={`${PAGE_CARD} flex flex-[1_1_420px] flex-col gap-4 p-[22px]`} data-testid="isell-connector">
      <div>
        <h3 className="m-0 text-[15px] font-semibold">Connect Grok Bot</h3>
        <p className="m-0 mt-1 text-[13px] text-[#4B5563]">Grok reads iSell (read only) and sends the figures here. Nothing is ever written back to iSell.</p>
      </div>
      <CopyField label="MCP connector address" value={mcpUrl(origin)} testId="isell-mcp-url" />
      <CopyField label="Plain REST address" value={restBaseUrl(origin)} testId="isell-rest-url" />
      <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-[13px] text-[#1F2937]" data-testid="isell-setup-steps">
        {setupSteps(origin).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  );
}
