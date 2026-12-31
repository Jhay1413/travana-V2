import { HEADING_FONTS, type AgencyImageSlot } from "@shared/agency-profile/agency-profile.contract";
import { DEFAULT_BRAND_COLOURS } from "@shared/agency-profile/brand-theme";
import { useAllHeadingFonts } from "../hooks/use-heading-fonts";
import { HEADING_FONT_FAMILIES } from "../lib/preview-view";
import { COLOUR_FIELDS, IMAGE_SLOT_FIELDS, isHexColour, type ProfileFieldKey, type ProfileFormState } from "../lib/profile-form";
import { IMAGE_SLOTS } from "../lib/profile-view";
import { CARD, CARD_SUB, CARD_TITLE, FOCUS } from "./classes";
import { ColourField } from "./colour-field";
import { ImageSlot } from "./image-slot";

interface LogosColoursTabProps {
  form: ProfileFormState;
  uploading: ReadonlySet<AgencyImageSlot>;
  /** Images cannot be changed while the page is saving. */
  saving: boolean;
  fileNotes: Partial<Record<AgencyImageSlot, string>>;
  warnings: Partial<Record<AgencyImageSlot, string[]>>;
  onChange: (key: ProfileFieldKey, value: string) => void;
  onPickImage: (slot: AgencyImageSlot, file: File) => void;
  onRemoveImage: (slot: AgencyImageSlot) => void;
}

export function LogosColoursTab({ form, uploading, saving, fileNotes, warnings, onChange, onPickImage, onRemoveImage }: LogosColoursTabProps) {
  useAllHeadingFonts();
  const mainColour = isHexColour(form.brandColor) ? form.brandColor : DEFAULT_BRAND_COLOURS.main;
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="profile-logos" className={CARD}>
        <h2 id="profile-logos" className={CARD_TITLE}>Logos and icons</h2>
        <p className={CARD_SUB}>PNG or SVG with a see-through background works best. Up to 5 MB each.</p>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {IMAGE_SLOTS.map((spec) => (
            <ImageSlot
              key={spec.slot}
              spec={spec}
              url={form[IMAGE_SLOT_FIELDS[spec.slot]]}
              mainColour={mainColour}
              uploading={uploading.has(spec.slot)}
              disabled={saving}
              fileNote={fileNotes[spec.slot] ?? ""}
              warnings={warnings[spec.slot] ?? []}
              onPick={(file) => onPickImage(spec.slot, file)}
              onRemove={() => onRemoveImage(spec.slot)}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="profile-colours" className={CARD}>
        <h2 id="profile-colours" className={CARD_TITLE}>Colours</h2>
        <p className={CARD_SUB}>Used for buttons, headings and highlights. We check the text on them stays easy to read.</p>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          {COLOUR_FIELDS.map((colour) => (
            <ColourField
              key={colour.id}
              id={colour.id}
              label={colour.label}
              value={form[colour.key]}
              fallback={DEFAULT_BRAND_COLOURS[colour.id]}
              onChange={(v) => onChange(colour.key, v)}
            />
          ))}
        </div>
        <div className="mt-4">
          <div className="mb-2 text-[13px] font-semibold">Heading font</div>
          <div role="group" aria-label="Heading font" className="flex flex-wrap gap-2">
            {HEADING_FONTS.map((font) => {
              const on = form["branding.headingFont"] === font;
              return (
                <button
                  key={font}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange("branding.headingFont", font)}
                  className={`min-h-11 cursor-pointer rounded-xl border px-4 text-[15px] font-bold ${on ? "border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[#CBD5E1] bg-white text-[#1F2937]"} ${FOCUS}`}
                  data-testid={`button-font-${font}`}
                  style={{ fontFamily: `'${HEADING_FONT_FAMILIES[font]}', sans-serif` }}
                >
                  {HEADING_FONT_FAMILIES[font]}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
