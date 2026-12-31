import { SOCIAL_KEYS, displayName, type PortalBranding } from "../api/portal-branding";
import { AgencyMark } from "./brand";

const SOCIAL_LABELS: Record<(typeof SOCIAL_KEYS)[number], string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  reviews: "Reviews",
};

const LEGAL_LINKS = [
  { key: "termsUrl", testId: "terms", label: "Terms" },
  { key: "privacyUrl", testId: "privacy", label: "Privacy" },
  { key: "bookingConditionsUrl", testId: "booking", label: "Booking conditions" },
] as const;

const LINK_ROW = "flex flex-wrap justify-center gap-x-[22px] gap-y-1 text-[11px] uppercase tracking-[0.2em]";

/**
 * The reference footer: navy-deep, centred column, the logo (white), rows of 11px caps links (the agency's phone and
 * email, its social pages and legal links) and lines of company details. Everything comes from the agency's own data;
 * fields it has not entered are simply left out.
 */
export function PortalFooter({
  branding,
  smallPrint,
  showUrgentContacts = true,
}: {
  branding: PortalBranding;
  /** The agency's wording under a public quote. */
  smallPrint?: string | null;
  /** False where the page already shows the emergency number and complaints email itself. */
  showUrgentContacts?: boolean;
}) {
  const licences = [
    branding.atol ? `ATOL ${stripPrefix(branding.atol, "ATOL")}` : null,
    branding.abta ? `ABTA ${stripPrefix(branding.abta, "ABTA")}` : null,
    branding.iata ? `IATA ${stripPrefix(branding.iata, "IATA")}` : null,
  ].filter((v): v is string => v !== null);
  const details = [branding.name, branding.address, ...licences].filter((v): v is string => !!v);
  const registered = [branding.registeredName, branding.companyNumber ? `Company number ${branding.companyNumber}` : null].filter((v): v is string => !!v);
  const socials = SOCIAL_KEYS.flatMap((key) => {
    const url = branding.social[key];
    return url ? [{ key, url }] : [];
  });
  const legal = LEGAL_LINKS.flatMap((link) => {
    const url = branding.legal[link.key];
    return url ? [{ ...link, url }] : [];
  });
  const emergency = showUrgentContacts ? branding.emergencyPhone : undefined;
  const complaints = showUrgentContacts ? branding.complaintsEmail : undefined;
  return (
    <footer className="portal-bg-navy-deep flex flex-col items-center gap-[22px] px-7 pb-12 pt-14 text-center text-xs leading-[1.7] text-white/60" data-testid="portal-footer">
      {branding.logoDarkUrl ? (
        // Drawn for dark backgrounds, so it is shown as it is (not turned white).
        <img src={branding.logoDarkUrl} alt={displayName(branding)} className="block h-auto max-h-12 w-[150px] object-contain" data-testid="portal-agency-logo" />
      ) : (
        <AgencyMark branding={branding} tone="dark" variant="wordmark" />
      )}
      {(branding.phone || branding.email) && (
        <div className={LINK_ROW}>
          {branding.phone && (
            <a href={`tel:${branding.phone.replace(/[^\d+]/g, "")}`} className="text-white no-underline">
              {branding.phone}
            </a>
          )}
          {branding.email && (
            <a href={`mailto:${branding.email}`} className="text-white no-underline [overflow-wrap:anywhere]">
              {branding.email}
            </a>
          )}
        </div>
      )}
      {(emergency || complaints) && (
        <div className="flex flex-col items-center gap-1">
          {emergency && (
            <p data-testid="portal-emergency-phone">
              Out of hours emergencies:{" "}
              <a href={`tel:${emergency.replace(/[^\d+]/g, "")}`} className="text-white underline underline-offset-4">
                {emergency}
              </a>
            </p>
          )}
          {complaints && (
            <p className="[overflow-wrap:anywhere]" data-testid="portal-complaints-email">
              Complaints:{" "}
              <a href={`mailto:${complaints}`} className="text-white underline underline-offset-4">
                {complaints}
              </a>
            </p>
          )}
        </div>
      )}
      {socials.length > 0 && (
        <div className={LINK_ROW}>
          {socials.map((s) => (
            <a key={s.key} href={s.url} target="_blank" rel="noopener noreferrer" className="text-white no-underline" data-testid={`portal-footer-social-${s.key}`}>
              {SOCIAL_LABELS[s.key]}
            </a>
          ))}
        </div>
      )}
      {legal.length > 0 && (
        <div className={LINK_ROW}>
          {legal.map((l) => (
            <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" className="text-white no-underline" data-testid={`portal-footer-legal-${l.testId}`}>
              {l.label}
            </a>
          ))}
        </div>
      )}
      {details.length > 0 && <p className="max-w-full [overflow-wrap:anywhere]">{details.join(" · ")}</p>}
      {registered.length > 0 && <p className="max-w-full [overflow-wrap:anywhere]">{registered.join(" · ")}</p>}
      {smallPrint && (
        <p className="max-w-xl whitespace-pre-line [overflow-wrap:anywhere]" data-testid="quote-footer-text">
          {smallPrint}
        </p>
      )}
    </footer>
  );
}

/** "ATOL 1234" typed in full is shown once, not as "ATOL ATOL 1234". */
export function stripPrefix(value: string, prefix: string): string {
  const trimmed = value.trim();
  return trimmed.toUpperCase().startsWith(prefix) ? trimmed.slice(prefix.length).trim() || trimmed : trimmed;
}
