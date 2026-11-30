import { MARKETING_LINKS, OPERATORS_ANCHOR_ID } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

export function HomeOperatorsBand() {
  return (
    <section id={OPERATORS_ANCHOR_ID} style={{ padding: "0 0 96px" }}>
      <div className="wrap">
        <div
          style={{
            background: "#F8F2EB",
            borderRadius: "24px",
            padding: "44px",
            display: "flex",
            flexWrap: "wrap",
            gap: "28px",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ flex: "1 1 520px", minWidth: 0 }}>
            <p className="eb" style={{ color: "#A4561A" }}>
              For tour operators &amp; suppliers
            </p>
            <h2 className="h" style={{ fontSize: "32px", color: "#012C5F", lineHeight: 1.2 }}>
              Be in front of UK independent agents every day, not once a year.
            </h2>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <MarketingLink className="bn" href={MARKETING_LINKS.hubOperators}>
              Partner with The Hub
            </MarketingLink>
          </div>
        </div>
      </div>
    </section>
  );
}
