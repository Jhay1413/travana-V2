import { MARKETING_LINKS, STORY_ANCHOR_ID } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

export function HomeStory() {
  return (
    <section id={STORY_ANCHOR_ID} style={{ background: "#011C3E", color: "#FFFFFF", padding: "88px 0" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "48px", alignItems: "center" }}>
        <div
          style={{
            flex: "0 1 360px",
            minWidth: 0,
            aspectRatio: "4 / 5",
            borderRadius: "20px",
            background: "#2D4262",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "14px",
            color: "#C9D4E3",
          }}
        >
          [Photo: James Love at his desk]
        </div>
        <div style={{ flex: "1 1 480px", minWidth: 0 }}>
          <p className="eb" style={{ color: "#F2A766" }}>
            Our story
          </p>
          <h2 className="h" style={{ fontSize: "40px", lineHeight: 1.15 }}>
            We've sat in your chair.
          </h2>
          <p style={{ margin: "18px 0 0", fontSize: "17px", lineHeight: 1.7, color: "#C9D4E3" }}>
            Travana started at a real agency desk, not in a software company. James Love runs Tinas Travel Deals and couldn't find tools built by people
            who'd actually sold a holiday. So he built them, and made The Hub free for every UK agent.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "32px" }}>
            <MarketingLink className="bo" href={MARKETING_LINKS.joinHub}>
              Join The Hub free
            </MarketingLink>
            <MarketingLink className="bg" href={MARKETING_LINKS.bookDemo}>
              Book a platform demo
            </MarketingLink>
          </div>
        </div>
      </div>
    </section>
  );
}
