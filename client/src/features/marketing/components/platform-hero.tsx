import { useState, type CSSProperties } from "react";
import { MARKETING_LINKS } from "../lib/marketing-links";
import { DEFAULT_PLATFORM_TAB, platformTabStates, type PlatformTabId } from "../lib/platform-tabs";
import { MarketingLink } from "./marketing-link";
import { TourChrome, TourPanel } from "./platform-tour-panels";

const TAB_BASE: CSSProperties = {
  minHeight: "44px",
  padding: "0 18px",
  borderRadius: "999px",
  font: "inherit",
  fontSize: "14px",
  fontWeight: 700,
  cursor: "pointer",
};
const TAB_ON: CSSProperties = { ...TAB_BASE, background: "#FFFFFF", color: "#012C5F", border: "1px solid #FFFFFF" };
const TAB_OFF: CSSProperties = { ...TAB_BASE, background: "transparent", color: "#C9D4E3", border: "1px solid rgba(255,255,255,0.3)" };

/** The hero and the product tour: five tabs, one panel at a time (the Dashboard first). */
export function PlatformHero() {
  const [tab, setTab] = useState<PlatformTabId>(DEFAULT_PLATFORM_TAB);

  return (
    <section style={{ background: "#012C5F", color: "#FFFFFF", padding: "72px 0 0" }}>
      <div className="wrap" style={{ textAlign: "center" }}>
        <p className="eb" style={{ color: "#7DD3FC" }}>
          The Travana Platform · For travel agencies
        </p>
        <h1
          className="h"
          data-testid="marketing-platform-hero"
          style={{ fontSize: "clamp(38px, 4.8vw, 64px)", lineHeight: 1.06, maxWidth: "980px", margin: "0 auto" }}
        >
          Your whole agency in one place. <span style={{ color: "#DC7E2E" }}>Know exactly where it stands.</span>
        </h1>
        <p style={{ margin: "22px auto 0", fontSize: "18px", lineHeight: 1.65, color: "#C9D4E3", maxWidth: "700px" }}>
          Built by an agent who doubled his profit per booking. Enquiries, quotes, bookings, balances, your team, your targets and a client app with your
          name on it. The Hub is built in for every user.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "32px", justifyContent: "center" }}>
          <MarketingLink className="bo" href={MARKETING_LINKS.bookDemo}>
            Book a demo
          </MarketingLink>
          <MarketingLink className="bg" href={MARKETING_LINKS.pricing}>
            Plans from £69 a month
          </MarketingLink>
        </div>

        <div role="tablist" aria-label="Product tour" style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center", marginTop: "56px" }}>
          {platformTabStates(tab).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.selected}
              data-testid={`platform-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              style={item.selected ? TAB_ON : TAB_OFF}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="wrap" style={{ marginTop: "24px" }}>
        <div
          style={{
            background: "#FFFFFF",
            color: "#1F2937",
            borderRadius: "20px 20px 0 0",
            boxShadow: "0 -10px 60px rgba(0,0,0,0.25)",
            overflow: "hidden",
            textAlign: "left",
          }}
        >
          <TourChrome />
          <div data-testid={`platform-panel-${tab}`} style={{ padding: "24px", minHeight: "380px", background: "#F5F7FA" }}>
            <TourPanel tab={tab} />
          </div>
        </div>
      </div>
    </section>
  );
}
