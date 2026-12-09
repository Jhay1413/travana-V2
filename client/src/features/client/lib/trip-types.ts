export type TripTone = "out" | "transfer" | "hotel" | "return" | "extra" | "cruise" | "lodge" | "stay";

/** Icon key; the component maps it to a lucide icon. */
export type TripIcon =
  | "plane"
  | "plane-return"
  | "bus"
  | "hotel"
  | "anchor"
  | "paw"
  | "transfer"
  | "car"
  | "ticket"
  | "coffee"
  | "parking"
  | "bed"
  | "moon"
  | "log-out";

export interface TripStop {
  id: string;
  kind: string;
  tone: TripTone;
  icon: TripIcon;
  /** Small uppercase label, e.g. "Outbound flight". */
  label: string;
  title: string;
  /** Detail lines under the title. */
  lines: string[];
  /** Small pills (room type, board, cabin). */
  pills: string[];
  /** Flight times, drawn as "09:15 --- 12:40". */
  route?: { depart: string; arrive: string };
  /** Flight stops only: airport names and times, drawn as two rows ("from  depart" / "to  arrive"). */
  from?: string;
  to?: string;
  departTime?: string;
  arriveTime?: string;
  /** The flight arrives on a later day than it departs. */
  landsNextDay?: boolean;
  sortKey: string;
}
