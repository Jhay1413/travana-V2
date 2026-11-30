import type { CSSProperties } from "react";
import { MARKETING_LINKS } from "../lib/marketing-links";
import { PLANS, formatPlanPrice, type Plan } from "../lib/pricing-plans";
import { MarketingLink } from "./marketing-link";

const CARD_STYLES: Record<Plan["tone"], CSSProperties> = {
  light: { border: "1px solid #E3E8EF", borderRadius: "18px", padding: "28px" },
  popular: { border: "2px solid #DC7E2E", borderRadius: "18px", padding: "28px", position: "relative" },
  dark: { background: "#012C5F", color: "#FFFFFF", borderRadius: "18px", padding: "28px" },
};

function TeaserCard({ plan }: { plan: Plan }) {
  const dark = plan.tone === "dark";
  return (
    <div style={CARD_STYLES[plan.tone]} data-testid={`home-plan-${plan.id}`}>
      {plan.mostPopular && (
        <span
          style={{
            position: "absolute",
            top: "-13px",
            left: "24px",
            background: "#DC7E2E",
            color: "#011C3E",
            fontSize: "12px",
            fontWeight: 800,
            letterSpacing: "0.08em",
            padding: "4px 10px",
            borderRadius: "999px",
          }}
        >
          MOST POPULAR
        </span>
      )}
      <p style={{ margin: 0, fontWeight: 700, color: dark ? "#F2A766" : "#4B5563" }}>{plan.name}</p>
      <p style={{ margin: "8px 0 0" }}>
        <span className="h" style={{ fontSize: "44px", color: dark ? undefined : "#012C5F" }}>
          {formatPlanPrice(plan)}
        </span>
        <span style={{ color: dark ? "#C9D4E3" : "#6B7686" }}> /month</span>
      </p>
      <p style={{ margin: "10px 0 0", fontSize: "15px", color: dark ? "#C9D4E3" : "#4B5563", lineHeight: 1.55 }}>{plan.homeBlurb}</p>
    </div>
  );
}

export function HomePricingTeaser() {
  return (
    <section style={{ padding: "96px 0" }}>
      <div className="wrap">
        <p className="eb" style={{ color: "#0369A1", textAlign: "center" }}>
          Platform pricing
        </p>
        <h2 className="h" style={{ fontSize: "40px", color: "#012C5F", textAlign: "center" }}>
          Simple plans. The Hub always included.
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "20px", marginTop: "40px" }}>
          {PLANS.map((plan) => (
            <TeaserCard key={plan.id} plan={plan} />
          ))}
        </div>
        <p style={{ textAlign: "center", margin: "28px 0 0" }}>
          <MarketingLink className="bn" href={MARKETING_LINKS.pricing}>
            Compare plans
          </MarketingLink>
        </p>
      </div>
    </section>
  );
}
