import { MARKETING_LINKS } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

export function PricingCta() {
  return (
    <section style={{ background: "#012C5F", color: "#FFFFFF", padding: "72px 0", textAlign: "center" }}>
      <div className="wrap">
        <h2 className="h" style={{ fontSize: "36px" }}>
          See it with your own numbers.
        </h2>
        <p style={{ margin: "12px 0 26px", fontSize: "17px", color: "#C9D4E3" }}>A 30-minute demo, tailored to how your agency sells.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", justifyContent: "center" }}>
          <MarketingLink className="bo" href={MARKETING_LINKS.bookDemo}>
            Book a demo
          </MarketingLink>
          <MarketingLink className="bg" href={MARKETING_LINKS.platform}>
            Tour the platform
          </MarketingLink>
        </div>
      </div>
    </section>
  );
}
