/** Blue box shown while a connect link is being made. */
export function BusyBox({ name }: { name: string }) {
  return (
    <div role="status" className="flex items-center gap-3 rounded-[12px] bg-[#EEF2FF] p-4 font-semibold text-[#1E3A8A]" data-testid="detail-busy">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="animate-spin">
        <path d="M12 3a9 9 0 1 0 9 9" />
      </svg>
      Connecting to {name}…
    </div>
  );
}
