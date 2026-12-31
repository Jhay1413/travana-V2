import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { avatarColour, initials } from "./format";

/** The white rounded shell of a card. */
export function CardShell({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-[18px] border border-[#E3E8EF] bg-white text-[#1F2937]" data-testid={testId}>
      {children}
    </article>
  );
}

export interface CardArtProps {
  style: CSSProperties;
  /** Makes the art clickable; `testId` is set with it. */
  onClick?: () => void;
  testId?: string;
  children: ReactNode;
}

/** The 150px art at the top of a card. */
export function CardArt({ style, onClick, testId, children }: CardArtProps) {
  return (
    <div
      className={cn("relative box-border flex h-[150px] flex-col justify-between p-3 text-white", onClick && "cursor-pointer")}
      style={style}
      {...(onClick ? { onClick, "data-testid": testId } : {})}
    >
      {children}
    </div>
  );
}

/** The white price box in the art's bottom-right corner. "from" and "per person" only for a per-person price. */
export function ArtPrice({ amount, perPerson, testId }: { amount: string; perPerson: boolean; testId: string }) {
  return (
    <span className="absolute bottom-3 right-3 rounded-xl bg-white px-2.5 py-1.5 text-right leading-[1.1] text-[#1F2937]">
      {perPerson && <span className="block text-[10px] text-[#4B5563]">from</span>}
      <b className="text-[18px] font-bold" data-testid={testId}>{amount}</b>
      {perPerson && <span className="block text-[10px] text-[#4B5563]">per person</span>}
    </span>
  );
}

/** Avatar with initials, the poster's name and a line under it. */
export function PosterRow({ name, line, testId }: { name: string; line: string; testId: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="grid h-[30px] w-[30px] flex-none place-items-center rounded-full text-[11px] font-semibold text-white"
        style={{ background: avatarColour(name) }}
      >
        {initials(name)}
      </span>
      <div className="min-w-0 text-[12px] leading-[1.3]">
        <b className="block truncate font-semibold" data-testid={testId}>{name}</b>
        <span className="block text-[#4B5563]">{line}</span>
      </div>
    </div>
  );
}

export function FactChips({ facts }: { facts: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {facts.map((fact, index) => (
        <span key={`${index}-${fact}`} className="rounded-lg bg-[#F1F4F8] px-2 py-[3px] text-[11px] text-[#374151]">
          {fact}
        </span>
      ))}
    </div>
  );
}

/** The buttons behind the thin divider at the bottom of a card. */
export function CardFooter({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex items-center gap-2 border-t border-[#F1F4F8] pt-2.5">{children}</div>;
}
