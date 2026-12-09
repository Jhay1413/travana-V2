import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TeamStatus } from "../../types";
import { STATUS_DOT, STATUS_WORD, initialsOf } from "../../lib/team-rows";
import { ALSO_SELLS, ROLE_INFO, isPageRole, roleName } from "../../lib/team-roles";

export const FOCUS = "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]";
export const CARD = "rounded-[20px] border border-[#E3E8EF] bg-white p-[22px]";

const AVATAR_COLORS = ["#2D4262", "#B45309", "#047857", "#1D4ED8", "#7C3AED", "#BE185D", "#0E7490", "#4B5563"];

export function Avatar({ name, index, size }: { name: string; index: number; size: number }) {
  return (
    <span
      aria-hidden="true"
      className="grid flex-none place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: Math.round(size / 2.8), background: AVATAR_COLORS[index % AVATAR_COLORS.length] }}
    >
      {initialsOf(name)}
    </span>
  );
}

const PILL = "inline-block rounded-full px-[10px] py-1 text-[12px] font-semibold";

function pillStyle(bg: string, fg: string, border?: string): CSSProperties {
  return { background: bg, color: fg, ...(border ? { border: `1px solid ${border}` } : {}) };
}

/** The primary role pill, then neutral pills for any extra role ("Also sells" for an owner or manager who sells). */
export function RolePills({ roles, testId }: { roles: string[]; testId: string }) {
  const [primary, ...rest] = roles;
  const info = isPageRole(primary) ? ROLE_INFO[primary] : ROLE_INFO.agent;
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid={testId}>
      <span className={PILL} style={pillStyle(info.bg, info.fg, info.border)}>
        {roleName(primary)}
      </span>
      {rest.map((r) => {
        const sells = r === "agent" && (primary === "org_admin" || primary === "branch_manager");
        return sells ? (
          <span key={r} className={PILL} style={pillStyle(ALSO_SELLS.bg, ALSO_SELLS.fg, ALSO_SELLS.border)}>
            {ALSO_SELLS.name}
          </span>
        ) : (
          <span key={r} className={PILL} style={pillStyle("#fff", "#4B5563", "#CBD5E1")}>
            {roleName(r)}
          </span>
        );
      })}
    </span>
  );
}

export function StatusMark({ status, testId }: { status: TeamStatus; testId?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]" data-testid={testId} data-status={status}>
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: STATUS_DOT[status] }} />
      {STATUS_WORD[status]}
    </span>
  );
}

/** One button of a segmented group (filters, role control). */
export function SegButton({
  on,
  disabled = false,
  onClick,
  testId,
  title,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "min-h-[40px] rounded-[10px] border-0 px-[14px] text-[13px] font-semibold",
        FOCUS,
        disabled ? "cursor-not-allowed" : "cursor-pointer",
        on ? "bg-white text-[#1F2D44] shadow-[0_1px_3px_rgba(15,27,46,.15)]" : "bg-transparent text-[#4B5563]",
        disabled && !on && "opacity-60",
      )}
    >
      {children}
    </button>
  );
}

export const SEG_GROUP = "flex flex-wrap gap-1 rounded-xl bg-[#F1F4F8] p-1";

/** A pill-shaped choice (role and works-from chips). */
export function Chip({
  on,
  disabled = false,
  onClick,
  testId,
  title,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "min-h-[40px] rounded-full border px-[14px] text-[13px] font-semibold",
        FOCUS,
        disabled ? "cursor-not-allowed" : "cursor-pointer",
        on ? "border-[#1F2D44] bg-[#1F2D44] text-white" : "border-[#CBD5E1] bg-white text-[#1F2937]",
        disabled && !on && "opacity-60",
      )}
    >
      {children}
    </button>
  );
}

/** The ticked amber box or the empty box. Not a button: permissions are read-only. */
export function PermissionBox({ allowed, size, label, testId }: { allowed: boolean; size: number; label: string; testId: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      data-testid={testId}
      data-allowed={allowed ? "true" : "false"}
      className={cn(
        "grid flex-none cursor-default place-items-center rounded-xl border text-[#B45309]",
        allowed ? "border-[#FCD34D] bg-[#FEF3C7]" : "border-[#E3E8EF] bg-white",
      )}
      style={{ width: size, height: size }}
    >
      {allowed && (
        <svg aria-hidden="true" width={size > 30 ? 16 : 14} height={size > 30 ? 16 : 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12 5 5 9-10" />
        </svg>
      )}
    </span>
  );
}
