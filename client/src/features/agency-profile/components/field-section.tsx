import type { ProfileFieldKey, ProfileFormState } from "../lib/profile-form";
import { CARD, CARD_SUB, CARD_TITLE } from "./classes";
import { ProfileField } from "./profile-field";

export interface FieldSpec {
  key: ProfileFieldKey;
  label: string;
  testId: string;
  type?: "text" | "email";
  help?: string;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  needed?: boolean;
}

interface FieldSectionProps {
  title: string;
  sub: string;
  fields: readonly FieldSpec[];
  form: ProfileFormState;
  onChange: (key: ProfileFieldKey, value: string) => void;
}

/** A card of profile fields in the design's two-column grid. */
export function FieldSection({ title, sub, fields, form, onChange }: FieldSectionProps) {
  return (
    <section aria-label={title} className={CARD}>
      <h2 className={CARD_TITLE}>{title}</h2>
      <p className={CARD_SUB}>{sub}</p>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {fields.map(({ key, ...spec }) => (
          <ProfileField key={key} {...spec} value={form[key]} onChange={(v) => onChange(key, v)} />
        ))}
      </div>
    </section>
  );
}
