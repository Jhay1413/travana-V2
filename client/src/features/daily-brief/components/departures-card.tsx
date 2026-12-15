import { Link } from "wouter";
import { plural } from "@/lib/money";
import { cn } from "@/lib/utils";
import { groupDayLabel, MISSING_LABELS } from "../lib/brief-format";
import type { BriefDepartureDay, BriefTrip } from "../types";

function TripRow({ trip }: { trip: BriefTrip }) {
  const ready = trip.missing.length === 0;
  const what = trip.title || trip.destination;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`brief-trip-${trip.bookingId}`}>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-semibold text-[#1F2937]">
          {trip.clientName}
          {what ? <span className="font-normal text-[#4B5563]"> · {what}</span> : null}
        </div>
        <div className="text-[12px] text-[#4B5563]">
          {plural(trip.travellers, "traveller")}
          {trip.agentName ? ` · ${trip.agentName}` : ""}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ready ? (
          <span className="rounded-full bg-[#D1FAE5] px-3 py-[3px] text-[11px] font-semibold text-[#047857]" data-testid="brief-pill-ready">Ready to travel</span>
        ) : (
          trip.missing.map((m) => (
            <span key={m} className="rounded-full bg-[#FEE2E2] px-3 py-[3px] text-[11px] font-semibold text-[#B91C1C]" data-testid={`brief-pill-${m}`}>
              {MISSING_LABELS[m]}
            </span>
          ))
        )}
      </div>
    </li>
  );
}

export function DeparturesCard({ days }: { days: BriefDepartureDay[] }) {
  return (
    <section className="rounded-[20px] border border-[#E3E8EF] bg-white p-4 xl:p-5" data-testid="brief-departures">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-[#1F2937] xl:text-[16px]">Departures, next 7 days</h2>
        <Link href="/agency/departures" className="text-[12px] font-semibold text-[#92400E] hover:underline">All departures</Link>
      </div>
      {days.length === 0 ? (
        <p className="py-3 text-[13px] text-[#4B5563]" data-testid="brief-departures-empty">No departures in the next 7 days.</p>
      ) : (
        <div className="space-y-3">
          {days.map((d) => (
            <div key={d.date} data-testid={`brief-departure-day-${d.date}`}>
              <div className={cn("text-[11px] font-semibold tracking-[0.08em]", d.isToday ? "text-[#D97706]" : "text-[#4B5563]")}>
                {groupDayLabel(d.date, d.isToday)}
              </div>
              <ul className="divide-y divide-[#F1F4F8]">
                {d.trips.map((t) => (
                  <TripRow key={t.bookingId} trip={t} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
