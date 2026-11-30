import type { CSSProperties } from "react";
import { MARKETING_LINKS, MARKETING_LOGO_SRC } from "../lib/marketing-links";
import { CheckIcon } from "./check-icon";
import { MarketingLink } from "./marketing-link";

/** Bar heights for the 12-month forecast; the first six are actuals (navy), the rest forecast (grey-blue). */
const FORECAST_BARS: { height: string; forecast: boolean }[] = [
  { height: "40%", forecast: false },
  { height: "55%", forecast: false },
  { height: "48%", forecast: false },
  { height: "70%", forecast: false },
  { height: "88%", forecast: false },
  { height: "100%", forecast: false },
  { height: "76%", forecast: true },
  { height: "60%", forecast: true },
  { height: "52%", forecast: true },
  { height: "44%", forecast: true },
  { height: "58%", forecast: true },
  { height: "66%", forecast: true },
];

const TILE: CSSProperties = { border: "1px solid #E3E8EF", borderRadius: "12px", padding: "14px" };
const TILE_LABEL: CSSProperties = { margin: 0, fontSize: "12px", color: "#6B7686" };
const PIPELINE_ROW: CSSProperties = { margin: 0, display: "flex", justifyContent: "space-between", fontSize: "13px" };
const POINTS = [
  "Enquiries to bookings in one pipeline",
  "One-click Chrome quote import and quotes that sell",
  "Tickets, balances and reminders that never slip",
  "A Customer Hub app your clients actually use",
];

/** The decorative dashboard mock-up (hidden from screen readers, as in the design). */
function DashboardMock() {
  return (
    <div
      aria-hidden="true"
      style={{
        flex: "1 1 520px",
        minWidth: 0,
        background: "#FFFFFF",
        border: "1px solid #E3E8EF",
        borderRadius: "24px",
        overflow: "hidden",
        boxShadow: "0 24px 60px rgba(1,28,62,0.12)",
      }}
    >
      <div style={{ background: "#012C5F", padding: "12px 18px", display: "flex", gap: "14px", alignItems: "center", fontSize: "12px", color: "#C9D4E3" }}>
        <img src={MARKETING_LOGO_SRC} alt="" style={{ height: "18px" }} />
        <span style={{ color: "#FFFFFF", fontWeight: 600, borderBottom: "2px solid #DC7E2E", paddingBottom: "2px" }}>Dashboard</span>
        <span>Clients</span>
        <span>Quotes</span>
        <span>Balances</span>
        <span>The Hub</span>
      </div>
      <div style={{ padding: "20px", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px" }}>
        <div style={TILE}>
          <p style={TILE_LABEL}>Sales this month</p>
          <p className="h" style={{ fontSize: "22px", color: "#012C5F", marginTop: "4px" }}>
            £[000,000]
          </p>
        </div>
        <div style={TILE}>
          <p style={TILE_LABEL}>Profit per booking</p>
          <p className="h" style={{ fontSize: "22px", color: "#012C5F", marginTop: "4px" }}>
            £[000]
          </p>
        </div>
        <div style={TILE}>
          <p style={TILE_LABEL}>Balances due · 14 days</p>
          <p className="h" style={{ fontSize: "22px", color: "#A4561A", marginTop: "4px" }}>
            [00]
          </p>
        </div>
        <div style={{ ...TILE, gridColumn: "span 2" }}>
          <p style={{ ...TILE_LABEL, margin: "0 0 10px" }}>12-month income forecast</p>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "6px", height: "110px" }}>
            {FORECAST_BARS.map((bar, index) => (
              <span
                key={index}
                style={{ flex: 1, height: bar.height, background: bar.forecast ? "#9FB3CC" : "#012C5F", borderRadius: "4px 4px 0 0" }}
              />
            ))}
          </div>
        </div>
        <div style={{ ...TILE, display: "flex", flexDirection: "column", gap: "8px" }}>
          <p style={TILE_LABEL}>Pipeline</p>
          <p style={PIPELINE_ROW}>
            <span>Enquiries</span>
            <strong>[00]</strong>
          </p>
          <p style={PIPELINE_ROW}>
            <span>Quoted</span>
            <strong>[00]</strong>
          </p>
          <p style={PIPELINE_ROW}>
            <span>Booked</span>
            <strong style={{ color: "#047857" }}>[00]</strong>
          </p>
        </div>
      </div>
    </div>
  );
}

export function HomePlatformPreview() {
  return (
    <section style={{ padding: "96px 0", background: "#F5F7FA" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap-reverse", gap: "56px", alignItems: "center" }}>
        <DashboardMock />
        <div style={{ flex: "1 1 400px", minWidth: 0 }}>
          <p className="eb" style={{ color: "#0369A1" }}>
            The Platform · For agencies
          </p>
          <h2 className="h" style={{ fontSize: "40px", color: "#012C5F", lineHeight: 1.12 }}>
            Know where your business stands without running a report.
          </h2>
          <p style={{ margin: "16px 0 24px", fontSize: "17px", lineHeight: 1.65, color: "#4B5563" }}>
            Sales, profit per booking and a 12-month forecast the moment you log in. Then everything else that keeps an agency moving.
          </p>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "12px", fontSize: "15px" }}>
            {POINTS.map((point) => (
              <li key={point} style={{ display: "flex", gap: "10px" }}>
                <CheckIcon size={20} stroke="#0EA5E9" strokeWidth={2.4} style={{ flex: "none", marginTop: "1px" }} />
                {point}
              </li>
            ))}
          </ul>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "32px" }}>
            <MarketingLink className="bn" href={MARKETING_LINKS.platform}>
              Tour the platform
            </MarketingLink>
            <MarketingLink
              href={MARKETING_LINKS.bookDemo}
              style={{ display: "inline-flex", alignItems: "center", minHeight: "48px", padding: "0 12px", fontWeight: 700, textDecoration: "none", color: "#012C5F" }}
            >
              Book a demo →
            </MarketingLink>
          </div>
        </div>
      </div>
    </section>
  );
}
