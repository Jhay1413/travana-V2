import type { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import type { MemberTag } from "../../lib/team-sales-model";

/** White rounded card used by the money-first sections. */
export const SECTION_CARD = "min-w-0 rounded-[20px] border border-social-border bg-card p-4 xl:p-[22px]";

export function SectionHead({ id, title, sub, right }: { id: string; title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className="text-[15px] font-semibold xl:text-[17px]">
          {title}
        </h2>
        {sub && <p className="mt-0.5 text-[12px] text-social-muted xl:text-[14px]">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

interface SwitchItem<T extends string> {
  value: T;
  label: string;
}

/** Boxed segmented switch built from aria-pressed buttons (metric and period). */
export function PressSwitch<T extends string>({
  label,
  value,
  items,
  onChange,
  testId,
}: {
  label: string;
  value: T;
  items: Array<SwitchItem<T>>;
  onChange: (value: T) => void;
  testId: string;
}) {
  return (
    <div role="group" aria-label={label} data-testid={testId} className="flex gap-1 rounded-xl bg-status-draft-bg p-1">
      {items.map((i) => {
        const on = i.value === value;
        return (
          <button
            key={i.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(i.value)}
            data-testid={`${testId}-${i.value}`}
            className={cn(
              "h-8 rounded-[9px] px-3 text-[12px] font-semibold xl:text-[13px]",
              on ? "bg-card text-social-orange-text shadow-[0_1px_2px_rgba(15,23,42,.12)]" : "text-social-muted",
            )}
          >
            {i.label}
          </button>
        );
      })}
    </div>
  );
}

/** Round chips (view filter and shop picker). */
export function ChipGroup<T extends string>({
  label,
  value,
  items,
  onChange,
  testId,
}: {
  label: string;
  value: T | null;
  items: Array<SwitchItem<T>>;
  onChange: (value: T) => void;
  testId: string;
}) {
  return (
    <div role="group" aria-label={label} data-testid={testId} className="flex flex-wrap gap-1.5">
      {items.map((i) => {
        const on = i.value === value;
        return (
          <button
            key={i.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(i.value)}
            data-testid={`${testId}-${i.value}`}
            className={cn(
              "h-9 rounded-full border px-3.5 text-[12px] font-semibold xl:text-[13px]",
              on ? "border-social-navy bg-social-navy text-white" : "border-social-border bg-card text-foreground/80",
            )}
          >
            {i.label}
          </button>
        );
      })}
    </div>
  );
}

/** Member name with the shop / Homeworker tag pill. */
export function MemberName({ name, tag, href }: { name: string; tag: MemberTag | null; href?: string }) {
  return (
    <>
      {href ? (
        <Link href={href} className="font-semibold text-inherit hover:underline">
          {name}
        </Link>
      ) : (
        <b className="font-semibold">{name}</b>
      )}
      {tag && (
        <span
          className={cn(
            "ml-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold",
            tag.kind === "home"
              ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
              : "bg-status-draft-bg text-social-navy",
          )}
        >
          {tag.label}
        </span>
      )}
    </>
  );
}

export const TH = "px-2.5 py-2 text-[12px] font-medium text-social-muted";
export const TD = "border-t border-social-border px-2.5 py-3";
