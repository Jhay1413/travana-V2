import type { ReactNode } from "react";
import { CardNote } from "@/components/shared/card-note";
import { requestErrorMessage } from "@/lib/request-error";
import type { ForwardsOverview } from "../types";

/** Renders a section from the overview, or its own skeleton / error note so one failure never blanks the page. */
export function OverviewGate({
  data,
  isError,
  error,
  skeleton,
  testId,
  dark = false,
  children,
}: {
  data: ForwardsOverview | undefined;
  isError: boolean;
  error: unknown;
  skeleton: ReactNode;
  testId: string;
  /** True on the dark hero / chart cards so the note stays readable. */
  dark?: boolean;
  children: (data: ForwardsOverview) => ReactNode;
}) {
  if (data) return <>{children(data)}</>;
  if (isError) {
    const message = requestErrorMessage(error, "Couldn't load forwards. Please try again in a moment.");
    return dark ? (
      <div className="py-6 text-center text-[13px] text-red-200" data-testid={`${testId}-error`}>
        {message}
      </div>
    ) : (
      <CardNote tone="error" testId={`${testId}-error`}>
        {message}
      </CardNote>
    );
  }
  return <div data-testid={`${testId}-loading`}>{skeleton}</div>;
}
