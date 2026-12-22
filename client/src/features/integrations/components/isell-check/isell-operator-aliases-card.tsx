import { Loader2 } from "lucide-react";
import { ALIASES_EMPTY, ALIASES_INTRO, ALIASES_TITLE, aliasLine, sortedAliases, useIsellOperatorAliases, useRemoveIsellOperatorAlias } from "@/features/isell-import";
import { requestErrorMessage } from "@/lib/request-error";
import { BTN_DANGER_OUTLINE, H2, MUTED, PAGE_CARD } from "../page-classes";

/** "Remembered iSell operators": which of the agency's operators each iSell supplier name means, with a remove button (owner). */
export function IsellOperatorAliasesCard() {
  const list = useIsellOperatorAliases(true);
  const remove = useRemoveIsellOperatorAlias();
  const rows = sortedAliases(list.data ?? []);

  return (
    <section className={`${PAGE_CARD} flex w-full flex-col gap-3 p-[22px]`} aria-labelledby="isell-aliases-title" data-testid="isell-operator-aliases">
      <div>
        <h3 id="isell-aliases-title" className={`${H2} text-[16px]`}>
          {ALIASES_TITLE}
        </h3>
        <p className={`m-0 mt-1 text-[13px] ${MUTED}`}>{ALIASES_INTRO}</p>
      </div>
      {list.isLoading ? (
        <p className={`m-0 text-[13px] ${MUTED}`}>Loading…</p>
      ) : list.isError ? (
        <p className="m-0 text-[13px] text-[#B91C1C]">{requestErrorMessage(list.error, "Could not load the remembered operators.")}</p>
      ) : rows.length === 0 ? (
        <p className={`m-0 text-[13px] ${MUTED}`} data-testid="isell-aliases-empty">
          {ALIASES_EMPTY}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-[#E3E8EF] p-0">
          {rows.map((alias) => (
            <li key={alias.id} className="flex items-center justify-between gap-3 py-2 text-[13px] text-[#1F2937]" data-testid={`isell-alias-${alias.id}`}>
              <span className="min-w-0 break-words">{aliasLine(alias)}</span>
              <button type="button" className={BTN_DANGER_OUTLINE} disabled={remove.isPending} onClick={() => remove.mutate(alias.id)}>
                {remove.isPending && remove.variables === alias.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : "Remove"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {remove.isError ? <p className="m-0 text-[13px] text-[#B91C1C]">{requestErrorMessage(remove.error, "Could not remove it. Try again.")}</p> : null}
    </section>
  );
}
