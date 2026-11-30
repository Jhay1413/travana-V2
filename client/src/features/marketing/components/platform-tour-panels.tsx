import type { CSSProperties } from "react";
import { MARKETING_LOGO_SRC } from "../lib/marketing-links";
import type { PlatformTabId } from "../lib/platform-tabs";

const LABEL: CSSProperties = { margin: 0, fontSize: "12px", color: "#6B7686" };
const STAT: CSSProperties = { fontSize: "26px", marginTop: "4px" };
const PRICE_ROW: CSSProperties = { margin: 0, display: "flex", justifyContent: "space-between", fontSize: "14px" };
const SOLID_BUTTON: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: "40px",
  padding: "0 16px",
  borderRadius: "10px",
  background: "#DC7E2E",
  color: "#011C3E",
  fontWeight: 700,
  fontSize: "13px",
};
const OUTLINE_BUTTON: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: "40px",
  padding: "0 16px",
  borderRadius: "10px",
  border: "1px solid #C9D2DF",
  color: "#012C5F",
  fontWeight: 600,
  fontSize: "13px",
};
const INBOX_ROW: CSSProperties = { padding: "12px 14px", borderBottom: "1px solid #EEF1F5" };
const INBOX_NAME_LINE: CSSProperties = { margin: 0, display: "flex", justifyContent: "space-between", fontSize: "13px" };
const INBOX_TAG: CSSProperties = { margin: "2px 0 0", fontSize: "12px", fontWeight: 600 };
const INBOX_PREVIEW: CSSProperties = { margin: "4px 0 0", fontSize: "12px", color: "#4B5563" };
const POST_ROW: CSSProperties = { margin: "0 0 8px", display: "flex", justifyContent: "space-between", gap: "10px", fontSize: "13px" };
const APP_ROW: CSSProperties = { border: "1px solid #E3E8EF", borderRadius: "10px", padding: "8px", fontSize: "11px" };
const CAPTION: CSSProperties = { margin: "14px 0 0", fontSize: "14px", color: "#4B5563" };

const DASH_STATS: { label: string; value: string; color: string }[] = [
  { label: "Today's profit", value: "£653", color: "#012C5F" },
  { label: "This week", value: "£1,075", color: "#012C5F" },
  { label: "This month", value: "£3,884", color: "#012C5F" },
  { label: "Target", value: "£6,500", color: "#012C5F" },
  { label: "Profit per booking", value: "£223", color: "#047857" },
];

/** The dashboard screenshot under the five stat cards (the design's /_blob/ee82b046b8f7aa570d4af4c2d2606889), as WebP at the PNG's 1671x941. */
const DASHBOARD_SHOT_SRC = "/travana-dashboard.webp";

function DashboardPanel() {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "12px", overflowX: "auto" }}>
      {DASH_STATS.map((stat) => (
        <div key={stat.label} className="cd">
          <p style={LABEL}>{stat.label}</p>
          <p className="h" style={{ ...STAT, color: stat.color }}>
            {stat.value}
          </p>
        </div>
      ))}
      <img
        src={DASHBOARD_SHOT_SRC}
        width={1671}
        height={941}
        loading="lazy"
        alt="Travana agent dashboard showing today's profit, targets, tasks, quote engagement, pipeline and latest news"
        style={{ gridColumn: "1 / -1", display: "block", width: "100%", height: "auto", borderRadius: "14px", border: "1px solid #E3E8EF" }}
      />
    </div>
  );
}

