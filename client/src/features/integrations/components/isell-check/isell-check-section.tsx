import { OFF_EXPLAINER, loginCardKind, useIsellSettings } from "@/features/isell-check";
import { H2, MUTED, PAGE_CARD } from "../page-classes";
import { IsellLoginCard } from "./isell-login-card";
import { IsellOperatorAliasesCard } from "./isell-operator-aliases-card";

/**
 * "iSell booking check": a section on the Integrations page, owner only (the caller gates it). Travana reads iSell itself
 * with the agency's own login (read only), so the owner sees one "iSell login" card. Only a Super Admin's explicit "off"
 * swaps it for a short explainer. Staff see the result on the booking either way. (The old Grok Bot cards are no longer
 * shown here; their components stay in this folder, unused.)
 */
export function IsellCheckSection() {
  const settings = useIsellSettings(true);
  const kind = loginCardKind(settings.data);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="isell-check-title" data-testid="isell-check-section" data-isell-mode={settings.data?.mode ?? "loading"}>
      <div>
        <h2 id="isell-check-title" className={H2}>
          iSell booking check
        </h2>
        <p className={`m-0 mt-1 text-[13px] ${MUTED}`}>Travana checks each booking against iSell and shows what iSell says (balance, due date, receipts) beside the booking&apos;s own figures.</p>
      </div>
      {settings.isLoading ? (
        <p className={`m-0 text-[13px] ${MUTED}`} data-testid="isell-settings-loading">
          Loading…
        </p>
      ) : kind === "off" ? (
        <section className={`${PAGE_CARD} p-[22px]`} data-testid="isell-off">
          <p className="m-0 text-[13px] text-[#1F2937]">{OFF_EXPLAINER}</p>
        </section>
      ) : (
        <div className="flex flex-wrap items-start gap-[22px]">
          <IsellLoginCard />
          <IsellOperatorAliasesCard />
        </div>
      )}
    </section>
  );
}
