import type { CSSProperties } from "react";
import { MARKETING_LINKS } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

const CARD_BASE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  borderRadius: "18px",
  padding: "28px",
  textDecoration: "none",
};
const LIGHT_CARD: CSSProperties = { ...CARD_BASE, background: "#FFFFFF", border: "1px solid #E3E8EF", color: "#1F2937" };
const ICON_BOX: CSSProperties = { width: "52px", height: "52px", borderRadius: "14px", display: "flex", alignItems: "center", justifyContent: "center" };
const KICKER: CSSProperties = { fontSize: "12px", fontWeight: 800, letterSpacing: "0.14em" };
const BODY: CSSProperties = { fontSize: "15px", lineHeight: 1.6 };

export function HomeAudienceCards() {
  return (
    <section style={{ background: "#F5F7FA", padding: "80px 0" }}>
      <div className="wrap">
        <p className="eb" style={{ color: "#A4561A", textAlign: "center" }}>
          Start in the right place
        </p>
        <h2 className="h" style={{ fontSize: "40px", color: "#012C5F", textAlign: "center" }}>
          Which one are you?
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "20px", marginTop: "40px" }}>
          <MarketingLink href={MARKETING_LINKS.hubAgents} style={LIGHT_CARD}>
            <span style={{ ...ICON_BOX, background: "#FDF0E4" }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#A4561A" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
              </svg>
            </span>
            <span style={{ ...KICKER, color: "#A4561A" }}>THE HUB · FREE</span>
            <span className="h" style={{ fontSize: "24px", color: "#012C5F" }}>
              I'm a travel agent
            </span>
            <span style={{ ...BODY, color: "#4B5563" }}>
              Homeworker, shop agent or in a network. Join a verified community, train on new destinations, unlock agent rates and earn FAM trips.
            </span>
            <span style={{ marginTop: "auto", fontWeight: 700, color: "#A4561A" }}>Join The Hub free →</span>
          </MarketingLink>
          <MarketingLink href={MARKETING_LINKS.hubOperators} style={LIGHT_CARD}>
            <span style={{ ...ICON_BOX, background: "#E0F2FE" }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0369A1" strokeWidth="2" aria-hidden="true">
                <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" />
              </svg>
            </span>
            <span style={{ ...KICKER, color: "#0369A1" }}>THE HUB · PARTNERS</span>
            <span className="h" style={{ fontSize: "24px", color: "#012C5F" }}>
              I'm a tour operator
            </span>
            <span style={{ ...BODY, color: "#4B5563" }}>
              Be in front of UK independent agents every day. Train them on your product, put deals in their feed and see who's selling you.
            </span>
            <span style={{ marginTop: "auto", fontWeight: 700, color: "#0369A1" }}>Become a partner →</span>
          </MarketingLink>
          <MarketingLink href={MARKETING_LINKS.platform} style={{ ...CARD_BASE, background: "#012C5F", color: "#FFFFFF" }}>
            <span style={{ ...ICON_BOX, background: "rgba(255,255,255,0.1)" }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#F2A766" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="7" height="9" rx="1.5" />
                <rect x="14" y="3" width="7" height="5" rx="1.5" />
                <rect x="14" y="12" width="7" height="9" rx="1.5" />
                <rect x="3" y="16" width="7" height="5" rx="1.5" />
              </svg>
            </span>
            <span style={{ ...KICKER, color: "#F2A766" }}>THE PLATFORM · FROM £69/MO</span>
            <span className="h" style={{ fontSize: "24px" }}>
              I run a travel agency
            </span>
            <span style={{ ...BODY, color: "#C9D4E3" }}>
              Solo or with a team. One system for enquiries, quotes, bookings, balances and targets, with The Hub built in for every agent.
            </span>
            <span style={{ marginTop: "auto", fontWeight: 700, color: "#F2A766" }}>See the platform →</span>
          </MarketingLink>
        </div>
      </div>
    </section>
  );
}
