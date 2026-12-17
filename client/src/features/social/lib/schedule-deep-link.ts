/** Query parameter that opens a post's editor (where it is scheduled) as soon as the Social Posts board loads. */
export const SCHEDULE_DEEP_LINK_PARAM = "schedule";

/** Link to the Social Posts board with the given post's editor open. */
export function scheduleDeepLink(postId: string): string {
  return `/social-posts?${SCHEDULE_DEEP_LINK_PARAM}=${encodeURIComponent(postId)}`;
}

/** Query parameter that opens a social QUOTE's editor (the quote made by "Add to social posts"). */
export const SCHEDULE_QUOTE_DEEP_LINK_PARAM = "scheduleQuote";

/** Link to the Social Posts board with the given social quote's editor open. */
export function scheduleQuoteDeepLink(quoteId: string): string {
  return `/social-posts?${SCHEDULE_QUOTE_DEEP_LINK_PARAM}=${encodeURIComponent(quoteId)}`;
}

/** Quote id from a location search string ("?scheduleQuote=abc"), or null when missing or blank. */
export function parseScheduleQuoteDeepLink(search: string): string | null {
  const value = new URLSearchParams(search).get(SCHEDULE_QUOTE_DEEP_LINK_PARAM)?.trim();
  return value ? value : null;
}

/** The search string with the deep-link parameters removed, other parameters kept ("" when nothing is left, else "?a=b"). */
export function withoutScheduleParam(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(SCHEDULE_DEEP_LINK_PARAM);
  params.delete(SCHEDULE_QUOTE_DEEP_LINK_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/** Post id from a location search string ("?schedule=abc"), or null when missing or blank. */
export function parseScheduleDeepLink(search: string): string | null {
  const value = new URLSearchParams(search).get(SCHEDULE_DEEP_LINK_PARAM)?.trim();
  return value ? value : null;
}
