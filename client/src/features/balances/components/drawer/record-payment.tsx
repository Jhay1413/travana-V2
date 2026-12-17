import { useEffect, useState } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useRecordPayment } from "../../api/use-balances";
import { METHOD_LABELS, PICKABLE_METHODS } from "../../lib/labels";
import { penceToInput } from "../../lib/money";
import { checkPaymentForm, recordLabel, recordedText } from "../../lib/payment-form";
import type { BalanceDetail, PaymentMethod } from "../../types";
import { BTN_AMBER, ERROR_LINE, FIELD_LABEL, INPUT, chipClass } from "../classes";
import type { NoticeModel } from "../notice";

interface RecordPaymentProps {
  detail: BalanceDetail;
  today: string;
  onNotice: (notice: NoticeModel) => void;
  /** Called after the booking is paid in full (the drawer closes). */
  onPaidInFull: () => void;
}

/** Amount (the full balance to start with), Paid by, the day the money arrived, and one button. No payment link, no receipt. */
export function RecordPayment({ detail, today, onNotice, onPaidInFull }: RecordPaymentProps) {
  const record = useRecordPayment();
  const [amount, setAmount] = useState(penceToInput(detail.stillToPayPence));
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [paidAt, setPaidAt] = useState(today);
  const [err, setErr] = useState("");

  // After a part payment the amount follows what is left.
  useEffect(() => {
    setAmount(penceToInput(detail.stillToPayPence));
    setErr("");
  }, [detail.stillToPayPence]);

  const save = () => {
    const checked = checkPaymentForm({ amountText: amount, paidAt, today, bookedOn: detail.bookedOn, maxPence: detail.stillToPayPence });
    if (!checked.ok) {
      setErr(checked.error);
      return;
    }
    setErr("");
    record.mutate(
      { bookingId: detail.bookingId, input: { amountPence: checked.pence, method, paidAt } },
      {
        onSuccess: (next) => {
          onNotice({
            tone: "success",
            text: recordedText({ pence: checked.pence, clientName: detail.clientName, method, leftPence: next.stillToPayPence }),
          });
          setPaidAt(today);
          if (next.stillToPayPence <= 0) onPaidInFull();
        },
        onError: (e) => setErr(requestErrorMessage(e, "The payment couldn't be saved. Please try again.")),
      },
    );
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-[#FDE68A] bg-[#FFFBF5] p-3.5" data-testid="drawer-record-payment">
      <h3 className="m-0 text-[15px] font-semibold">Record a payment</h3>
      <label className={FIELD_LABEL}>
        Amount, £
        <input
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setErr("");
          }}
          className={`${INPUT} text-[15px] font-semibold`}
          data-testid="input-payment-amount"
        />
      </label>
      <div>
        <div className="mb-1.5 text-[12px] font-semibold">Paid by</div>
        <div role="group" aria-label="Paid by" className="flex flex-wrap gap-1.5">
          {PICKABLE_METHODS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={chipClass(method === m)}
              data-testid={`button-payment-method-${m}`}
            >
              {METHOD_LABELS[m]}
            </button>
          ))}
        </div>
      </div>
      <label className={FIELD_LABEL}>
        Date received
        <input
          type="date"
          value={paidAt}
          min={detail.bookedOn}
          max={today}
          onChange={(e) => {
            setPaidAt(e.target.value);
            setErr("");
          }}
          className={INPUT}
          data-testid="input-payment-date"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={record.isPending} className={BTN_AMBER} data-testid="button-payment-save">
          {record.isPending ? "Saving..." : recordLabel(amount, detail.stillToPayPence)}
        </button>
      </div>
      <span role="status" className={ERROR_LINE} data-testid="text-payment-error">
        {err}
      </span>
    </div>
  );
}
