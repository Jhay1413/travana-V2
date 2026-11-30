import type { CSSProperties } from "react";

interface JourneyStep {
  number: string;
  /** The badge colour: orange for the two Hub steps, sky blue for the two Platform steps. */
  badge: string;
  title: string;
  body: string;
}

const STEPS: JourneyStep[] = [
  { number: "1", badge: "#DC7E2E", title: "Join The Hub free", body: "Sign up in two minutes. We verify you're a working UK agent." },
  { number: "2", badge: "#DC7E2E", title: "Learn, share, sell more", body: "Training, deals and a community that has your back." },
  { number: "3", badge: "#0EA5E9", title: "Switch on the Platform", body: "From £69 a month. Quotes, bookings, balances and a client app." },
  { number: "4", badge: "#0EA5E9", title: "Grow your team", body: "Move up to Agency or Platinum as you add agents." },
];

const STEP_STYLE: CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "18px",
  padding: "24px",
};

export function HomeJourney() {
  return (
    <section style={{ background: "#012C5F", color: "#FFFFFF", padding: "88px 0" }}>
      <div className="wrap">
        <p className="eb" style={{ color: "#F2A766", textAlign: "center" }}>
          One account, room to grow
        </p>
        <h2 className="h" style={{ fontSize: "40px", textAlign: "center", lineHeight: 1.15 }}>
          Start free in The Hub. Upgrade when you're ready.
        </h2>
        <p style={{ margin: "14px auto 0", fontSize: "17px", lineHeight: 1.6, color: "#C9D4E3", textAlign: "center", maxWidth: "640px" }}>
          Your Hub profile, badges and connections come with you. Upgrading just switches on the tools to run your business.
        </p>
        <ol
          style={{
            listStyle: "none",
            margin: "48px 0 0",
            padding: 0,
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
            gap: "16px",
          }}
        >
          {STEPS.map((step) => (
            <li key={step.number} style={STEP_STYLE}>
              <span
                style={{
                  display: "inline-flex",
                  width: "40px",
                  height: "40px",
                  borderRadius: "50%",
                  background: step.badge,
                  color: "#011C3E",
                  fontWeight: 800,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {step.number}
              </span>
              <p className="h" style={{ fontSize: "20px", marginTop: "14px" }}>
                {step.title}
              </p>
              <p style={{ margin: "8px 0 0", fontSize: "15px", lineHeight: 1.6, color: "#C9D4E3" }}>{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
