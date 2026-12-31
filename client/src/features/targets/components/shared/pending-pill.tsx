import { StatusPill } from "@/components/shared/status-pill";

/** Beside the name of someone who has been invited but hasn't accepted yet. */
export function PendingPill({ testId }: { testId: string }) {
  return (
    <span className="inline-flex shrink-0" title="Invited, hasn't accepted yet" data-testid={testId}>
      <StatusPill tone="warn" className="px-2 py-px xl:text-[11px]">
        Pending
      </StatusPill>
    </span>
  );
}
