export function HomeProof() {
  return (
    <section style={{ background: "#F8F2EB", padding: "72px 0" }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: "40px", alignItems: "center" }}>
        <div style={{ flex: "1 1 420px", minWidth: 0 }}>
          <p className="eb" style={{ color: "#A4561A" }}>
            From James's own agency
          </p>
          <h2 className="h" style={{ fontSize: "38px", color: "#012C5F", lineHeight: 1.15 }}>
            More than double the profit on every booking.
          </h2>
          <p style={{ margin: "16px 0 0", fontSize: "17px", lineHeight: 1.65, color: "#4B5563" }}>
            Founder James Love took Tinas Travel Deals from £107 to £218 average profit per booking, using Travana and the sales techniques he now
            teaches free in The Hub every week.
          </p>
          <p style={{ margin: "14px 0 0", fontSize: "13px", color: "#6B7686" }}>
            James's own results at Tinas Travel Deals. Your results will depend on your business.
          </p>
        </div>
        <div
          style={{
            flex: "1 1 420px",
            minWidth: 0,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            gap: "20px",
            background: "#FFFFFF",
            borderRadius: "20px",
            padding: "36px",
          }}
        >
          <div style={{ textAlign: "center" }}>
            <p style={{ margin: 0, fontSize: "13px", fontWeight: 700, color: "#6B7686" }}>Before</p>
            <p className="h" style={{ fontSize: "64px", color: "#6B7686" }}>
              £107
            </p>
          </div>
          <svg width="56" height="28" viewBox="0 0 56 28" fill="none" stroke="#DC7E2E" strokeWidth="3" aria-hidden="true">
            <path d="M2 14h48M40 4l10 10-10 10" />
          </svg>
          <div style={{ textAlign: "center" }}>
            <p style={{ margin: 0, fontSize: "13px", fontWeight: 700, color: "#A4561A" }}>With Travana</p>
            <p className="h" style={{ fontSize: "64px", color: "#012C5F" }}>
              £218
            </p>
          </div>
          <p style={{ flexBasis: "100%", margin: 0, textAlign: "center", fontSize: "14px", color: "#4B5563" }}>average profit per booking</p>
        </div>
      </div>
    </section>
  );
}
