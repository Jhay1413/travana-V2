import type { CSSProperties } from "react";

interface CheckIconProps {
  size: number;
  stroke: string;
  strokeWidth: number;
  style?: CSSProperties;
}

/** The design's tick mark. */
export function CheckIcon({ size, stroke, strokeWidth, style }: CheckIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={strokeWidth} aria-hidden="true" style={style}>
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}
