import type { ReactNode } from "react";
import { MARKETING_LINKS } from "../lib/marketing-links";
import { MarketingLink } from "./marketing-link";

interface FeatureTile {
  title: string;
  body: string;
  icon: ReactNode;
  /** The last tile ("The Hub, built in") is drawn navy. */
  dark?: boolean;
}

function FeatureIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#DC7E2E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const FEATURES: FeatureTile[] = [
  {
    title: "Live dashboard",
    body: "Sales, profit per booking and a 12-month income forecast. No reports.",
    icon: (
      <FeatureIcon>
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </FeatureIcon>
    ),
  },
  {
    title: "Enquiry pipeline",
    body: "Every lead from enquiry to quoted to booked, so nothing goes quiet.",
    icon: (
      <FeatureIcon>
        <path d="M3 4h18l-7 8v6l-4 2v-8z" />
      </FeatureIcon>
    ),
  },
  {
    title: "Clients",
    body: "Every trip, document, message and preference on one client page.",
    icon: (
      <FeatureIcon>
        <circle cx="9" cy="8" r="4" />
        <path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 010 8M22 21c0-3-2-5-4-5.6" />
      </FeatureIcon>
    ),
  },
  {
    title: "Quotes that sell",
    body: "One-click Chrome import and a live price and profit card.",
    icon: (
      <FeatureIcon>
        <path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z" />
        <path d="M14 3v6h6M8 13h8M8 17h5" />
      </FeatureIcon>
    ),
  },
  {
    title: "Shared inbox",
    body: "Email and messages in one place, assigned and tracked.",
    icon: (
      <FeatureIcon>
        <path d="M22 12h-6l-2 3h-4l-2-3H2" />
        <path d="M5.5 5h13L22 12v6a2 2 0 01-2 2H4a2 2 0 01-2-2v-6z" />
      </FeatureIcon>
    ),
  },
  {
    title: "Tickets & balances",
    body: "Balance-due dates and client reminders, worked out for you.",
    icon: (
      <FeatureIcon>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20M6 15h4" />
      </FeatureIcon>
    ),
  },
  {
    title: "Tour operator directory",
    body: "Contacts, portals and payment terms, CSV import and export.",
    icon: (
      <FeatureIcon>
        <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" />
      </FeatureIcon>
    ),
  },
  {
    title: "Customer Hub app",
    body: "A client app for quotes, bookings, documents and messages.",
    icon: (
      <FeatureIcon>
        <rect x="6" y="2" width="12" height="20" rx="2.5" />
        <path d="M11 18h2" />
      </FeatureIcon>
    ),
  },
  {
    title: "Teams, roles & targets",
    body: "See who's selling what and keep everyone pointed at the month.",
    icon: (
      <FeatureIcon>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1.5" />
      </FeatureIcon>
    ),
  },
  {
    title: "Referrers",
    body: "Give happy clients a referral link and reward the bookings it brings.",
    icon: (
      <FeatureIcon>
        <path d="M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1" />
      </FeatureIcon>
    ),
  },
  {
    title: "Travana Score",
    body: "One number for how healthy your business is, and what to fix next.",
    icon: (
      <FeatureIcon>
        <path d="M4 18a8 8 0 1116 0" />
        <path d="M12 18l4-6" />
      </FeatureIcon>
    ),
  },
  {
    title: "The Hub, built in",
    body: "Community, training, deals and news for every user, one click away.",
    dark: true,
    icon: (
      <FeatureIcon>
        <path d="M21 12a8 8 0 01-11.6 7.1L3 21l1.9-6.4A8 8 0 1121 12z" />
      </FeatureIcon>
    ),
  },
];

export function PlatformFeatures() {
  return (
    <section style={{ background: "#F5F7FA", padding: "96px 0" }}>
      <div className="wrap">
        <p className="eb" style={{ color: "#0369A1" }}>
          Everything in one system
        </p>
        <h2 className="h" style={{ fontSize: "40px", color: "#012C5F", maxWidth: "760px", lineHeight: 1.15 }}>
          From the first enquiry to the welcome-home message.
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))", gap: "16px", marginTop: "40px" }}>
          {FEATURES.map((feature) => (
            <div key={feature.title} className="ft" style={feature.dark ? { background: "#012C5F", borderColor: "#012C5F" } : undefined}>
              {feature.icon}
              <h3 className="h" style={{ fontSize: "18px", color: feature.dark ? "#FFFFFF" : "#012C5F" }}>
                {feature.title}
              </h3>
              <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.6, color: feature.dark ? "#C9D4E3" : "#4B5563" }}>{feature.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function PlatformAi() {
  return (
    <section style={{ padding: "96px 0" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "56px", alignItems: "center" }}>
        <div style={{ flex: "1 1 440px", minWidth: 0 }}>
          <p className="eb" style={{ color: "#A4561A" }}>
            Travana AI
          </p>
          <h2 className="h" style={{ fontSize: "38px", color: "#012C5F", lineHeight: 1.15 }}>
            AI that drafts. You approve.
          </h2>
          <p style={{ margin: "16px 0 0", fontSize: "17px", lineHeight: 1.65, color: "#4B5563" }}>
            Enquiry replies, quote emails, social posts from your deals and balance chasers, written in your voice and set up around how your agency sells.
            Nothing reaches a client until you say so.
          </p>
          <p style={{ margin: "14px 0 0", fontSize: "14px", color: "#6B7686" }}>Included on Agency Platinum. Bespoke builds priced after a free discovery call.</p>
        </div>
        <div
          aria-hidden="true"
          style={{
            flex: "1 1 440px",
            minWidth: 0,
            background: "#F5F7FA",
            border: "1px solid #E3E8EF",
            borderRadius: "22px",
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div
            style={{
              alignSelf: "flex-start",
              maxWidth: "85%",
              background: "#FFFFFF",
              border: "1px solid #E3E8EF",
              borderRadius: "14px 14px 14px 4px",
              padding: "12px 14px",
              fontSize: "14px",
              lineHeight: 1.5,
            }}
          >
            New enquiry: family of four, Florida, August, two weeks, villa with a pool.
          </div>
          <div
            style={{
              alignSelf: "flex-end",
              maxWidth: "85%",
              background: "#012C5F",
              color: "#FFFFFF",
              borderRadius: "14px 14px 4px 14px",
              padding: "12px 14px",
              fontSize: "14px",
              lineHeight: 1.5,
            }}
          >
            I've drafted a reply asking about flight times and park tickets, and built three villa options from your preferred operators.
            <span style={{ display: "block", marginTop: "8px", fontSize: "12px", color: "#F2A766", fontWeight: 700 }}>Draft · waiting for your approval</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function PlatformCta() {
  return (
    <section style={{ background: "#012C5F", color: "#FFFFFF", padding: "80px 0" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "28px", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ flex: "1 1 520px", minWidth: 0 }}>
          <h2 className="h" style={{ fontSize: "38px", lineHeight: 1.15 }}>
            Plans from £69 a month. The Hub included for every user.
          </h2>
          <p style={{ margin: "12px 0 0", fontSize: "17px", color: "#C9D4E3" }}>Single Agent £69 · Agency £169 · Agency Platinum £199</p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
          <MarketingLink className="bo" href={MARKETING_LINKS.pricing}>
            Compare plans
          </MarketingLink>
          <MarketingLink className="bg" href={MARKETING_LINKS.bookDemo}>
            Book a demo
          </MarketingLink>
        </div>
      </div>
    </section>
  );
}
