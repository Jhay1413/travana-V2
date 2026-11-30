import { COMPARE_ROWS, NOT_INCLUDED, PLANS, formatPlanPrice } from "../lib/pricing-plans";

const PRICE_UNDER_NAME = { fontWeight: 500, color: "#6B7686" } as const;

/** The feature table; it scrolls sideways inside its own box on narrow screens, as in the design. */
export function PricingCompare() {
  return (
    <section style={{ padding: "88px 0" }}>
      <div className="wrap">
        <h2 className="h" style={{ fontSize: "34px", color: "#012C5F", marginBottom: "28px" }}>
          Compare plans
        </h2>
        <div data-scroll-rail="" style={{ overflowX: "auto", border: "1px solid #E3E8EF", borderRadius: "16px" }}>
          <table style={{ width: "100%", minWidth: "720px", borderCollapse: "collapse", fontSize: "15px" }}>
            <thead>
              <tr style={{ background: "#F5F7FA" }}>
                <th style={{ borderTop: 0, width: "40%" }}>Feature</th>
                {PLANS.map((plan) => (
                  <th key={plan.id} style={{ borderTop: 0 }}>
                    {plan.name}
                    <br />
                    <span style={PRICE_UNDER_NAME}>{formatPlanPrice(plan)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map((row) => (
                <tr key={row.feature}>
                  <td>{row.feature}</td>
                  {row.cells.map((cell, index) => (
                    <td key={PLANS[index].id} style={cell === NOT_INCLUDED ? { color: "#6B7686" } : undefined}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
