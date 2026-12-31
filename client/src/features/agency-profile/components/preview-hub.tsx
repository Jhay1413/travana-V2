import type { PreviewView } from "../lib/preview-view";

/** The mock Customer Hub home, with a sample holiday. */
export function PreviewHub({ view }: { view: PreviewView }) {
  return (
    <div style={{ fontFamily: view.fontFamily }} data-testid="preview-hub">
      <div className="flex items-center justify-between px-4 py-3.5" style={{ background: view.main }}>
        <span className="flex min-h-[34px] items-center">
          {view.logoDark ? (
            <img src={view.logoDark} alt={`${view.name} logo`} className="max-h-[34px] max-w-[160px] object-contain" />
          ) : (
            <b className="text-[15px] font-bold" style={{ color: view.onMain }}>{view.name}</b>
          )}
        </span>
        <span className="text-[11px] opacity-[.85]" style={{ color: view.onMain }}>Hi Sarah</span>
      </div>
      <div className="flex flex-col gap-2.5 p-4">
        <div className="text-[18px] font-bold" style={{ color: view.text }}>Your Lanzarote holiday</div>
        <div className="h-[90px] rounded-xl bg-[linear-gradient(135deg,#7DD3FC,#0EA5E9_55%,#FDE68A)]" />
        <div className="text-[12px] text-[#4B5563]">Fri 5 Feb · 7 nights · 4 travellers</div>
        <span className="self-start rounded-[10px] px-4 py-[9px] text-[12px] font-bold" style={{ background: view.button, color: view.onButton }}>
          View my booking
        </span>
        <div className="border-t border-[#F1F4F8] pt-2 text-[10px] text-[#4B5563]">{view.footer}</div>
      </div>
    </div>
  );
}
