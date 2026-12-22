import { useState } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useDeletePayment, useEditPayment, useUndoLegacyPaid } from "../../api/use-balances";
import { formatStampDay } from "../../lib/dates";
import { METHOD_LABELS, PICKABLE_METHODS, isEditablePayment, isellBadge, newestFirst, paymentTitle, paymentWhen } from "../../lib/labels";
import { formatPence, penceToInput } from "../../lib/money";
import { checkPaymentForm } from "../../lib/payment-form";
import type { BalanceDetail, BalancePayment, PaymentMethod } from "../../types";
import { BTN_DANGER, BTN_OUTLINE, BTN_TEXT, ERROR_LINE, FIELD_LABEL, INPUT, chipClass } from "../classes";

interface PaymentsSoFarProps {
  detail: BalanceDetail;
  today: string;
  /** Admins (owner, Super Admin in the agency) can undo an old "Fully paid" tick. */
  canUndoTick: boolean;
}

function EditForm({ detail, payment, today, onDone }: { detail: BalanceDetail; payment: BalancePayment; today: string; onDone: () => void }) {
  const edit = useEditPayment();
  const [amount, setAmount] = useState(penceToInput(payment.amountPence));
  const [method, setMethod] = useState<PaymentMethod>(payment.method === "wallet_credit" ? "card" : payment.method);
  const [paidAt, setPaidAt] = useState(payment.paidAt);
  const [err, setErr] = useState("");

  const save = () => {
    // The most this payment can become: what it was plus what is still to pay.
    const checked = checkPaymentForm({
      amountText: amount,
      paidAt,
      today,
      bookedOn: detail.bookedOn,
      maxPence: payment.amountPence + detail.stillToPayPence,
    });
    if (!checked.ok) {
      setErr(checked.error);
      return;
    }
    setErr("");
    edit.mutate(
      { bookingId: detail.bookingId, paymentId: payment.id, patch: { amountPence: checked.pence, method, paidAt } },
      { onSuccess: onDone, onError: (e) => setErr(requestErrorMessage(e, "The payment couldn't be changed. Please try again.")) },
    );
  };

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-[10px] bg-[#F8FAFC] p-2.5" data-testid={`form-edit-payment-${payment.id}`}>
      <label className={FIELD_LABEL}>
        Amount, £
        <input type="text" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setErr(""); }} className={INPUT} data-testid="input-edit-amount" />
      </label>
      <div role="group" aria-label="Paid by" className="flex flex-wrap gap-1.5">
        {PICKABLE_METHODS.map((m) => (
          <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={chipClass(method === m)}>
            {METHOD_LABELS[m]}
          </button>
        ))}
      </div>
      <label className={FIELD_LABEL}>
        Date received
        <input type="date" value={paidAt} min={detail.bookedOn} max={today} onChange={(e) => { setPaidAt(e.target.value); setErr(""); }} className={INPUT} data-testid="input-edit-date" />
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={edit.isPending} className={BTN_OUTLINE} data-testid="button-edit-save">
          {edit.isPending ? "Saving..." : "Save change"}
        </button>
        <button type="button" onClick={onDone} className={BTN_OUTLINE} data-testid="button-edit-cancel">
          Cancel
        </button>
      </div>
      <span role="status" className={ERROR_LINE}>
        {err}
      </span>
    </div>
  );
}

function DeleteConfirm({ detail, payment, onDone }: { detail: BalanceDetail; payment: BalancePayment; onDone: () => void }) {
  const del = useDeletePayment();
  const [err, setErr] = useState("");
  return (
    <div className="mt-2 rounded-[10px] bg-[#FEF2F2] p-2.5" data-testid={`confirm-delete-payment-${payment.id}`}>
      <p className="m-0 text-[12px] font-semibold text-[#B91C1C]">Delete this {formatPence(payment.amountPence)} payment? What is still to pay goes up by that amount.</p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={del.isPending}
          onClick={() =>
            del.mutate(
              { bookingId: detail.bookingId, paymentId: payment.id },
              { onSuccess: onDone, onError: (e) => setErr(requestErrorMessage(e, "The payment couldn't be deleted. Please try again.")) },
            )
          }
          className={BTN_DANGER}
          data-testid="button-delete-confirm"
        >
          {del.isPending ? "Deleting..." : "Yes, delete it"}
        </button>
        <button type="button" onClick={onDone} className={BTN_OUTLINE} data-testid="button-delete-cancel">
          Keep it
        </button>
      </div>
      <span role="status" className={ERROR_LINE}>
        {err}
      </span>
    </div>
  );
}

