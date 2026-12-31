/** What people type for a social account ("@name", "facebook.com/name") as the https link that is stored. */

export type SocialNetwork = "facebook" | "instagram" | "tiktok" | "youtube" | "linkedin" | "reviews";

const HANDLE_BASE: Record<Exclude<SocialNetwork, "reviews">, string> = {
  facebook: "https://www.facebook.com/",
  instagram: "https://www.instagram.com/",
  tiktok: "https://www.tiktok.com/@",
  youtube: "https://www.youtube.com/@",
  linkedin: "https://www.linkedin.com/company/",
};

/** "www.x.com", "x.com/page", or the network's own domain on its own. */
const WEB_ADDRESS = /^(www\.[^\s/]+\.[^\s/]+(\/\S*)?|[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*|(facebook|instagram|tiktok|youtube|linkedin)\.com)$/i;
/** A review page is always an address, so any domain counts. */
const BARE_DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;
const HANDLE = /^@?[\w.-]+$/;

/** Text that is neither a link nor a handle comes back as typed, for the save check to reject. */
export function toSocialUrl(network: SocialNetwork, input: string): string {
  const value = input.trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value.replace(/^https?:\/\//i, "https://");
  if ((network === "reviews" ? BARE_DOMAIN : WEB_ADDRESS).test(value)) return `https://${value}`;
  if (network !== "reviews" && HANDLE.test(value)) return `${HANDLE_BASE[network]}${value.replace(/^@/, "")}`;
  return value;
}
