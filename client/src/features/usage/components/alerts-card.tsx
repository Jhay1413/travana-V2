import { VIEW_ONLY_TITLE } from "@/features/billing";
import { cn } from "@/lib/utils";
import { requestErrorMessage } from "@/lib/request-error";
import { useAlertSettings, useSaveAlertSettings } from "../api/use-usage-queries";
import { alertSwitchDisabled } from "../lib/usage-view";
import type { UsageAlertSettings } from "../types";
import { CARD, FOCUS } from "./classes";

const RULES: { key: keyof UsageAlertSettings; testId: string; label: string; help: string }[] = [
  { key: "emailAt80", testId: "usage-alert-80", label: "Email me at 80%", help: "For each allowance, so the team can slow down in time" },
  { key: "emailWhenOver", testId: "usage-alert-over", label: "Email me when we go over", help: "Sent once a month to the agency owners when an allowance is passed" },
];

export function AlertsCard() {
  const settings = useAlertSettings();
  const save = useSaveAlertSettings();
  const current = settings.data;
  const viewOnly = current?.viewOnly === true;
  return (
    <section aria-labelledby="usage-alerts-title" className={`${CARD} flex flex-col gap-1`}>
      <h2 id="usage-alerts-title" className="m-0 mb-1.5 text-[17px] font-semibold">
        When you get close
      </h2>
      {settings.isError ? (
        <p role="alert" className="m-0 text-[13px] text-[#B91C1C]">
          {requestErrorMessage(settings.error, "Your email settings couldn't be loaded.")}
        </p>
      ) : null}
      {viewOnly ? (
        <p className="m-0 mb-1.5 text-[12px] text-[#4B5563]" data-testid="usage-alerts-view-only">
          {VIEW_ONLY_TITLE}
        </p>
      ) : null}
      {RULES.map((rule) => {
        const on = current?.[rule.key] ?? false;
        return (
          <div key={rule.key} className="flex items-center justify-between gap-3 border-t border-[#F1F4F8] py-2.5">
            <span>
              <b className="text-[13px] font-medium">{rule.label}</b>
              <span className="block text-[12px] text-[#4B5563]">{rule.help}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={rule.label}
              disabled={alertSwitchDisabled(current, save.isPending)}
              title={viewOnly ? VIEW_ONLY_TITLE : undefined}
              onClick={() => current && save.mutate({ emailAt80: current.emailAt80, emailWhenOver: current.emailWhenOver, [rule.key]: !on })}
              className={cn(
                "flex h-7 w-12 flex-none cursor-pointer rounded-full border-0 p-[3px] disabled:cursor-default",
                on ? "justify-end bg-[#F59E0B]" : "justify-start bg-[#CBD5E1]",
                FOCUS,
              )}
              data-testid={rule.testId}
            >
              <span className="block h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)]" />
            </button>
          </div>
        );
      })}
    </section>
  );
}
