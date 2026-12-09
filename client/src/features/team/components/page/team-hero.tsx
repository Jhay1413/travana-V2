import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SeatUsage } from "@/features/organization/api/organization.api";
import { buildKpis, type KpiTone } from "../../lib/team-kpis";
import { pendingNote, seatPercent, seatsFull, seatsLabel } from "../../lib/seat-math";
import { longDate } from "../../lib/team-time";
import type { TeamOverview, TeamRow } from "../../types";
import { FOCUS } from "./team-bits";

const HERO_BG =
  "radial-gradient(800px 320px at 90% -20%, rgba(251,191,36,.3), transparent 60%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)";

const TONE_COLOR: Record<KpiTone, string> = { gold: "text-[#FDE68A]", white: "text-white", good: "text-[#6EE7B7]", bad: "text-[#FCA5A5]" };

interface TeamHeroProps {
  rows: TeamRow[];
  overview: TeamOverview | undefined;
  seats: SeatUsage | undefined;
  loading: boolean;
  inviteOpen: boolean;
  onToggleInvite: () => void;
  onUpload: () => void;
  uploadDisabled: boolean;
  now: Date;
}

export function TeamHero({ rows, overview, seats, loading, inviteOpen, onToggleInvite, onUpload, uploadDisabled, now }: TeamHeroProps) {
  const kpis = buildKpis(rows, overview);
  const full = seats ? seatsFull(seats) : false;
  const note = seats ? pendingNote(seats.pendingInvites) : null;

  return (
    <section aria-labelledby="tr" className="rounded-[24px] px-5 py-6 text-white md:px-8 md:py-7" style={{ background: HERO_BG }} data-testid="team-hero">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[12px] font-semibold tracking-[.16em] text-[#FBBF24]">TEAMS &amp; ROLES</div>
          <h1 id="tr" className="mt-1.5 text-[24px] font-semibold md:text-[30px]" data-testid="team-title">
            Your team, their roles and what they can see
          </h1>
          <p className="mt-1.5 max-w-[620px] leading-[1.6] text-[#CBD5E1]" data-testid="team-intro">
            Add people, choose where they work and control what each role can do. As at {longDate(now)}.
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <button
            type="button"
            onClick={onToggleInvite}
            aria-expanded={inviteOpen}
            data-testid="team-invite-button"
            className={cn("inline-flex h-12 cursor-pointer items-center gap-2 rounded-xl border-0 bg-[#F59E0B] px-[22px] text-[15px] font-bold text-[#1F2D44]", FOCUS)}
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Invite team member
          </button>
          <button
            type="button"
            onClick={onUpload}
            disabled={uploadDisabled}
            data-testid="team-upload-button"
            className={cn("cursor-pointer self-end border-0 bg-transparent p-0 text-[13px] font-semibold text-[#FDE68A] underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50", FOCUS)}
          >
            Upload spreadsheet
          </button>
        </div>
      </div>

      {loading ? (
        <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 min-[1101px]:grid-cols-4" data-testid="team-kpis-loading">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[104px] rounded-2xl bg-white/10" />
          ))}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 min-[1101px]:grid-cols-4" data-testid="team-kpis">
          {kpis.map((k, i) => (
            <div
              key={k.key}
              className={cn("rounded-2xl border bg-white/[.07] p-[18px]", i === 0 ? "border-[rgba(251,191,36,.4)]" : "border-white/[.12]")}
              data-testid={`team-kpi-${k.key}`}
            >
              <div className="text-[13px] text-[#CBD5E1]" data-testid={`team-kpi-${k.key}-label`}>
                {k.label}
              </div>
              <div className={cn("mt-1 text-[26px] font-bold", TONE_COLOR[k.tone])} data-testid={`team-kpi-${k.key}-value`}>
                {k.value}
              </div>
              <div className="mt-0.5 text-[12px] text-[#CBD5E1]" data-testid={`team-kpi-${k.key}-sub`}>
                {k.sub}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-[#CBD5E1]" data-testid="team-seats">
        <span className="font-semibold text-white">Seats used</span>
        <span data-testid="team-seats-value">{seats ? seatsLabel(seats.used, seats.limit) : "–"}</span>
        {seats && (
          <span
            className="h-2 w-40 overflow-hidden rounded-full bg-white/15"
            role="progressbar"
            aria-label="Seats used"
            aria-valuenow={seats.used}
            aria-valuemin={0}
            aria-valuemax={seats.limit ?? undefined}
          >
            <span
              className={cn("block h-full rounded-full", full ? "bg-[#FCA5A5]" : "bg-[#F59E0B]")}
              style={{ width: `${seatPercent(seats.used, seats.limit)}%` }}
            />
          </span>
        )}
        {seats && (full || seats.limit === null || note) && (
          <span data-testid="team-seats-note">
            {full ? "All seats are in use. " : seats.limit === null ? "Unlimited seats. " : ""}
            {note}
          </span>
        )}
      </div>
    </section>
  );
}
