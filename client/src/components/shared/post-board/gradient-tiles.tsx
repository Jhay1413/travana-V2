import { cn } from "@/lib/utils";
import { FOCUS } from "./classes";

export interface GradientTile<K extends string> {
  key: K;
  label: string;
  /** "12 posts" */
  countText: string;
  on: boolean;
  /** No posts and not picked: drawn faded. */
  faded: boolean;
  colours: [string, string];
  testId: string;
}

export interface GradientTilesProps<K extends string> {
  label: string;
  tiles: GradientTile<K>[];
  onPick: (key: K) => void;
}

/** The row of filter tiles, each with a coloured bar. Scrolls sideways when it does not fit. */
export function GradientTiles<K extends string>({ label, tiles, onPick }: GradientTilesProps<K>) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto pb-0.5">
      {tiles.map((tile) => (
        <button
          key={tile.key}
          type="button"
          aria-pressed={tile.on}
          onClick={() => onPick(tile.key)}
          className={cn(
            "flex-[1_0_128px] cursor-pointer rounded-[14px] bg-white px-3 py-2.5 text-left",
            FOCUS,
            tile.on ? "border-2 border-[#1F2D44] shadow-[0_0_0_3px_#E2E8F0]" : "border border-[#E3E8EF]",
            tile.faded && "opacity-50",
          )}
          data-testid={tile.testId}
        >
          <span className="mb-2 block h-1.5 rounded-full" style={{ background: `linear-gradient(90deg, ${tile.colours[0]}, ${tile.colours[1]})` }} />
          <span className="block whitespace-nowrap text-[13px] font-semibold text-[#1F2937]">{tile.label}</span>
          <span className="block text-[11px] text-[#4B5563]">{tile.countText}</span>
        </button>
      ))}
    </div>
  );
}
