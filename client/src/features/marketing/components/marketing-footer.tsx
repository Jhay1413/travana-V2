import type { CSSProperties } from "react";
import { MARKETING_LINKS, MARKETING_LOGO_SRC } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

const FOOT_LINK_STYLE: CSSProperties = { color: "#C9D4E3", textDecoration: "none" };
const COLUMN_TITLE_STYLE: CSSProperties = { margin: "0 0 10px", fontWeight: 700, color: "#FFFFFF" };

/** The big footer on Home. */
function FullFooter() {
  return (
    <footer style={{ background: "#012C5F", color: "#C9D4E3", padding: "56px 0 32px", fontSize: "14px" }}>
      <div className="wrap">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "32px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <img src={MARKETING_LOGO_SRC} alt="Travana" style={{ height: "26px" }} />
              <span style={{ fontFamily: "Montserrat, sans-serif", fontWeight: 700, letterSpacing: "0.28em", color: "#FFFFFF" }}>TRAVANA</span>
            </div>
            <p style={{ margin: "12px 0 0", lineHeight: 1.6 }}>Work smarter. Sell faster. Profit more.</p>
          </div>
          <div>
            <p style={COLUMN_TITLE_STYLE}>The Hub</p>
            <p style={{ margin: "0 0 8px" }}>
              <MarketingLink href={MARKETING_LINKS.hubAgents} style={FOOT_LINK_STYLE}>
                For agents
              </MarketingLink>
            </p>
            <p style={{ margin: "0 0 8px" }}>
              <MarketingLink href={MARKETING_LINKS.hubOperators} style={FOOT_LINK_STYLE}>
                For tour operators
              </MarketingLink>
            </p>
            <p style={{ margin: 0 }}>
              <MarketingLink href={MARKETING_LINKS.joinHub} style={FOOT_LINK_STYLE}>
                Join free
              </MarketingLink>
            </p>
          </div>
          <div>
            <p style={COLUMN_TITLE_STYLE}>The Platform</p>
            <p style={{ margin: "0 0 8px" }}>
              <MarketingLink href={MARKETING_LINKS.platform} style={FOOT_LINK_STYLE}>
                Features
              </MarketingLink>
            </p>
            <p style={{ margin: "0 0 8px" }}>
              <MarketingLink href={MARKETING_LINKS.pricing} style={FOOT_LINK_STYLE}>
                Pricing
              </MarketingLink>
            </p>
            <p style={{ margin: 0 }}>
              <MarketingLink href={MARKETING_LINKS.bookDemo} style={FOOT_LINK_STYLE}>
                Book a demo
              </MarketingLink>
            </p>
          </div>
          <div>
            <p style={COLUMN_TITLE_STYLE}>Company</p>
            <p style={{ margin: "0 0 8px" }}>
              <MarketingLink href={MARKETING_LINKS.story} style={FOOT_LINK_STYLE}>
                Our story
              </MarketingLink>
            </p>
            <p style={{ margin: "0 0 8px" }}>
              <a href={MARKETING_LINKS.contact} style={FOOT_LINK_STYLE}>
                Contact
              </a>
            </p>
            <p style={{ margin: 0 }}>
              <a href={MARKETING_LINKS.privacy} style={FOOT_LINK_STYLE}>
                Privacy &amp; terms
              </a>
            </p>
          </div>
        </div>
        <p style={{ margin: "40px 0 0", paddingTop: "20px", borderTop: "1px solid rgba(255,255,255,0.12)", fontSize: "13px" }}>
          © 2026 Travana. [Company number and registered address]
        </p>
      </div>
    </footer>
  );
}

/** The one-line footer on Platform and Pricing. Its links keep the browser's underline, as in the design. */
function CompactFooter() {
  const linkStyle: CSSProperties = { color: "#C9D4E3" };
  return (
    <footer style={{ background: "#011C3E", color: "#C9D4E3", padding: "28px 0", fontSize: "13px" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "12px 24px", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <img src={MARKETING_LOGO_SRC} alt="Travana" style={{ height: "22px" }} />© 2026 Travana
        </span>
        <span style={{ display: "flex", flexWrap: "wrap", gap: "18px" }}>
          <MarketingLink href={MARKETING_LINKS.hubAgents} style={linkStyle}>
            The Hub
          </MarketingLink>
          <MarketingLink href={MARKETING_LINKS.platform} style={linkStyle}>
            Platform
          </MarketingLink>
          <MarketingLink href={MARKETING_LINKS.pricing} style={linkStyle}>
            Pricing
          </MarketingLink>
          <a href={MARKETING_LINKS.privacy} style={linkStyle}>
            Privacy &amp; terms
          </a>
        </span>
      </div>
    </footer>
  );
}

export function MarketingFooter({ variant }: { variant: "full" | "compact" }) {
  return variant === "full" ? <FullFooter /> : <CompactFooter />;
}
