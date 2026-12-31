import { OpeningHoursEditor, type BranchOpeningHour } from "@/features/organization";
import { shopTitle, type ShopForm } from "../lib/shop-changes";
import { FIELD_INPUT, FIELD_LABEL, FOCUS } from "./classes";

interface ShopCardProps {
  id: string;
  form: ShopForm;
  archived?: boolean;
  /** The default shop cannot be removed. */
  isDefault?: boolean;
  onChange: (form: ShopForm) => void;
  onRemove: () => void;
}

const TEXT_FIELDS = [
  { key: "name", label: "Name", placeholder: "e.g. Houghton shop", maxLength: 200 },
  { key: "phone", label: "Phone", placeholder: "", maxLength: 40 },
  { key: "address", label: "Address", placeholder: "", maxLength: 500 },
] as const;

export function ShopCard({ id, form, archived, isDefault, onChange, onRemove }: ShopCardProps) {
  const setHour = (index: number, patch: Partial<BranchOpeningHour>) =>
    onChange({ ...form, openingHours: form.openingHours.map((h, i) => (i === index ? { ...h, ...patch } : h)) });

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[#E3E8EF] p-4" data-testid={`shop-card-${id}`}>
      <div className="flex items-center justify-between gap-2">
        <b className="text-[15px] font-semibold">
          {shopTitle(form)}
          {archived ? <span className="ml-2 text-[12px] font-normal text-[#4B5563]">Archived</span> : null}
        </b>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {isDefault ? <span className="text-[11px] text-[#4B5563]">Make another shop the default first</span> : null}
          <button
            type="button"
            onClick={onRemove}
            disabled={isDefault}
            className={`min-h-9 cursor-pointer rounded-[10px] border border-[#E3E8EF] bg-white px-2.5 text-[12px] font-semibold text-[#B91C1C] disabled:cursor-default disabled:opacity-50 ${FOCUS}`}
            data-testid={`button-remove-shop-${id}`}
          >
            Remove
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {TEXT_FIELDS.map((field) => (
          <label key={field.key} className={FIELD_LABEL}>
            {field.label}
            <input
              type="text"
              value={form[field.key]}
              onChange={(e) => onChange({ ...form, [field.key]: e.target.value })}
              placeholder={field.placeholder}
              maxLength={field.maxLength}
              className={`${FIELD_INPUT} h-[42px] ${form[field.key].trim() ? "border-[#CBD5E1] bg-white" : "border-[#FCD34D] bg-[#FFFBEB]"}`}
              data-testid={`input-shop-${field.key}-${id}`}
            />
          </label>
        ))}
      </div>
      <div>
        <div className="mb-1.5 text-[12px] font-semibold">Opening hours</div>
        <OpeningHoursEditor hours={form.openingHours} onChange={setHour} />
      </div>
    </div>
  );
}