function QuotePanel() {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "14px" }}>
      <div className="cd" style={{ flex: "2 1 420px", minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: "11px", fontWeight: 800, letterSpacing: "0.12em", color: "#0369A1" }}>QUOTE · IMPORTED FROM CHROME IN ONE CLICK</p>
        <p className="h" style={{ fontSize: "20px", color: "#012C5F", marginTop: "6px" }}>
          [Hotel name], [Destination] · 7 nights all inclusive
        </p>
        <div
          style={{
            height: "150px",
            borderRadius: "10px",
            background: "#DCE9EE",
            marginTop: "12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "13px",
            color: "#2D4262",
          }}
        >
          [Hotel photos]
        </div>
        <p style={{ margin: "12px 0 0", fontSize: "14px", lineHeight: 1.55, color: "#4B5563" }}>
          Flights, transfers and room options laid out the way clients say yes to, sent as a branded link.
        </p>
      </div>
      <div className="cd" style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: "10px" }}>
        <p style={{ margin: 0, fontSize: "13px", fontWeight: 700 }}>Price and profit</p>
        <p style={PRICE_ROW}>
          <span style={{ color: "#4B5563" }}>Client price</span>
          <strong>£[0,000]</strong>
        </p>
        <p style={PRICE_ROW}>
          <span style={{ color: "#4B5563" }}>Cost</span>
          <strong>£[0,000]</strong>
        </p>
        <p style={{ ...PRICE_ROW, paddingTop: "10px", borderTop: "1px solid #E3E8EF" }}>
          <span style={{ color: "#4B5563" }}>Your profit</span>
          <strong style={{ color: "#047857" }}>£[000]</strong>
        </p>
        <span
          style={{
            marginTop: "auto",
            display: "inline-flex",
            justifyContent: "center",
            alignItems: "center",
            minHeight: "44px",
            borderRadius: "10px",
            background: "#DC7E2E",
            color: "#011C3E",
            fontWeight: 700,
            fontSize: "14px",
          }}
        >
          Send quote to client
        </span>
      </div>
    </div>
  );
}

function InboxPanel() {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "14px" }}>
        <div className="cd" style={{ flex: "1 1 280px", minWidth: 0, padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "12px 14px", borderBottom: "1px solid #E3E8EF", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "13px", fontWeight: 700 }}>Travana Inbox</span>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "#A4561A", background: "#FDF0E4", padding: "3px 8px", borderRadius: "99px" }}>4 new</span>
          </div>
          <div style={{ ...INBOX_ROW, background: "#FFFAF4", borderLeft: "3px solid #DC7E2E" }}>
            <p style={INBOX_NAME_LINE}>
              <strong>Sarah Mitchell</strong>
              <span style={{ color: "#6B7686" }}>09:12</span>
            </p>
            <p style={{ ...INBOX_TAG, color: "#0369A1" }}>Email · New enquiry</p>
            <p style={INBOX_PREVIEW}>Hi, can you price Lanzarote for 2 adults in May? All inclusive…</p>
          </div>
          <div style={INBOX_ROW}>
            <p style={INBOX_NAME_LINE}>
              <strong>Jimmy Bouy</strong>
              <span style={{ color: "#6B7686" }}>08:47</span>
            </p>
            <p style={{ ...INBOX_TAG, color: "#047857" }}>WhatsApp · Quote sent</p>
            <p style={INBOX_PREVIEW}>Loved the Bahia Principe one, is the sea view room still…</p>
          </div>
          <div style={INBOX_ROW}>
            <p style={INBOX_NAME_LINE}>
              <strong>The Hughes family</strong>
              <span style={{ color: "#6B7686" }}>Yesterday</span>
            </p>
            <p style={{ ...INBOX_TAG, color: "#6D28D9" }}>Facebook · Booked</p>
            <p style={INBOX_PREVIEW}>Thanks so much! When do we get the transfer details?</p>
          </div>
          <div style={{ padding: "12px 14px" }}>
            <p style={INBOX_NAME_LINE}>
              <strong>Priya Shah</strong>
              <span style={{ color: "#6B7686" }}>Yesterday</span>
            </p>
            <p style={{ ...INBOX_TAG, color: "#0369A1" }}>Website form · New enquiry</p>
            <p style={INBOX_PREVIEW}>Honeymoon, Maldives, October, around £6,000…</p>
          </div>
        </div>
        <div className="cd" style={{ flex: "2 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "space-between", alignItems: "center" }}>
            <span>
              <span style={{ display: "block", fontWeight: 700, fontSize: "15px" }}>Sarah Mitchell</span>
              <span style={{ display: "block", fontSize: "12px", color: "#6B7686" }}>sarah.mitchell@email.com · Assigned to you</span>
            </span>
            <span style={{ fontSize: "12px", fontWeight: 700, color: "#1D4ED8", background: "#DBEAFE", padding: "4px 10px", borderRadius: "99px" }}>New enquiry</span>
          </div>
          <div
            style={{
              alignSelf: "flex-start",
              maxWidth: "85%",
              background: "#F5F7FA",
              borderRadius: "12px 12px 12px 4px",
              padding: "12px 14px",
              fontSize: "14px",
              lineHeight: 1.5,
            }}
          >
            Hi, can you price Lanzarote for 2 adults in May? All inclusive, about £2,000. We'd like somewhere quiet with a nice pool.
          </div>
          <div
            style={{
              alignSelf: "flex-end",
              maxWidth: "88%",
              background: "#012C5F",
              color: "#FFFFFF",
              borderRadius: "12px 12px 4px 12px",
              padding: "12px 14px",
              fontSize: "14px",
              lineHeight: 1.5,
            }}
          >
            <span style={{ display: "block", fontSize: "11px", fontWeight: 800, letterSpacing: "0.12em", color: "#F2A766", marginBottom: "6px" }}>
              TRAVANA AI · DRAFT REPLY
            </span>
            Hi Sarah, lovely to hear from you! I've found three quiet all-inclusive options in Lanzarote for May, all under £2,000. Before I send them
            over, what time would you prefer to fly, and do you need an airport near you?
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "auto" }}>
            <span style={SOLID_BUTTON}>Approve &amp; send</span>
            <span style={OUTLINE_BUTTON}>Edit draft</span>
            <span style={OUTLINE_BUTTON}>Create client &amp; quote</span>
          </div>
        </div>
      </div>
      <p style={CAPTION}>
        Email, WhatsApp, Facebook and website enquiries in one inbox. Every message is assigned, tracked and linked to the client, with AI drafts ready to
        approve.
      </p>
    </>
  );
}

