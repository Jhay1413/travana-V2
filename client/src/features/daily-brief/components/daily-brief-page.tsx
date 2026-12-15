import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSetDepartureCheck } from "@/features/departures";
import { requestErrorMessage } from "@/lib/request-error";
import { dailyBriefKeys, useDailyBrief, useTickMeetingPoint } from "../api/use-daily-brief";
import { useClock } from "../state/use-clock";
import type { BriefDay, BriefPaymentRow, BriefScopeKey } from "../types";
import { AgentsTable } from "./agents-table";
import { BriefHero } from "./brief-hero";
import { CountCards } from "./count-cards";
import { DeparturesCard } from "./departures-card";
import { FeedCard } from "./feed-card";
import { KpiRow } from "./kpi-row";
import { MeetingCard } from "./meeting-card";
import { PaymentsCard } from "./payments-card";
import { londonDayKey } from "@/lib/london-day";

export function DailyBriefPage() {
  const [day, setDay] = useState<BriefDay>("today");
  const [scope, setScope] = useState<BriefScopeKey>("agency");
  const now = useClock();
  const queryClient = useQueryClient();
  const brief = useDailyBrief(day, scope);
  // Ticks shown at once while their request is on its way, so the checkbox follows the click.
  const [pendingTicks, setPendingTicks] = useState<Record<string, boolean>>({});
  const tick = useTickMeetingPoint((pointKey) =>
    setPendingTicks((p) => Object.fromEntries(Object.entries(p).filter(([key]) => key !== pointKey))),
  );
  const setCheck = useSetDepartureCheck();
  const [pendingPaid, setPendingPaid] = useState<string | null>(null);

  const data = brief.data;

  if (!data) {
    if (brief.isError) {
      // A Super Admin who has not opened an agency gets a 403 from the server: tell them what to do, not "failed to load".
      if ((brief.error as { status?: number }).status === 403) {
        return (
          <div className="rounded-[18px] border border-[#E3E8EF] bg-white p-6 text-[14px] text-[#1F2937]" data-testid="brief-no-org">
            The Daily Brief needs an agency. Open an agency from All Agencies to see it.
          </div>
        );
      }
      return (
        <div className="rounded-[18px] border border-[#E3E8EF] bg-white p-6 text-[14px] text-[#1F2937]" role="alert" data-testid="brief-error">
          {requestErrorMessage(brief.error, "The Daily Brief could not be loaded.")}
        </div>
      );
    }
    return <div className="py-16 text-center text-[14px] text-[#4B5563]" data-testid="brief-loading">Loading your Daily Brief...</div>;
  }

  const markPaid = (row: BriefPaymentRow) => {
    setPendingPaid(row.bookingId);
    setCheck.mutate(
      { bookingId: row.bookingId, key: "fullyPaid", value: true, clientName: row.clientName },
      {
        onSettled: () => {
          setPendingPaid(null);
          void queryClient.invalidateQueries({ queryKey: dailyBriefKeys.all });
        },
      },
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-5 pb-10" data-testid="daily-brief-page">
      <BriefHero
        day={day}
        date={data.date}
        scope={data.scope}
        scopeName={data.scopeName}
        scopes={data.scopes}
        now={now}
        onDayChange={setDay}
        onScopeChange={setScope}
      />
      <KpiRow day={day} date={data.date} kpis={data.kpis} />
      <CountCards day={day} date={data.date} counts={data.counts} agencyView={data.scope === "agency"} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <AgentsTable agents={data.agents} />
        <div className="space-y-5">
          <MeetingCard
            meeting={{ ...data.meeting, points: data.meeting.points.map((p) => (p.key in pendingTicks ? { ...p, ticked: pendingTicks[p.key] } : p)) }}
            onTick={(pointKey, ticked) => {
              setPendingTicks((p) => ({ ...p, [pointKey]: ticked }));
              tick.mutate({ pointKey, date: data.meeting.date, ticked });
            }}
          />
          <FeedCard day={day} items={data.feed} />
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <DeparturesCard days={data.departures} />
        <PaymentsCard payments={data.payments} todayYmd={londonDayKey(now)} pendingBookingId={pendingPaid} onPaid={markPaid} />
      </div>
    </div>
  );
}
