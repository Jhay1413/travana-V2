import { CardNote } from "@/components/shared/card-note";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { buildHistory } from "../../lib/team-history";
import type { TeamHistory } from "../../types";
import { CARD } from "./team-bits";

interface ChangesCardProps {
  data: TeamHistory | undefined;
  isError: boolean;
  error: unknown;
}

/** Recent changes to people, roles and access. Admins only: the page does not render it for anyone else. */
export function ChangesCard({ data, isError, error }: ChangesCardProps) {
  const items = data ? buildHistory(data.items) : [];
  return (
    <section aria-labelledby="log" className={cn(CARD, "min-w-0 flex-[1_1_460px]")} data-testid="changes-card">
      <h2 id="log" className="m-0 text-[18px] font-semibold">
        Recent changes
      </h2>
      <p className="mb-1.5 mt-0.5 text-[#4B5563]">Every change to people, roles and access</p>
      {isError && (
        <CardNote tone="error" testId="changes-error">
          {requestErrorMessage(error, "Couldn't load the recent changes.")}
        </CardNote>
      )}
      {!isError && !data && <CardNote testId="changes-loading">Loading recent changes…</CardNote>}
      {!isError && data && items.length === 0 && <CardNote testId="changes-empty">No changes yet.</CardNote>}
      {items.map((l) => (
        <div key={l.id} className="border-t border-[#F1F4F8] py-3" data-testid="change-item">
          <b className="font-medium" data-testid="change-what">
            {l.what}
          </b>
          <div className="text-[12px] text-[#4B5563]" data-testid="change-when">
            {l.when}
          </div>
        </div>
      ))}
    </section>
  );
}
