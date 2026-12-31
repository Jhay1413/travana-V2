import { useState } from "react";
import { useHeadingFont } from "../hooks/use-heading-fonts";
import { PREVIEW_MODES, toPreviewView, type PreviewMode } from "../lib/preview-view";
import type { ProfileFormState } from "../lib/profile-form";
import { FOCUS } from "./classes";
import { PreviewEmail } from "./preview-email";
import { PreviewHub } from "./preview-hub";
import { PreviewQuote } from "./preview-quote";

/** The right-hand column: the unsaved form as a client would see it. */
export function LivePreview({ form }: { form: ProfileFormState }) {
  const [mode, setMode] = useState<PreviewMode>("hub");
  const view = toPreviewView(form);
  useHeadingFont(view.headingFont);

  return (
    <aside aria-labelledby="profile-preview" className="sticky top-4 flex min-w-0 flex-[1_1_380px] flex-col gap-3.5" data-testid="preview-root">
      <div className="flex items-center justify-between">
        <h2 id="profile-preview" className="m-0 text-[16px] font-semibold">Live preview</h2>
        <div role="group" aria-label="Preview" className="flex gap-1 rounded-xl bg-[#E9EDF3] p-1">
          {PREVIEW_MODES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
              data-testid={`preview-tab-${id}`}
              className={`min-h-[34px] cursor-pointer rounded-[9px] border-0 px-2.5 text-[12px] font-semibold ${FOCUS} ${
                mode === id ? "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]" : "bg-transparent text-[#4B5563]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E3E8EF] bg-white leading-normal shadow-[0_10px_30px_rgba(15,27,46,.08)]">
        <div className="flex h-[30px] items-center gap-1.5 bg-[#E9EDF3] px-2.5">
          <span className="h-2 w-2 rounded-full bg-[#F87171]" />
          <span className="h-2 w-2 rounded-full bg-[#FBBF24]" />
          <span className="h-2 w-2 rounded-full bg-[#34D399]" />
          <span className="ml-2 inline-flex min-w-0 items-center gap-1.5 rounded-t-md bg-white px-2.5 py-[3px] text-[10px] font-semibold">
            <span
              className="inline-block h-3 w-3 flex-none overflow-hidden rounded-[3px]"
              style={{ background: view.icon ? "transparent" : view.button }}
            >
              {view.icon ? <img src={view.icon} alt="" className="h-full w-full object-contain" /> : null}
            </span>
            <span className="truncate">{mode === "email" ? "Inbox" : view.name}</span>
          </span>
        </div>

        {mode === "hub" ? <PreviewHub view={view} /> : mode === "quote" ? <PreviewQuote view={view} /> : <PreviewEmail view={view} />}
      </div>

      {mode === "email" ? (
        <p className="-mt-2 mb-0 text-[11px] text-[#4B5563]">Preview only — branded emails aren't switched on yet.</p>
      ) : null}
      <p className="m-0 text-[12px] text-[#4B5563]">The preview updates as you type and upload.</p>
    </aside>
  );
}
