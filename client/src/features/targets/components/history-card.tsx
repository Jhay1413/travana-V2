import { CardNote } from "@/components/shared/card-note";
import { requestErrorMessage } from "@/lib/request-error";
import { buildHistory } from "../lib/history";
import type { TargetsHistory } from "../types";
import { CARD } from "./seg-button";

export function HistoryCard({ data, isError, error }: { data: TargetsHistory | undefined; isError: boolean; error: unknown }) {
  const items = data ? buildHistory(data.items) : [];
  return (
    <section aria-labelledby="hist" className={CARD} data-testid="targets-history">
      <h2 id="hist" className="m-0 text-[17px] font-semibold">
        Change history
      </h2>
      {isError && (
        <CardNote tone="error" testId="targets-history-error">
          {requestErrorMessage(error, "Couldn't load the change history.")}
        </CardNote>
      )}
      {!isError && data && items.length === 0 && <CardNote testId="targets-history-empty">No changes yet.</CardNote>}
      {items.map((h) => (
        <div key={h.id} className="mt-2 border-t border-[#E3E8EF] py-2.5" data-testid="targets-history-item">
          <b className="font-semibold">{h.what}</b>
          <div className="text-[12px] text-[#4B5563]">{h.when}</div>
        </div>
      ))}
    </section>
  );
}