function UndoTick({ detail }: { detail: BalanceDetail }) {
  const undo = useUndoLegacyPaid();
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="mt-2 rounded-[10px] bg-[#F8FAFC] p-2.5" data-testid="drawer-undo-tick">
      <p className="m-0 text-[12px] text-[#4B5563]">{tickText(detail)}</p>
      {confirming ? (
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            disabled={undo.isPending}
            onClick={() => undo.mutate({ bookingId: detail.bookingId }, { onError: (e) => setErr(requestErrorMessage(e, "The paid mark couldn't be undone. Please try again.")) })}
            className={BTN_DANGER}
            data-testid="button-undo-tick-confirm"
          >
            {undo.isPending ? "Undoing..." : "Yes, undo it"}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className={BTN_OUTLINE}>
            Keep it
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${BTN_OUTLINE} mt-2`} data-testid="button-undo-tick">
          Undo paid mark
        </button>
      )}
      <span role="status" className={ERROR_LINE}>
        {err}
      </span>
    </div>
  );
}

function tickText(detail: BalanceDetail): string {
  const tick = detail.legacyTick;
  const on = tick?.at ? formatStampDay(tick.at) : "";
  return `Marked fully paid${tick?.byName ? ` by ${tick.byName}` : ""}${on ? ` on ${on}` : ""}, not by recorded payments.`;
}

/** Payments newest first. Staff payments have Edit and Delete; a wallet credit row is fixed. Admins can undo an old paid tick. */
export function PaymentsSoFar({ detail, today, canUndoTick }: PaymentsSoFarProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const rows = newestFirst(detail.payments);
  const tickOnly = detail.paidVia === "tick";
  return (
    <div data-testid="drawer-payments">
      <h3 className="m-0 mb-2 text-[15px] font-semibold">Payments so far</h3>
      {rows.length === 0 && !tickOnly ? <p className="m-0 border-t border-[#F1F4F8] pt-2 text-[12px] text-[#4B5563]">No payments yet.</p> : null}
      {rows.map((p) => (
        <div key={p.id} className="border-t border-[#F1F4F8] py-2" data-testid={`row-payment-${p.id}`}>
          <div className="flex items-center gap-2.5">
            <div className="flex-1">
              <div className="text-[13px] font-semibold">
                {paymentTitle(p)}
                {isellBadge(p) ? (
                  <span className="ml-1.5 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-semibold text-[#3730A3]" data-testid={`badge-from-isell-${p.id}`}>
                    {isellBadge(p)}
                  </span>
                ) : null}
              </div>
              <div className="text-[11px] text-[#4B5563]">{paymentWhen(p, today)}</div>
            </div>
            <b className="font-bold text-[#047857]">{formatPence(p.amountPence)}</b>
          </div>
          {isEditablePayment(p) ? (
            <div className="mt-0.5 flex justify-end gap-1">
              <button type="button" className={BTN_TEXT} onClick={() => { setDeleting(null); setEditing(editing === p.id ? null : p.id); }} data-testid={`button-edit-payment-${p.id}`} aria-label={`Edit the ${formatPence(p.amountPence)} payment`}>
                Edit
              </button>
              <button type="button" className={BTN_TEXT} onClick={() => { setEditing(null); setDeleting(deleting === p.id ? null : p.id); }} data-testid={`button-delete-payment-${p.id}`} aria-label={`Delete the ${formatPence(p.amountPence)} payment`}>
                Delete
              </button>
            </div>
          ) : (
            <div className="mt-0.5 text-right text-[11px] text-[#4B5563]">Applied from the booking, can&apos;t be changed here</div>
          )}
          {editing === p.id ? <EditForm detail={detail} payment={p} today={today} onDone={() => setEditing(null)} /> : null}
          {deleting === p.id ? <DeleteConfirm detail={detail} payment={p} onDone={() => setDeleting(null)} /> : null}
        </div>
      ))}
      {tickOnly ? (
        canUndoTick ? (
          <UndoTick detail={detail} />
        ) : (
          <p className="m-0 border-t border-[#F1F4F8] pt-2 text-[12px] text-[#4B5563]" data-testid="text-tick-only">
            {tickText(detail)}
          </p>
        )
      ) : null}
    </div>
  );
}
