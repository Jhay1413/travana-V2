import type { ReactNode } from "react";
import type { HeroTile, TileTone } from "../lib/hero-tiles";

interface HeroProps {
  /** Exactly four, from buildHeroTiles(overview). */
  tiles: readonly HeroTile[];
  /** Small line under the intro text, for example "We couldn't load these numbers." Optional. */
  notice?: ReactNode;
}

const VALUE_COLOUR: Record<TileTone, string> = { amber: "#FDE68A", good: "#6EE7B7", bad: "#FCA5A5", plain: "#FFFFFF" };
const BORDER_COLOUR: Record<TileTone, string> = {
  amber: "rgba(251,191,36,.4)",
  good: "rgba(255,255,255,.12)",
  bad: "rgba(255,255,255,.12)",
  plain: "rgba(255,255,255,.12)",
};

/** Dark intro panel with four number tiles. */
export function Hero({ tiles, notice }: HeroProps) {
  return (
    <section
      aria-labelledby="mc-title"
      className="rounded-[24px] px-5 py-6 text-white md:px-8 md:py-7"
      style={{
        background:
          "radial-gradient(800px 320px at 90% -20%, rgba(251,191,36,.3), transparent 60%), linear-gradient(135deg, #0F1B2E 0%, #1F2D44 55%, #2D4262 100%)",
      }}
    >
      <div className="text-[12px] font-semibold tracking-[.16em] text-[#FBBF24]">MESSAGES</div>
      <h1 id="mc-title" className="m-0 mt-1.5 text-[24px] font-semibold xl:text-[30px]" data-testid="text-messages-title">
        Every message your clients get, in one place
      </h1>
      <p className="m-0 mt-1.5 max-w-[660px] leading-[1.6] text-[#CBD5E1]">
        Write WhatsApp templates and get them approved by Meta, set the message that goes with each quote, keep ready-made updates for
        your team, and choose what sends on its own.
      </p>
      {notice ? (
        <div role="status" className="mt-2 text-[13px] text-[#FDE68A]">
          {notice}
        </div>
      ) : null}
      <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-[16px] border bg-white/[.07] p-[18px]"
            style={{ borderColor: BORDER_COLOUR[tile.tone] }}
          >
            <div className="text-[13px] text-[#CBD5E1]">{tile.label}</div>
            <div className="mt-1 whitespace-nowrap text-[26px] font-bold" style={{ color: VALUE_COLOUR[tile.tone] }}>
              {tile.value}
            </div>
            <div className="mt-0.5 min-h-[18px] text-[12px] text-[#CBD5E1]">{tile.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
