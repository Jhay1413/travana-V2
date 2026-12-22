import { useState, type FormEvent } from "react";
import { MAX_INVOICE_EMAILS } from "@shared/billing/billing-details.rules";
import { requestErrorMessage } from "@/lib/request-error";
import { useSaveBillingDetails } from "../api/use-billing-mutations";
import { controlGate } from "../lib/control-gate";
import { validateDetailsForm, type DetailsFormValues } from "../lib/details-form";
import type { BillingDetails, BillingOverview, BillingReporter } from "../types";

const COUNTRIES: { code: string; name: string }[] = [
  { code: "GB", name: "United Kingdom" },
  { code: "IE", name: "Ireland" },
  { code: "FR", name: "France" },
  { code: "DE", name: "Germany" },
  { code: "ES", name: "Spain" },
  { code: "NL", name: "Netherlands" },
  { code: "US", name: "United States" },
];

const INPUT = "box-border h-[42px] rounded-[10px] border border-[#CBD5E1] px-3 text-[14px] font-normal disabled:bg-[#F8FAFC]";
const LABEL = "flex flex-col gap-[5px] text-[12px] font-semibold";
const HELP = "text-[11px] font-normal text-[#4B5563]";

function toForm(d: BillingDetails): DetailsFormValues {
  return {
    companyName: d.companyName ?? "",
    addressLine1: d.addressLine1 ?? "",
    addressLine2: d.addressLine2 ?? "",
    city: d.city ?? "",
    postalCode: d.postalCode ?? "",
    country: d.country || "GB",
    vatNumber: d.vatNumber ?? "",
    invoiceEmails: d.invoiceEmails.join(", "),
    poNumber: d.poNumber ?? "",
  };
}

interface FieldProps {
  label: string;
  testId: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  type?: "text" | "email";
  help?: string;
}

function Field({ label, testId, value, onChange, disabled, type = "text", help }: FieldProps) {
  return (
    <label className={LABEL}>
      {label}
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} data-testid={testId} className={INPUT} />
      {help ? <span className={HELP}>{help}</span> : null}
    </label>
  );
}

/** What is printed on every invoice. Editable by the owner; a Travana-managed agency saves it here too (it just is not sent to Stripe). */
export function BillingDetailsForm({ overview, report }: { overview: BillingOverview; report: BillingReporter }) {
  const gate = controlGate(overview, false);
  const save = useSaveBillingDetails();
  const [form, setForm] = useState<DetailsFormValues>(() => toForm(overview.billingDetails));
  const [problem, setProblem] = useState("");
  const set = (key: keyof DetailsFormValues) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const countries = COUNTRIES.some((c) => c.code === form.country) ? COUNTRIES : [...COUNTRIES, { code: form.country, name: form.country }];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const checked = validateDetailsForm(form);
    if (!checked.ok) {
      setProblem(checked.message);
      return;
    }
    setProblem("");
    save.mutate(checked.input, {
      onSuccess: (saved) => {
        setForm(toForm(saved));
        report.success("Billing details saved. They’ll show on your next invoice.");
      },
      onError: (err) => setProblem(requestErrorMessage(err, "We couldn’t save your billing details. Please try again.")),
    });
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="billing-details-heading" data-testid="card-billing-details" className="flex flex-col gap-3 rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]">
      <div className="flex items-center justify-between">
        <h2 id="billing-details-heading" className="m-0 text-[17px] font-semibold">Billing details</h2>
        <span className="text-[11px] text-[#4B5563]">Shown on every invoice</span>
      </div>
      <Field label="Company name" testId="input-billing-company" value={form.companyName} onChange={set("companyName")} disabled={gate.disabled} />
      <Field label="Address" testId="input-billing-address-1" value={form.addressLine1} onChange={set("addressLine1")} disabled={gate.disabled} />
      <Field label="Address line 2 (optional)" testId="input-billing-address-2" value={form.addressLine2} onChange={set("addressLine2")} disabled={gate.disabled} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Town or city" testId="input-billing-city" value={form.city} onChange={set("city")} disabled={gate.disabled} />
        <Field label="Postcode" testId="input-billing-postcode" value={form.postalCode} onChange={set("postalCode")} disabled={gate.disabled} />
      </div>
      <label className={LABEL}>
        Country
        <select value={form.country} onChange={(e) => set("country")(e.target.value)} disabled={gate.disabled} data-testid="select-billing-country" className={INPUT}>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </select>
      </label>
      <Field label="VAT number" testId="input-billing-vat" value={form.vatNumber} onChange={set("vatNumber")} disabled={gate.disabled} help="So you can reclaim the VAT" />
      <Field
        label="Send invoices to"
        testId="input-billing-email"
        value={form.invoiceEmails}
        onChange={set("invoiceEmails")}
        disabled={gate.disabled}
        help={`You can add up to ${MAX_INVOICE_EMAILS}, separated by commas`}
      />
      <Field label="Purchase order number" testId="input-billing-po" value={form.poNumber} onChange={set("poNumber")} disabled={gate.disabled} help="Optional, printed on each invoice" />
      {problem ? (
        <div role="alert" className="text-[12px] font-semibold text-[#B91C1C]" data-testid="text-billing-details-error">{problem}</div>
      ) : null}
      <button
        type="submit"
        disabled={gate.disabled || save.isPending}
        title={gate.title}
        className="h-11 rounded-[12px] border-0 bg-[#F59E0B] font-bold text-[#1F2D44] disabled:opacity-60"
        data-testid="button-billing-save-details"
      >
        Save billing details
      </button>
    </form>
  );
}
