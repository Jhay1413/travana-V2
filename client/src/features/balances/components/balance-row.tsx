import { cn } from "@/lib/utils";
import { formatDay } from "../lib/dates";
import { dueInText, movedNote, ofTotalText, paidText, sentText, soonText, tripLine } from "../lib/labels";
import { formatPence } from "../lib/money";
import { STATUS_META, isOwing } from "../lib/status";
import type { BalanceRow as BalanceRowModel, ReminderStage } from "../types";
import { ChaseButton } from "./chase-button";
import { FOCUS, ROW_GRID } from "./classes";
import { IsellCheckRowButton } from "./isell-check-row";

interface BalanceRowProps {
  row: BalanceRowModel;
  today: string;
  open: boolean;
  sending: boolean;
  canCheckIsell: boolean;
  onOpen: (bookingId: string) => void;
  onRemind: (row: BalanceRowModel, stage: ReminderStage) => void;
}

/** One booking: client and trip, agent, departure, balance due, still to pay with a bar, status pill and the chase buttons. */
export function BalanceRow({ row, today, open, sending, canCheckIsell, onOpen, onRemind }: BalanceRowProps) {
  const meta = STATUS_META[row.status];
  const owing = isOwing(row.status);
  const soon = soonText(row);
  const sent = sentText(row);
  const moved = movedNote(row);
  return (
    <div
      role="row"
      data-testid={`row-balance-${row.bookingId}`}
      data-status={row.status}
      className={cn("grid items-center gap-3 rounded-[10px] border-t border-[#F1F4F8] px-1.5 py-2.5", open && "bg-[#FFFBEB]")}
      style={{ gridTemplateColumns: ROW_GRID }}
    >
      <span role="cell" className="min-w-0">
        <button
          type="button"
          onClick={() => onOpen(row.bookingId)}
          data-testid={`button-balance-open-${row.bookingId}`}
          className={cn(
            "min-h-[28px] cursor-pointer border-0 bg-transparent p-0 text-left text-[14px] font-semibold text-[#1F2937] underline decoration-[#CBD5E1]",
            FOCUS,
          )}
        >
          {row.clientName}
        </button>
        <span className="block text-[12px] text-[#4B5563]">{tripLine(row)}</span>
        {owing && sent ? (
          <span className="mt-0.5 block text-[11px] font-semibold text-[#92400E]" data-testid={`text-balance-sent-${row.bookingId}`}>
            {sent}
          </span>
        ) : null}
      </span>
      <span role="cell" className="text-[13px]">
        {row.agent?.name ?? "-"}
      </span>
      <span role="cell" className="text-[13px]">
        {formatDay(row.travelDate, today)}
        <span className="block text-[11px]" style={{ fontWeight: soon.weight, color: soon.color }}>
          {soon.text}
        </span>
      </span>
      <span role="cell" className="text-[13px]">
        {formatDay(row.dueDate, today)}
        <span className="block text-[11px] text-[#4B5563]">{dueInText(row)}</span>
        {moved ? (
          <span className="mt-[3px] inline-block rounded-full bg-[#EDE9FE] px-2 py-px text-[10px] font-semibold text-[#6D28D9]" data-testid={`badge-balance-moved-${row.bookingId}`}>
            {moved}
          </span>
        ) : null}
      </span>
      <span role="cell" className="text-right">
        <b className="text-[15px] font-bold" data-testid={`text-balance-still-${row.bookingId}`}>
          {formatPence(row.stillToPayPence)}
        </b>
        <span className="block text-[11px] text-[#4B5563]">{ofTotalText(row)}</span>
        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-[#F1F4F8]">
          <span
            className="block h-full rounded-full"
            style={{ width: `${row.pctPaid}%`, background: owing ? "#F59E0B" : "#10B981" }}
          />
        </span>
      </span>
      <span role="cell">
        <span className="whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11px] font-semibold" style={{ background: meta.bg, color: meta.fg }}>
          {meta.label}
        </span>
      </span>
      <span role="cell" className="flex flex-wrap gap-1.5">
        {owing ? (
          <>
            <ChaseButton
              nextStage={row.reminders.nextStage}
              pending={sending}
              onSend={(stage) => onRemind(row, stage)}
              testId={`button-balance-chase-${row.bookingId}`}
            />
            {canCheckIsell ? <IsellCheckRowButton bookingId={row.bookingId} clientName={row.clientName} haysRef={row.haysRef} /> : null}
            <button
              type="button"
              onClick={() => onOpen(row.bookingId)}
              aria-label={`Record a payment or move the due date for ${row.clientName}`}
              data-testid={`button-balance-pay-${row.bookingId}`}
              className={cn("min-h-[38px] cursor-pointer whitespace-nowrap rounded-[10px] border-0 bg-transparent px-2.5 text-[13px] font-semibold text-[#4B5563]", FOCUS)}
            >
              Pay or move date &rsaquo;
            </button>
          </>
        ) : row.status === "paid" ? (
          <span className="text-[12px] font-semibold text-[#047857]" data-testid={`text-balance-paid-${row.bookingId}`}>
            {paidText(row, today)}
          </span>
        ) : null}
      </span>
    </div>
  );
}
