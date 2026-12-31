import { FIELD_HELP, FIELD_INPUT, FIELD_LABEL } from "./classes";

interface ProfileFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testId: string;
  type?: "text" | "email";
  help?: string;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  /** One of the completeness items: amber with "Still needed" while empty. */
  needed?: boolean;
}

export function ProfileField({ label, value, onChange, testId, type = "text", help, placeholder, maxLength, multiline, needed }: ProfileFieldProps) {
  const missing = Boolean(needed) && !value.trim();
  const helpText = missing ? [help, "Still needed"].filter(Boolean).join(" · ") : help;
  const border = missing ? "border-[#FCD34D] bg-[#FFFBEB]" : "border-[#CBD5E1] bg-white";
  return (
    <label className={`${FIELD_LABEL} ${multiline ? "col-span-full" : ""}`}>
      {label}
      {multiline ? (
        <textarea
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          className={`${FIELD_INPUT} ${border} resize-y py-2.5 leading-normal`}
          data-testid={testId}
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          className={`${FIELD_INPUT} ${border} h-[42px]`}
          data-testid={testId}
        />
      )}
      {helpText ? <span className={`${FIELD_HELP} ${missing ? "text-[#B45309]" : "text-[#4B5563]"}`}>{helpText}</span> : null}
    </label>
  );
}
