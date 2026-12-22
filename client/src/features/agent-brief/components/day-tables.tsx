import type { CSSProperties, ReactNode } from "react";
import { gbp } from "@/lib/money";
import { cn } from "@/lib/utils";
import { enquiryPill, londonTime, NOT_TRACKED, quotePill } from "../lib/agent-brief-format";
import type { AgentBrief, BriefDay } from "../types";

interface Head {
  label: string;
  right?: boolean;
}

interface BlockProps {
  testId: string;
  title: string;
  dot: string;
  count: number;
  note: string;
  heads: Head[];
  widths: string;
  emptyText: string;
  children: ReactNode;
}

function Block({ testId, title, dot, count, note, heads, widths, emptyText, children }: BlockProps) {
  const grid: CSSProperties = { display: "grid", gridTemplateColumns: widths, gap: 10 };
  return (
    <section aria-label={title} className="rounded-[20px] border border-[#E3E8EF] bg-white px-5 py-[18px]" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2.5">
        <h2 className="m-0 inline-flex items-center gap-2 text-[16px] font-semibold text-[#1F2937]">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} />
          {title} <span className="text-[13px] font-medium text-[#4B5563]" data-testid={`${testId}-count`}>{count}</span>
        </h2>
        <span className="text-[12px] text-[#4B5563]">{note}</span>
      </div>
      {count > 0 ? (
        <div className="mt-2 overflow-x-auto">
          <div role="table" aria-label={title} className="min-w-[560px]">
            <div role="row" style={grid} className="py-1.5 text-[12px] text-[#4B5563]">
              {heads.map((h) => (
                <span key={h.label} role="columnheader" className={cn(h.right && "text-right")}>{h.label}</span>
              ))}
            </div>
            {children}
          </div>
        </div>
      ) : (
        <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid={`${testId}-empty`}>{emptyText}</p>
      )}
    </section>
  );
}

function Row({ widths, testId, children }: { widths: string; testId: string; children: ReactNode }) {
  return (
    <div role="row" style={{ display: "grid", gridTemplateColumns: widths, gap: 10 }} className="items-center border-t border-[#F1F4F8] py-2.5 text-[13px]" data-testid={testId}>
      {children}
    </div>
  );
}

function Pill({ bg, fg, children, testId }: { bg: string; fg: string; children: ReactNode; testId?: string }) {
  return (
    <span className="w-fit rounded-full px-[9px] py-[3px] text-[11px] font-semibold" style={{ background: bg, color: fg }} data-testid={testId}>
      {children}
    </span>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <span className="text-[12px] text-[#4B5563]">{children}</span>;

const ENQ = "60px minmax(0, 1.2fr) minmax(0, 1.2fr) 100px 100px 120px";
const QUO = "60px minmax(0, 1.2fr) minmax(0, 1.3fr) 90px 80px 100px";
const BOOK = "60px minmax(0, 1.1fr) minmax(0, 1.2fr) 90px 80px minmax(0, 1.1fr)";
const LOST = "60px minmax(0, 1.2fr) minmax(0, 1.2fr) minmax(0, 1.2fr)";

/** New enquiries, quotes sent, bookings and lost deals of the day. */
export function DayTables({ brief, day }: { brief: AgentBrief; day: BriefDay }) {
  const word = day === "today" ? "today" : "yesterday";
  const quotedProfit = brief.quotes.reduce((s, q) => s + q.profit, 0);
  return (
    <>
      <Block
        testId="agent-brief-enquiries"
        title="New enquiries"
        dot="#3B82F6"
        count={brief.enquiries.length}
        note={`First reply times: ${NOT_TRACKED.toLowerCase()}`}
        heads={[{ label: "Time" }, { label: "Client" }, { label: "Trip" }, { label: "Came in by" }, { label: "First reply" }, { label: "Now" }]}
        widths={ENQ}
        emptyText={`No new enquiries ${word}.`}
      >
        {brief.enquiries.map((r) => {
          const pill = enquiryPill(r.status);
          return (
            <Row key={r.id} widths={ENQ} testId={`agent-brief-enquiry-${r.id}`}>
              <span>{londonTime(r.at)}</span>
              <span className="font-semibold">{r.clientName}</span>
              <span>{r.trip ?? "—"}</span>
              {r.cameInBy ? <span>{r.cameInBy}</span> : <Muted>{NOT_TRACKED}</Muted>}
              <Muted>{NOT_TRACKED}</Muted>
              <Pill bg={pill.bg} fg={pill.fg} testId={`agent-brief-enquiry-status-${r.id}`}>{r.status}</Pill>
            </Row>
          );
        })}
      </Block>
      <Block
        testId="agent-brief-quotes"
        title="Quotes sent"
        dot="#F59E0B"
        count={brief.quotes.length}
        note={brief.quotes.length > 0 ? `${gbp(quotedProfit)} profit if they book` : ""}
        heads={[{ label: "Time" }, { label: "Client" }, { label: "Trip" }, { label: "Price", right: true }, { label: "Profit", right: true }, { label: "Status" }]}
        widths={QUO}
        emptyText={`No quotes sent ${word}.`}
      >
        {brief.quotes.map((r) => {
          const pill = quotePill(r.status);
          return (
            <Row key={r.id} widths={QUO} testId={`agent-brief-quote-${r.id}`}>
              <span>{londonTime(r.at)}</span>
              <span className="font-semibold">{r.clientName}</span>
              <span>{r.trip ?? "—"}</span>
              <span className="text-right tabular-nums">{gbp(r.price)}</span>
              <span className="text-right font-semibold tabular-nums">{gbp(r.profit)}</span>
              <Pill bg={pill.bg} fg={pill.fg}>{r.status}</Pill>
            </Row>
          );
        })}
      </Block>
      <Block
        testId="agent-brief-bookings"
        title="Bookings"
        dot="#10B981"
        count={brief.bookings.length}
        note={brief.bookings.length > 0 ? `${gbp(brief.kpis.dayProfit)} profit` : ""}
        heads={[{ label: "Time" }, { label: "Client" }, { label: "Trip" }, { label: "Price", right: true }, { label: "Profit", right: true }, { label: "Payment" }]}
        widths={BOOK}
        emptyText={`No bookings ${word}.`}
      >
        {brief.bookings.map((r) => (
          <Row key={r.id} widths={BOOK} testId={`agent-brief-booking-${r.id}`}>
            <span>{londonTime(r.at)}</span>
            <span className="font-semibold">{r.clientName}</span>
            <span>{r.trip ?? "—"}</span>
            <span className="text-right tabular-nums">{gbp(r.price)}</span>
            <span className="text-right font-semibold tabular-nums text-[#047857]">{gbp(r.profit)}</span>
            <span>{r.payment}</span>
          </Row>
        ))}
      </Block>
      <Block
        testId="agent-brief-lost"
        title="Lost deals"
        dot="#9CA3AF"
        count={brief.lost.length}
        note=""
        heads={[{ label: "Time" }, { label: "Client" }, { label: "What" }, { label: "Reason" }]}
        widths={LOST}
        emptyText={`Nothing lost ${word}.`}
      >
        {brief.lost.map((r) => (
          <Row key={r.id} widths={LOST} testId={`agent-brief-lost-${r.id}`}>
            <span>{londonTime(r.at)}</span>
            <span className="font-semibold">{r.clientName}</span>
            <span>{r.what}</span>
            {r.reason ? <span className="text-[#B91C1C]">{r.reason}</span> : <Muted>{NOT_TRACKED}</Muted>}
          </Row>
        ))}
      </Block>
    </>
  );
}
