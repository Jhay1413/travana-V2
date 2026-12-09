import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { TICKETS_PATH, useDepartures } from "@/features/departures";
import { requestErrorMessage } from "@/lib/request-error";
import { cn } from "@/lib/utils";
import { DEPARTURE_ROW_CAP, buildDepartureTable, OUTSTANDING_PILL } from "../lib/departures-table";
import { CardNote } from "./shared/bits";
import { SECTION_CARD, SectionHead, TH } from "./shared/controls";

const CELL = "border-t border-social-border px-1.5 py-3";
const LINK = "text-[13px] font-semibold text-social-orange-text hover:underline xl:text-[14px]";

function CheckCell({ done, pill }: { done: boolean; pill: string }) {
  return (
    <td className={`${CELL} text-center`}>
      {done ? (
        <span className="inline-grid h-[26px] w-[26px] place-items-center rounded-full bg-status-scheduled-bg font-semibold text-status-scheduled-fg" aria-label="Done">
          ✓
        </span>
      ) : (
        <span className="inline-block whitespace-nowrap rounded-full bg-status-failed-bg px-[9px] py-[3px] text-[12px] font-semibold text-status-failed-fg">{pill}</span>
      )}
    </td>
  );
}

/** The six departures closest to travel (today on) with the three checks and one navigate-only action per row. */
export function DeparturesNextCard({ branchId, className }: { branchId?: string; className?: string }) {
  const q = useDepartures({ limit: DEPARTURE_ROW_CAP, branchId });
  const model = q.data ? buildDepartureTable(q.data) : null;

  return (
    <section aria-labelledby="departures-next-title" className={cn(SECTION_CARD, className)} data-testid="card-departures">
      <SectionHead
        id="departures-next-title"
        title="Next departures"
        sub={model?.subtitle ?? "Closest to departure"}
        right={
          <Link href={TICKETS_PATH} className={LINK} data-testid="link-departures-list">
            Open departures list
          </Link>
        }
      />
      {q.isError && !q.data ? (
        <CardNote tone="error" testId="text-departures-error">
          {requestErrorMessage(q.error, "Couldn't load departures. Please try again in a moment.")}
        </CardNote>
      ) : !model ? (
        <div className="mt-3.5 space-y-2" data-testid="text-departures-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : model.rows.length === 0 ? (
        <CardNote testId="text-departures-empty">No upcoming departures.</CardNote>
      ) : (
        <>
          <div className="mt-3.5 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <caption className="sr-only">The six departures closest to travel</caption>
              <thead>
                <tr className="text-left">
                  <th scope="col" className={TH}>Departs</th>
                  <th scope="col" className={TH}>Client and trip</th>
                  <th scope="col" className={`${TH} text-center`}>Paid</th>
                  <th scope="col" className={`${TH} text-center`}>Tickets</th>
                  <th scope="col" className={`${TH} text-center`}>Passports</th>
                  <th scope="col" className={TH}><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {model.rows.map((r) => (
                  <tr key={r.bookingId} data-testid={`row-departure-${r.bookingId}`}>
                    <td className={`${CELL} whitespace-nowrap`}>
                      <b className="font-semibold">{r.day}</b>
                      <div className="text-[12px] text-social-muted">{r.date}</div>
                    </td>
                    <td className={CELL}>
                      <b className="font-semibold">{r.who}</b>
                      {r.trip && <div className="text-[12px] text-social-muted">{r.trip}</div>}
                    </td>
                    <CheckCell done={r.paid} pill={OUTSTANDING_PILL.paid} />
                    <CheckCell done={r.tickets} pill={OUTSTANDING_PILL.tickets} />
                    <CheckCell done={r.passports} pill={OUTSTANDING_PILL.passports} />
                    <td className={`${CELL} text-right`}>
                      {r.actionLabel && (
                        <Link
                          href={r.href}
                          className="inline-flex h-9 items-center whitespace-nowrap rounded-[9px] border border-social-border bg-card px-3 text-[13px] font-semibold text-foreground"
                          data-testid={`button-departure-action-${r.bookingId}`}
                        >
                          {r.actionLabel}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
