import { COMMUNITY_CAPTION_MAX, COMMUNITY_HOOK_MAX, COMMUNITY_WHO_FOR } from "@shared/community/community-feed.contract";
import type { QuoteFormVariant } from "@/features/quote/types/quote-form.types";
import type { QuoteSectionDef, QuoteSectionKey } from "@/features/quote/lib/quote-form-sections";

/** The most photos a Community deal can carry (the server's limit). */
export const DEAL_FINDER_MAX_IMAGES = 10;

// Longest hook and caption a Community card carries (the server's limits) and the "Who it's for" values come from shared/.
export { COMMUNITY_CAPTION_MAX, COMMUNITY_HOOK_MAX };

/** Suggestions offered for the hook (any text up to the limit is allowed). */
export const COMMUNITY_HOOK_SUGGESTIONS = ["Price drop", "Just added", "Limited rooms", "Great value", "Last few left", "Low deposit", "Hot deal"] as const;

/** "Who it's for" choices, in the order the filter panel lists them. */
export const COMMUNITY_WHO_FOR_OPTIONS = COMMUNITY_WHO_FOR;

export interface QuoteFormVariantRules {
  /** Behaves as a social post (no client, "Not for social" off the table, flight dates derived on open). */
  socialPost: boolean;
  /** Side-menu sections that are not offered at all. */
  hiddenSections: ReadonlySet<QuoteSectionKey>;
  /** Costings reduced to the total price. */
  priceOnlyCostings: boolean;
  showLeadSource: boolean;
  showProfitFooter: boolean;
  showFooterChecks: boolean;
  /** The pre / post cruise hotel nights, which only feed the hidden extras. */
  showCruiseStay: boolean;
  /** Most photos the form may hold; null = no limit. */
  maxImages: number | null;
  /** An Import Deal adds to the saved photos instead of replacing them. */
  keepSavedImagesOnImport: boolean;
}

const NO_HIDDEN: ReadonlySet<QuoteSectionKey> = new Set<QuoteSectionKey>();
const DEAL_FINDER_HIDDEN: ReadonlySet<QuoteSectionKey> = new Set<QuoteSectionKey>(["extras", "tags"]);

/** What the quote form shows for a variant. "quote" is every staff form and changes nothing. */
export function quoteFormVariantRules(variant: QuoteFormVariant | undefined, socialPost: boolean): QuoteFormVariantRules {
  if (variant === "deal-finder") {
    return {
      socialPost: true,
      hiddenSections: DEAL_FINDER_HIDDEN,
      priceOnlyCostings: true,
      showLeadSource: false,
      showProfitFooter: false,
      showFooterChecks: false,
      showCruiseStay: false,
      maxImages: DEAL_FINDER_MAX_IMAGES,
      keepSavedImagesOnImport: true,
    };
  }
  return {
    socialPost,
    hiddenSections: NO_HIDDEN,
    priceOnlyCostings: false,
    showLeadSource: true,
    showProfitFooter: true,
    showFooterChecks: true,
    showCruiseStay: true,
    maxImages: null,
    keepSavedImagesOnImport: false,
  };
}

export function withoutHiddenSections<T extends Pick<QuoteSectionDef, "key">>(sections: T[], hidden: ReadonlySet<QuoteSectionKey>): T[] {
  return hidden.size === 0 ? sections : sections.filter((s) => !hidden.has(s.key));
}

/**
 * Keeps imported photo URLs within the limit, counting the photos already in the form. The first ones win.
 * `dropped` is how many were left out (always 0 with no limit).
 */
export function capImportedUrls(urls: string[], alreadyHeld: number, max: number | null): { urls: string[]; dropped: number } {
  if (max === null) return { urls, dropped: 0 };
  const room = Math.max(0, max - alreadyHeld);
  return { urls: urls.slice(0, room), dropped: Math.max(0, urls.length - room) };
}

export function overImageLimit(count: number, max: number | null): boolean {
  return max !== null && count > max;
}

export function imageLimitNote(max: number): string {
  return `Only the first ${max} photos were kept.`;
}