const SOCIAL_POSTS: { when: string; status: string; color: string }[] = [
  { when: "Mon · Florida villas summer 2027", status: "Posted · 42 likes", color: "#047857" },
  { when: "Tue · Lanzarote from £899pp", status: "Scheduled", color: "#1D4ED8" },
  { when: "Thu · Mediterranean cruise deal", status: "Draft", color: "#92400E" },
  { when: "Sat · Happy customer review", status: "Draft", color: "#92400E" },
];

function SocialPanel() {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "14px" }}>
        <div className="cd" style={{ flex: "1 1 320px", minWidth: 0, padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "12px 14px", display: "flex", gap: "10px", alignItems: "center" }}>
            <span
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "50%",
                background: "#012C5F",
                color: "#FFFFFF",
                fontSize: "12px",
                fontWeight: 800,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              TT
            </span>
            <span>
              <span style={{ display: "block", fontWeight: 700, fontSize: "13px" }}>Tinas Travel Deals</span>
              <span style={{ display: "block", fontSize: "11px", color: "#6B7686" }}>Facebook · Scheduled Tue 18:30</span>
            </span>
          </div>
          <p style={{ margin: 0, padding: "0 14px 12px", fontSize: "13px", lineHeight: 1.55 }}>
            ☀️ 7 nights all inclusive in Lanzarote this May from £899pp! Adults-only, quiet pool, sea views and flights from Manchester included. Message us to
            grab it before it goes 👇
          </p>
          <div style={{ height: "150px", background: "#DCE9EE", display: "flex", alignItems: "flex-end", padding: "12px", boxSizing: "border-box" }}>
            <span
              style={{
                background: "#DC7E2E",
                color: "#011C3E",
                fontFamily: "Montserrat, sans-serif",
                fontWeight: 800,
                fontSize: "15px",
                padding: "6px 10px",
                borderRadius: "8px",
              }}
            >
              Lanzarote · from £899pp
            </span>
          </div>
        </div>
        <div style={{ flex: "1.3 1 360px", minWidth: 0, display: "flex", flexDirection: "column", gap: "12px" }}>
          <div className="cd">
            <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 700 }}>Turn a deal into a post</p>
            <p style={{ margin: "0 0 10px", fontSize: "13px", color: "#4B5563" }}>
              From: <strong style={{ color: "#1F2937" }}>Lanzarote adults-only, 7 nights AI, May</strong> · Hub Travel Deals
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <span style={{ fontSize: "12px", fontWeight: 700, color: "#FFFFFF", background: "#012C5F", padding: "6px 12px", borderRadius: "99px" }}>Facebook ✓</span>
              <span style={{ fontSize: "12px", fontWeight: 700, color: "#FFFFFF", background: "#012C5F", padding: "6px 12px", borderRadius: "99px" }}>Instagram ✓</span>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#012C5F",
                  background: "#F5F7FA",
                  border: "1px solid #E3E8EF",
                  padding: "6px 12px",
                  borderRadius: "99px",
                }}
              >
                WhatsApp status
              </span>
            </div>
          </div>
          <div className="cd">
            <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 700 }}>This week's posts</p>
            {SOCIAL_POSTS.map((post, index) => (
              <p key={post.when} style={{ ...POST_ROW, margin: index === SOCIAL_POSTS.length - 1 ? 0 : "0 0 8px" }}>
                <span>{post.when}</span>
                <span style={{ fontWeight: 700, color: post.color }}>{post.status}</span>
              </p>
            ))}
          </div>
          <div className="cd" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
            <span style={{ fontSize: "13px", color: "#4B5563" }}>Enquiries from posts this month</span>
            <span className="h" style={{ fontSize: "22px", color: "#012C5F" }}>
              18
            </span>
          </div>
        </div>
      </div>
      <p style={CAPTION}>
        Deals from The Hub become ready-to-post content in your agency's voice and branding. Schedule them across Facebook, Instagram and WhatsApp, and see
        which posts bring in enquiries.
      </p>
    </>
  );
}

