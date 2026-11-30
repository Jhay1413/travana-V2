import type { CSSProperties } from "react";
import { MARKETING_LINKS } from "../lib/marketing-links";
import { CheckIcon } from "./check-icon";
import { MarketingLink } from "./marketing-link";

const LIST_STYLE: CSSProperties = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px",
  fontSize: "14px",
  fontWeight: 600,
};
const ITEM_STYLE: CSSProperties = { display: "flex", gap: "8px", alignItems: "center" };
const CARD_HEAD_STYLE: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" };
const CARD_FOOT_STYLE: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "auto", paddingTop: "8px" };

const HUB_POINTS = ["Verified agents only", "Training Academy", "Agent travel deals", "FAM trips & badges"];
const PLATFORM_POINTS = ["Live sales & profit", "Quotes that sell", "Balances never missed", "Your own client app"];

export function HomeHero() {
  return (
    <section style={{ background: "#012C5F", color: "#FFFFFF", padding: "72px 0 96px" }}>
      <div className="wrap">
        <p className="eb" style={{ color: "#F2A766" }}>
          Built by travel agents, for travel agents
        </p>
        <h1 className="h" data-testid="marketing-home-hero" style={{ fontSize: "clamp(40px, 5.4vw, 72px)", lineHeight: 1.04, maxWidth: "900px" }}>
          Work smarter.
          <br />
          Sell faster.
          <br />
          <span style={{ color: "#DC7E2E" }}>Profit more.</span>
        </h1>
        <p style={{ margin: "24px 0 0", fontSize: "19px", lineHeight: 1.6, color: "#C9D4E3", maxWidth: "680px" }}>
          Travana is two things. The Hub is the free community, training and deals space for every UK travel agent. The Platform is the system that runs
          your whole agency, from enquiry to balance paid.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 440px), 1fr))", gap: "20px", marginTop: "48px" }}>
          <article
            style={{ background: "#FFFFFF", color: "#1F2937", borderRadius: "20px", padding: "32px", display: "flex", flexDirection: "column", gap: "16px" }}
          >
            <div style={CARD_HEAD_STYLE}>
              <span style={{ fontSize: "12px", fontWeight: 800, letterSpacing: "0.16em", color: "#A4561A" }}>THE HUB</span>
              <span style={{ fontSize: "13px", fontWeight: 700, background: "#F8F2EB", color: "#7A3F12", padding: "6px 12px", borderRadius: "999px" }}>
                Free forever
              </span>
            </div>
            <h2 className="h" style={{ fontSize: "30px", color: "#012C5F", lineHeight: 1.15 }}>
              Your community, training academy and agent deals in one place.
            </h2>
            <p style={{ margin: 0, fontSize: "16px", lineHeight: 1.6, color: "#4B5563" }}>
              For individual agents, homeworkers and shop teams, plus the tour operators who want to reach them every day.
            </p>
            <ul style={LIST_STYLE}>
              {HUB_POINTS.map((point) => (
                <li key={point} style={ITEM_STYLE}>
                  <CheckIcon size={18} stroke="#DC7E2E" strokeWidth={2.6} />
                  {point}
                </li>
              ))}
            </ul>
            <div style={CARD_FOOT_STYLE}>
              <MarketingLink className="bo" href={MARKETING_LINKS.joinHub}>
                Join The Hub free
              </MarketingLink>
              <MarketingLink
                href={MARKETING_LINKS.hubAgents}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minHeight: "48px",
                  padding: "0 12px",
                  fontWeight: 700,
                  fontSize: "15px",
                  textDecoration: "none",
                  color: "#012C5F",
                }}
              >
                Explore The Hub →
              </MarketingLink>
            </div>
          </article>

          <article
            style={{
              background: "#011C3E",
              color: "#FFFFFF",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "20px",
              padding: "32px",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
            }}
          >
            <div style={CARD_HEAD_STYLE}>
              <span style={{ fontSize: "12px", fontWeight: 800, letterSpacing: "0.16em", color: "#7DD3FC" }}>THE PLATFORM</span>
              <span
                style={{ fontSize: "13px", fontWeight: 700, background: "rgba(14,165,233,0.16)", color: "#BAE6FD", padding: "6px 12px", borderRadius: "999px" }}
              >
                From £69 a month
              </span>
            </div>
            <h2 className="h" style={{ fontSize: "30px", lineHeight: 1.15 }}>
              Run your whole agency, and know exactly where it stands.
            </h2>
            <p style={{ margin: 0, fontSize: "16px", lineHeight: 1.6, color: "#C9D4E3" }}>
              For travel agencies of every size: enquiries, quotes, bookings, balances, your team and a client app with your name on it.
            </p>
            <ul style={LIST_STYLE}>
              {PLATFORM_POINTS.map((point) => (
                <li key={point} style={ITEM_STYLE}>
                  <CheckIcon size={18} stroke="#38BDF8" strokeWidth={2.6} />
                  {point}
                </li>
              ))}
            </ul>
            <div style={CARD_FOOT_STYLE}>
              <MarketingLink className="bo" href={MARKETING_LINKS.pricing}>
                See plans &amp; pricing
              </MarketingLink>
              <MarketingLink className="bg" href={MARKETING_LINKS.platform}>
                Tour the platform
              </MarketingLink>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
