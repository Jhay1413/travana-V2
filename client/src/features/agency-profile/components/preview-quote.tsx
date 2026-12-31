import type { PreviewView } from "../lib/preview-view";

/** The mock holiday quote. */
export function PreviewQuote({ view }: { view: PreviewView }) {
  return (
    <div className="flex flex-col gap-2.5 p-4" style={{ fontFamily: view.fontFamily }} data-testid="preview-quote">
      <div className="flex items-start justify-between gap-3 border-b-[3px] pb-2.5" style={{ borderColor: view.main }}>
        <span className="flex min-h-[38px] items-center">
          {view.logo ? (
            <img src={view.logo} alt={`${view.name} logo`} className="max-h-[38px] max-w-[170px] object-contain" />
          ) : (
            <b className="text-[16px] font-bold" style={{ color: view.main }}>{view.name}</b>
          )}
        </span>
        <div className="min-w-0 break-words text-right text-[10px] leading-normal text-[#4B5563]">
          <div>{view.phone}</div>
          <div>{view.email}</div>
          <div>{view.website}</div>
        </div>
      </div>
      <div className="text-[17px] font-bold" style={{ color: view.main }}>Holiday quote for Sarah Henderson</div>
      <div className="text-[12px]" style={{ color: view.text }}>Hotel Playa Sol 4★ · Lanzarote · 7 nights half board</div>
      <div className="flex justify-between rounded-[10px] bg-[#F8FAFC] px-3 py-2.5">
        <span className="text-[12px]" style={{ color: view.text }}>Total for 4</span>
        <b className="font-bold" style={{ color: view.main }}>£3,960</b>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {view.badges.map((badge) => (
          <span key={badge} className="rounded-md border border-[#E3E8EF] px-2 py-[3px] text-[10px] font-bold text-[#374151]">
            {badge}
          </span>
        ))}
      </div>
      <div className="break-words text-[9px] leading-normal text-[#4B5563]">{view.quoteSmallPrint}</div>
    </div>
  );
}
