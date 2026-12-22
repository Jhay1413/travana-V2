import type { OrgIsellSettingsRow } from "@shared/schema";
import type { IsellMode } from "@shared/isell-check/isell-settings.contract";
import type { RequestActor } from "../../utils/request-actor";

/** How iSell is read for one agency right now: the saved settings, or the default derived from its own Grok set-up. */
export interface ResolvedIsellSettings {
  mode: IsellMode;
  /** True when a Super Admin saved a mode (a settings row exists). */
  explicit: boolean;
  /** The agency has an unrevoked iSell token or an enabled routine (its own Grok Bot). */
  ownGrokSetUp: boolean;
  /** The saved row; null when none (the defaults of the settings contract then apply). */
  row: OrgIsellSettingsRow | null;
}

/** Who paused an agency: a Super Admin (a person) or the platform Grok Bot (its token). */
export type PauseSource =
  | { kind: "admin"; actor: RequestActor }
  | { kind: "bot"; tokenId: string }
  // Travana's own iSell reader found the problem (a failed Test login or a check); `userId` is the person who pressed the button, if any.
  | { kind: "reader"; userId: string | null };

/** What a Super Admin may change besides the mode and the connection state. Unknown keys are refused by the validator. */
export interface IsellSettingsUpdate {
  vaultLabel?: string | null;
  dailyCap?: number;
}
