import type { PreviewView } from "../lib/preview-view";

/** The mock email a client would receive. Nothing sends this layout yet. */
export function PreviewEmail({ view }: { view: PreviewView }) {
  return (
    <div style={{ fontFamily: view.fontFamily }} data-testid="preview-email">
      <div className="break-words border-b border-[#F1F4F8] px-3.5 py-2.5 text-[11px] text-[#4B5563]">
        From: <b className="font-semibold" style={{ color: view.text }}>{view.name}</b>
        {view.email ? ` <${view.email}>` : ""}
      </div>
      <div className="grid h-[70px] place-items-center overflow-hidden" style={{ background: view.main }}>
        {view.banner ? (
          <img src={view.banner} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="font-bold" style={{ color: view.onMain }}>{view.name}</span>
        )}
      </div>
      <div className="px-4 py-3.5 text-[12px] leading-[1.6]" style={{ color: view.text }}>
        Hi Sarah,
        <br />
        Your tickets for Lanzarote are ready. You can download them from your account.
        <br />
        <br />
        <span className="whitespace-pre-line break-words">{view.signOff}</span>
      </div>
      <div className="bg-[#F8FAFC] px-4 py-3 text-[10px] leading-[1.6] text-[#4B5563]">
        {view.footer}
        <br />
        {view.socials}
      </div>
    </div>
  );
}
