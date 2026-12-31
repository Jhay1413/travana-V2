import type { ProfileFieldKey, ProfileFormState } from "../lib/profile-form";
import { FieldSection, type FieldSpec } from "./field-section";

const DOCUMENTS: readonly FieldSpec[] = [
  { key: "legal.termsUrl", label: "Terms and conditions link", placeholder: "https://…", testId: "input-legal-termsUrl", maxLength: 500, needed: true },
  { key: "legal.privacyUrl", label: "Privacy policy link", placeholder: "https://…", testId: "input-legal-privacyUrl", maxLength: 500, needed: true },
  { key: "legal.bookingConditionsUrl", label: "Booking conditions link", help: "Optional, if separate from your terms", placeholder: "https://…", testId: "input-legal-bookingConditionsUrl", maxLength: 500 },
];

const WORDING: readonly FieldSpec[] = [
  { key: "legal.quoteFooter", label: "Quote footer", help: "Small print under every quote", testId: "input-legal-quoteFooter", maxLength: 500, multiline: true },
  { key: "legal.emailSignOff", label: "Email sign-off", help: "Goes above the agent’s name. Used in emails once branded emails are switched on.", testId: "input-legal-emailSignOff", maxLength: 500, multiline: true },
];

interface LegalWordingTabProps {
  form: ProfileFormState;
  onChange: (key: ProfileFieldKey, value: string) => void;
}

export function LegalWordingTab({ form, onChange }: LegalWordingTabProps) {
  return (
    <div className="flex flex-col gap-5">
      <FieldSection title="Your documents" sub="Linked from quotes, booking confirmations and the Customer Hub." fields={DOCUMENTS} form={form} onChange={onChange} />
      <FieldSection title="Your wording" sub="Text that goes out with every quote and email." fields={WORDING} form={form} onChange={onChange} />
    </div>
  );
}
