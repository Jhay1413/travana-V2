import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UK_COUNTIES } from "@/pages/agency/utils/branding-options";
import { normaliseSlugInput, type ProfileFieldKey, type ProfileFormState } from "../lib/profile-form";
import { CARD, CARD_SUB, CARD_TITLE, FIELD_HELP, FIELD_INPUT, FIELD_LABEL } from "./classes";
import { FieldSection, type FieldSpec } from "./field-section";
import { ProfileField } from "./profile-field";

const WHO_YOU_ARE: readonly FieldSpec[] = [
  { key: "name", label: "Trading name", help: "What clients know you as", testId: "input-branding-name", maxLength: 200 },
  { key: "profile.registeredName", label: "Registered company name", help: "As at Companies House", testId: "input-profile-registeredName", maxLength: 200 },
  { key: "profile.companyNumber", label: "Company number", help: "8 characters", placeholder: "e.g. 01234567", testId: "input-profile-companyNumber", needed: true },
  { key: "profile.vatNumber", label: "VAT number", placeholder: "GB 123 4567 89", testId: "input-profile-vatNumber", maxLength: 40, needed: true },
  { key: "profile.tradingSince", label: "Trading since", placeholder: "2012", testId: "input-profile-tradingSince" },
  { key: "profile.tagline", label: "Tagline", help: "A short line under your logo", testId: "input-profile-tagline", maxLength: 120 },
  {
    key: "profile.about",
    label: "About your business",
    help: "Shown on your Customer Hub and quote pages",
    placeholder: "Who you are, what you’re known for, why clients come back",
    testId: "input-profile-about",
    maxLength: 1000,
    multiline: true,
    needed: true,
  },
];

const LICENCES: readonly FieldSpec[] = [
  { key: "profile.abta", label: "ABTA number", placeholder: "e.g. P1234", testId: "input-profile-abta", maxLength: 40, needed: true },
  { key: "profile.atol", label: "ATOL number", help: "Needed to sell flight packages", placeholder: "e.g. 12345", testId: "input-profile-atol", maxLength: 40, needed: true },
  { key: "profile.iata", label: "IATA number", help: "Optional", testId: "input-profile-iata", maxLength: 40 },
  { key: "profile.insuranceProvider", label: "Insurance provider", help: "Optional: for the travel insurance you offer", testId: "input-profile-insuranceProvider", maxLength: 200 },
];

const ADDRESS: readonly FieldSpec[] = [
  { key: "profile.addressLine1", label: "Address line 1", testId: "input-profile-address1", maxLength: 200 },
  { key: "profile.addressLine2", label: "Address line 2", testId: "input-profile-address2", maxLength: 200 },
  { key: "profile.town", label: "Town / City", testId: "input-profile-town", maxLength: 100 },
];

interface BusinessDetailsTabProps {
  form: ProfileFormState;
  onChange: (key: ProfileFieldKey, value: string) => void;
}

export function BusinessDetailsTab({ form, onChange }: BusinessDetailsTabProps) {
  const county = form["profile.county"];
  const counties = county && !UK_COUNTIES.includes(county) ? [county, ...UK_COUNTIES] : UK_COUNTIES;

  return (
    <div className="flex flex-col gap-5">
      <FieldSection title="Who you are" sub="Your names as they appear on quotes, invoices and legal documents." fields={WHO_YOU_ARE} form={form} onChange={onChange} />
      <FieldSection title="Licences and memberships" sub="Shown on every quote and booking confirmation. Clients look for these." fields={LICENCES} form={form} onChange={onChange} />

      <section aria-label="Address and web link" className={CARD}>
        <h2 className={CARD_TITLE}>Address and web link</h2>
        <p className={CARD_SUB}>Your business address and the link to your sign-in page.</p>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {ADDRESS.map(({ key, ...spec }) => (
            <ProfileField key={key} {...spec} value={form[key]} onChange={(v) => onChange(key, v)} />
          ))}
          <div className={FIELD_LABEL}>
            County
            <Select value={county || undefined} onValueChange={(v) => onChange("profile.county", v)}>
              <SelectTrigger
                aria-label="County"
                className="h-[42px] w-full rounded-[10px] border-[#CBD5E1] bg-white px-3 text-[14px] font-normal"
                data-testid="select-profile-county"
              >
                <SelectValue placeholder="County" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {counties.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ProfileField
            label="Postcode"
            value={form["profile.postcode"]}
            onChange={(v) => onChange("profile.postcode", v)}
            testId="input-profile-postcode"
            maxLength={20}
          />
          <label className={`${FIELD_LABEL} col-span-full`}>
            Public URL
            <div className="flex h-[42px] w-full overflow-hidden rounded-[10px] border border-[#CBD5E1] bg-white">
              <span className="flex items-center whitespace-nowrap border-r border-[#CBD5E1] px-3 text-[14px] font-normal text-[#4B5563]">
                travana.app/
              </span>
              <input
                type="text"
                value={form.slug}
                onChange={(e) => onChange("slug", normaliseSlugInput(e.target.value))}
                maxLength={40}
                className={`${FIELD_INPUT} h-full min-w-0 flex-1 rounded-none border-0 focus-visible:ring-inset focus-visible:ring-offset-0`}
                data-testid="input-branding-slug"
              />
            </div>
            <span className={`${FIELD_HELP} text-[#4B5563]`}>
              This is the link to your direct login page, although you can just login at travana.app.
            </span>
            <span className={`${FIELD_HELP} text-[#4B5563]`}>Lowercase letters, numbers, hyphens only.</span>
          </label>
        </div>
      </section>
    </div>
  );
}
