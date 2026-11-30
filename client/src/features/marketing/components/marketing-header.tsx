import type { CSSProperties } from "react";
import { MARKETING_LINKS, MARKETING_LOGO_SRC } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

/** Which page the header is on: it marks that link as current and picks the buttons the design shows there. */
export type MarketingPage = "home" | "platform" | "pricing" | "login";

const ACTIVE_LINK_STYLE: CSSProperties = { color: "#FFFFFF", fontWeight: 700, boxShadow: "inset 0 -3px 0 #0EA5E9" };
const GROUP_STYLE: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "2px",
  padding: "4px",
  borderRadius: "12px",
  background: "rgba(255,255,255,0.06)",
};
const GROUP_LABEL_STYLE: CSSProperties = { fontSize: "11px", fontWeight: 800, letterSpacing: "0.14em", padding: "0 8px" };

function HeaderButtons({ page }: { page: MarketingPage }) {
  if (page === "home") {
    return (
      <>
        <MarketingLink className="bg" href={MARKETING_LINKS.bookDemo} style={{ minHeight: "44px" }}>
          Book a demo
        </MarketingLink>
        <MarketingLink className="bo" href={MARKETING_LINKS.joinHub} style={{ minHeight: "44px" }}>
          Join The Hub free
        </MarketingLink>
      </>
    );
  }
  if (page === "platform") {
    return (
      <>
        <MarketingLink className="bg" href={MARKETING_LINKS.bookDemo} style={{ minHeight: "44px" }}>
          Book a demo
        </MarketingLink>
        <MarketingLink className="bo" href={MARKETING_LINKS.pricing} style={{ minHeight: "44px" }}>
          See pricing
        </MarketingLink>
      </>
    );
  }
  return (
    <MarketingLink className="bo" href={MARKETING_LINKS.bookDemo} style={{ minHeight: "44px" }}>
      Book a demo
    </MarketingLink>
  );
}

/** The navy header shared by every marketing page (and the sign-in page). The design's "I'm a…" strip above it was removed on request (29 Nov). */
export function MarketingHeader({ page }: { page: MarketingPage }) {
  return (
    <>
      <header style={{ background: "#012C5F", color: "#FFFFFF", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <div className="wrap" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 20px", minHeight: "76px" }}>
          <MarketingLink
            href={MARKETING_LINKS.home}
            data-testid="marketing-logo"
            style={{ display: "flex", alignItems: "center", gap: "12px", textDecoration: "none", color: "#FFFFFF" }}
          >
            <img src={MARKETING_LOGO_SRC} alt="" style={{ height: "30px", width: "auto" }} />
            <span style={{ fontFamily: "Montserrat, sans-serif", fontWeight: 700, letterSpacing: "0.28em", fontSize: "16px" }}>TRAVANA</span>
          </MarketingLink>
          <nav aria-label="Main" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px", flex: "1 1 420px" }}>
            {/*
              The design's "THE HUB · For agents · For tour operators" group was removed on request (29 Nov), and its
              "PLATFORM · For agencies · Pricing" group became "PLATFORM FOR: Agencies | Agents" (30 Nov). Pricing sits beside it.
            */}
            <span style={GROUP_STYLE}>
              <span style={{ ...GROUP_LABEL_STYLE, color: "#7DD3FC" }}>PLATFORM FOR:</span>
              <MarketingLink
                className="nl"
                href={MARKETING_LINKS.platform}
                data-testid="marketing-nav-platform"
                {...(page === "platform" ? { "aria-current": "page" as const, style: ACTIVE_LINK_STYLE } : {})}
              >
                Agencies
              </MarketingLink>
              <span aria-hidden="true" style={{ color: "rgba(255,255,255,0.35)" }}>
                |
              </span>
              <MarketingLink className="nl" href={MARKETING_LINKS.agentsSection} data-testid="marketing-nav-agents">
                Agents
              </MarketingLink>
            </span>
            <MarketingLink
              className="nl"
              href={MARKETING_LINKS.pricing}
              data-testid="marketing-nav-pricing"
              style={{ marginLeft: "8px", ...(page === "pricing" ? ACTIVE_LINK_STYLE : {}) }}
              {...(page === "pricing" ? { "aria-current": "page" as const } : {})}
            >
              Pricing
            </MarketingLink>
            <MarketingLink className="nl" href={MARKETING_LINKS.story}>
              Our story
            </MarketingLink>
          </nav>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
            <MarketingLink className="nl" href={MARKETING_LINKS.login} data-testid="marketing-nav-login">
              Log in
            </MarketingLink>
            <HeaderButtons page={page} />
          </div>
        </div>
      </header>
    </>
  );
}
