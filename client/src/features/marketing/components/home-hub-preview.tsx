import { HUB_ANCHOR_ID, MARKETING_LINKS } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

const HUB_POINTS: { title: string; body: string }[] = [
  { title: "Community & chat rooms", body: "Ask, share wins, join live Q&As with operators." },
  { title: "Training Academy", body: "Short operator courses, quizzes, badges and FAM trips." },
  { title: "Weekly sales training", body: "Live with James Love, free, every week." },
  { title: "News & agent deals", body: "Breaking trade news and agent rates, all in one place." },
];

/** The decorative feed mock-up (hidden from screen readers, as in the design). */
function FeedMock() {
  return (
    <div
      aria-hidden="true"
      style={{
        flex: "1 1 480px",
        minWidth: 0,
        background: "#F5F7FA",
        border: "1px solid #E3E8EF",
        borderRadius: "24px",
        padding: "20px",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
      }}
    >
      <div
        style={{
          background: "#DC7E2E",
          color: "#011C3E",
          borderRadius: "12px",
          padding: "10px 14px",
          display: "flex",
          gap: "10px",
          alignItems: "center",
          fontSize: "13px",
          fontWeight: 600,
        }}
      >
        <span style={{ background: "#011C3E", color: "#FFFFFF", fontSize: "11px", fontWeight: 800, letterSpacing: "0.12em", padding: "4px 8px", borderRadius: "6px" }}>
          BREAKING
        </span>
        [Trade headline for agents]
      </div>
      <div style={{ background: "#FFFFFF", border: "1px solid #E3E8EF", borderRadius: "14px", padding: "16px" }}>
        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <span
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              background: "#F1E4D3",
              color: "#7A3F12",
              fontWeight: 800,
              fontSize: "13px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            SP
          </span>
          <span>
            <span style={{ display: "block", fontWeight: 700, fontSize: "14px" }}>
              Sarah Patel{" "}
              <span style={{ fontSize: "10px", fontWeight: 700, background: "#F5F7FA", color: "#4B5563", padding: "2px 6px", borderRadius: "5px" }}>AGENT</span>
            </span>
            <span style={{ display: "block", fontSize: "12px", color: "#6B7686" }}>Homeworker · 2h</span>
          </span>
        </div>
        <p style={{ margin: "10px 0 0", fontSize: "14px", lineHeight: 1.55 }}>
          Just back from the Azure Isles FAM trip. Small-ship cruising is the easiest upsell I've found this year.
        </p>
        <div
          style={{
            height: "140px",
            borderRadius: "10px",
            background: "#DCE9EE",
            marginTop: "10px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "12px",
            color: "#2D4262",
          }}
        >
          [FAM trip photo]
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "12px" }}>
        <div style={{ background: "#012C5F", color: "#FFFFFF", borderRadius: "14px", padding: "16px" }}>
          <p style={{ margin: "0 0 4px", fontSize: "11px", fontWeight: 800, letterSpacing: "0.14em", color: "#F2A766" }}>● LIVE NOW</p>
          <p style={{ margin: 0, fontFamily: "Montserrat, sans-serif", fontWeight: 800, fontSize: "15px", lineHeight: 1.3 }}>Ask an operator anything</p>
          <p style={{ margin: "6px 0 0", fontSize: "12px", color: "#C9D4E3" }}>[64] agents in the room</p>
        </div>
        <div style={{ background: "#F8F2EB", borderRadius: "14px", padding: "16px", display: "flex", gap: "10px", alignItems: "center" }}>
          <span style={{ width: "44px", height: "44px", borderRadius: "50%", background: "#012C5F", border: "3px solid #DC7E2E", flex: "none" }} />
          <span>
            <span style={{ display: "block", fontWeight: 800, fontSize: "13px", color: "#012C5F" }}>Badge earned</span>
            <span style={{ display: "block", fontSize: "12px", color: "#4B5563" }}>Kenya Safari Specialist</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export function HomeHubPreview() {
  return (
    <section id={HUB_ANCHOR_ID} style={{ padding: "96px 0" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "56px", alignItems: "center" }}>
        <div style={{ flex: "1 1 440px", minWidth: 0 }}>
          <p className="eb" style={{ color: "#A4561A" }}>
            The Hub · Free
          </p>
          <h2 className="h" style={{ fontSize: "40px", color: "#012C5F", lineHeight: 1.12 }}>
            Your new morning coffee spot.
          </h2>
          <p style={{ margin: "16px 0 28px", fontSize: "17px", lineHeight: 1.65, color: "#4B5563" }}>
            Everything a UK travel agent checks first thing, in one feed. And because it's verified and agents-only, what's shared in Travana stays in
            Travana.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "18px" }}>
            {HUB_POINTS.map((point) => (
              <div key={point.title}>
                <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "16px", color: "#012C5F" }}>{point.title}</p>
                <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.55, color: "#4B5563" }}>{point.body}</p>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginTop: "32px" }}>
            <MarketingLink className="bo" href={MARKETING_LINKS.joinHub}>
              Join The Hub free
            </MarketingLink>
            <MarketingLink
              href={MARKETING_LINKS.hubAgents}
              style={{ display: "inline-flex", alignItems: "center", minHeight: "48px", padding: "0 12px", fontWeight: 700, textDecoration: "none", color: "#012C5F" }}
            >
              What's inside →
            </MarketingLink>
          </div>
        </div>
        <FeedMock />
      </div>
    </section>
  );
}
