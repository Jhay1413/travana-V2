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
const DIVIDER_STYLE: CSSProperties = { color: "rgba(255,255,255,0.35)" };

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
        <div className="wrap mh" style={{ display: "flex", alignItems: "center", minHeight: "76px" }}>
          <MarketingLink
            href={MARKETING_LINKS.home}
            data-testid="marketing-logo"
            style={{ display: "flex", alignItems: "center", gap: "12px", textDecoration: "none", color: "#FFFFFF" }}
          >
            <img src={MARKETING_LOGO_SRC} alt="" style={{ height: "30px", width: "auto" }} />
            <span style={{ fontFamily: "Montserrat, sans-serif", fontWeight: 700, letterSpacing: "0.28em", fontSize: "16px" }}>TRAVANA</span>
          </MarketingLink>
          <nav aria-label="Main" className="mh-nav" style={{ display: "flex", alignItems: "center", gap: "2px" }}>
            {/*
              The design's two groups, reworded on request (30 Nov): "THE HUB: Agents | Tour Operators" and
              "PLATFORM FOR: Agencies | Agents". The Hub links open the Hub's own site; the Platform "Agents" link
              stays on this site. Pricing sits beside the groups.
            */}
            <span className="mh-group" style={GROUP_STYLE}>
              <span className="mh-label" style={{ ...GROUP_LABEL_STYLE, color: "#F2A766" }}>THE HUB:</span>
              <MarketingLink className="nl" href={MARKETING_LINKS.hubAgents} data-testid="marketing-nav-hub-agents">
                Agents
              </MarketingLink>
              <span aria-hidden="true" style={DIVIDER_STYLE}>
                |
              </span>
              <MarketingLink className="nl" href={MARKETING_LINKS.hubOperators} data-testid="marketing-nav-hub-operators">
                Tour Operators
              </MarketingLink>
            </span>
            <span className="mh-group" style={GROUP_STYLE}>
              <span className="mh-label" style={{ ...GROUP_LABEL_STYLE, color: "#7DD3FC" }}>PLATFORM FOR:</span>
              <MarketingLink
                className="nl"
                href={MARKETING_LINKS.platform}
                data-testid="marketing-nav-platform"
                {...(page === "platform" ? { "aria-current": "page" as const, style: ACTIVE_LINK_STYLE } : {})}
              >
                Agencies
              </MarketingLink>
              <span aria-hidden="true" style={DIVIDER_STYLE}>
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
              style={{ marginLeft: "4px", ...(page === "pricing" ? ACTIVE_LINK_STYLE : {}) }}
              {...(page === "pricing" ? { "aria-current": "page" as const } : {})}
            >
              Pricing
            </MarketingLink>
            <MarketingLink className="nl" href={MARKETING_LINKS.story}>
              Our story
            </MarketingLink>
          </nav>
          <div className="mh-actions" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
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
