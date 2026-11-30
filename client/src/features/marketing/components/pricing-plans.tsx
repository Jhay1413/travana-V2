import type { CSSProperties } from "react";
import { MARKETING_LINKS } from "../lib/marketing-links";
import { PLANS, formatPlanPrice, type Plan } from "../lib/pricing-plans";
import { CheckIcon } from "./check-icon";
import { MarketingLink } from "./marketing-link";

const CARD_BASE: CSSProperties = {
  borderRadius: "22px",
  padding: "32px",
  display: "flex",
  flexDirection: "column",
  gap: "18px",
};

const CARD_STYLES: Record<Plan["tone"], CSSProperties> = {
  light: { ...CARD_BASE, background: "#FFFFFF", border: "1px solid #E3E8EF", boxShadow: "0 16px 40px rgba(1,28,62,0.10)" },
  popular: { ...CARD_BASE, background: "#FFFFFF", border: "2px solid #DC7E2E", position: "relative", boxShadow: "0 24px 56px rgba(1,28,62,0.16)" },
  dark: { ...CARD_BASE, background: "#011C3E", color: "#FFFFFF", boxShadow: "0 16px 40px rgba(1,28,62,0.18)" },
};

function PlanCard({ plan }: { plan: Plan }) {
  const dark = plan.tone === "dark";
  const checkColor = dark ? "#38BDF8" : "#0EA5E9";
  return (
    <article style={CARD_STYLES[plan.tone]} data-testid={`pricing-plan-${plan.id}`}>
      {plan.mostPopular && (
        <span
          style={{
            position: "absolute",
            top: "-14px",
            left: "28px",
            background: "#DC7E2E",
            color: "#011C3E",
            fontSize: "12px",
            fontWeight: 800,
            letterSpacing: "0.08em",
            padding: "5px 12px",
            borderRadius: "999px",
          }}
        >
          MOST POPULAR
        </span>
      )}
      <div>
        <h2 className="h" style={{ fontSize: "22px", color: dark ? "#F2A766" : "#012C5F" }}>
          {plan.name}
        </h2>
        <p style={{ margin: "6px 0 0", fontSize: "15px", color: dark ? "#C9D4E3" : "#4B5563" }}>{plan.pricingBlurb}</p>
      </div>
      <p style={{ margin: 0 }}>
        <span className="h" style={{ fontSize: "56px", color: dark ? undefined : "#012C5F" }}>
          {formatPlanPrice(plan)}
        </span>
        <span style={{ fontSize: "16px", color: dark ? "#C9D4E3" : "#6B7686" }}> /month</span>
      </p>
      <p style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: dark ? undefined : "#1F2937" }}>{plan.users}</p>
      <MarketingLink className={plan.tone === "light" ? "bl" : "bo"} href={MARKETING_LINKS.startPlan}>
        {plan.cta}
      </MarketingLink>
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: "18px 0 0",
          borderTop: dark ? "1px solid rgba(255,255,255,0.14)" : "1px solid #E3E8EF",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        {plan.features.map((feature) =>
          feature.kind === "lead" ? (
            <li key={feature.text} className="li" style={{ fontWeight: 700 }}>
              {feature.text}
            </li>
          ) : (
            <li key={feature.text} className="li">
              <CheckIcon
                size={18}
                stroke={feature.kind === "hub" ? "#DC7E2E" : checkColor}
                strokeWidth={2.6}
                style={{ flex: "none", marginTop: "2px" }}
              />
              {feature.text}
            </li>
          ),
        )}
      </ul>
    </article>
  );
}

/** The navy hero strip and the three plan cards that overlap it. */
export function PricingPlans() {
  return (
    <>
      <section style={{ background: "#012C5F", color: "#FFFFFF", padding: "64px 0 0" }}>
        <div className="wrap" style={{ textAlign: "center" }}>
          <p className="eb" style={{ color: "#7DD3FC" }}>
            Platform pricing
          </p>
          <h1 className="h" data-testid="marketing-pricing-hero" style={{ fontSize: "clamp(36px, 4.4vw, 56px)", lineHeight: 1.08 }}>
            One flat monthly price. No setup surprises.
          </h1>
          <p style={{ margin: "18px auto 0", fontSize: "18px", lineHeight: 1.6, color: "#C9D4E3", maxWidth: "640px" }}>
            Every plan includes The Hub for every user. Prices per month, [ex VAT TBC].
          </p>
        </div>
      </section>
      <section style={{ background: "linear-gradient(#012C5F 0 180px, #F5F7FA 180px)", padding: "48px 0 80px" }}>
        <div
          className="wrap"
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))", gap: "20px", alignItems: "stretch" }}
        >
          {PLANS.map((plan) => (
            <PlanCard key={plan.id} plan={plan} />
          ))}
        </div>
      </section>
    </>
  );
}

export function PricingFreeHubBand() {
  return (
    <section style={{ padding: "0 0 80px", background: "#F5F7FA" }}>
      <div className="wrap">
        <div
          style={{
            background: "#F8F2EB",
            borderRadius: "20px",
            padding: "28px 32px",
            display: "flex",
            flexWrap: "wrap",
            gap: "20px",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ flex: "1 1 520px", minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: "12px", fontWeight: 800, letterSpacing: "0.16em", color: "#A4561A" }}>NOT READY YET?</p>
            <p className="h" style={{ fontSize: "22px", color: "#012C5F", marginTop: "6px" }}>
              Start free in The Hub. Upgrade whenever you like.
            </p>
          </div>
          <MarketingLink className="bo" href={MARKETING_LINKS.joinHub}>
            Join The Hub free
          </MarketingLink>
        </div>
      </div>
    </section>
  );
}