function AppPanel() {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "28px", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: "230px", height: "400px", borderRadius: "34px", background: "#011C3E", padding: "10px", boxSizing: "border-box" }}>
        <div style={{ height: "100%", borderRadius: "26px", background: "#FFFFFF", overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div
            style={{ height: "150px", background: "#DCE9EE", display: "flex", alignItems: "flex-end", padding: "12px", fontSize: "11px", color: "#2D4262" }}
          >
            [Your agency logo] · [Trip photo]
          </div>
          <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
            <p className="h" style={{ fontSize: "14px", color: "#012C5F" }}>
              Your trip to [Destination]
            </p>
            <p style={{ margin: 0, fontSize: "11px", color: "#6B7686" }}>[14] days to go</p>
            <div style={APP_ROW}>Quotes · Bookings · Documents</div>
            <div style={APP_ROW}>Message your agent</div>
            <div style={APP_ROW}>Scan your passport</div>
          </div>
        </div>
      </div>
      <div style={{ flex: "1 1 320px", maxWidth: "460px" }}>
        <p className="h" style={{ fontSize: "22px", color: "#012C5F" }}>
          The Customer Hub: your agency, in your client's pocket.
        </p>
        <p style={{ margin: "10px 0 0", fontSize: "15px", lineHeight: 1.6, color: "#4B5563" }}>
          Clients see their quotes, bookings, documents and countdown, message you and send passport scans, all under your brand. Fewer "can you resend
          that?" emails, more repeat bookings.
        </p>
      </div>
    </div>
  );
}

/** The window's top bar (the tour's chrome), drawn above whichever panel is shown. */
export function TourChrome() {
  return (
    <div
      style={{
        background: "#011C3E",
        padding: "12px 20px",
        display: "flex",
        gap: "18px",
        alignItems: "center",
        fontSize: "13px",
        color: "#C9D4E3",
        flexWrap: "wrap",
      }}
    >
      <img src={MARKETING_LOGO_SRC} alt="" style={{ height: "20px" }} />
      <span>Dashboard</span>
      <span>Clients</span>
      <span>Quotes</span>
      <span>Balances</span>
      <span>Tour operators</span>
      <span>Targets</span>
      <span style={{ color: "#F2A766" }}>The Hub</span>
    </div>
  );
}

/** The one panel for the selected tab. */
export function TourPanel({ tab }: { tab: PlatformTabId }) {
  switch (tab) {
    case "dash":
      return <DashboardPanel />;
    case "quote":
      return <QuotePanel />;
    case "inbox":
      return <InboxPanel />;
    case "social":
      return <SocialPanel />;
    case "app":
      return <AppPanel />;
  }
}
