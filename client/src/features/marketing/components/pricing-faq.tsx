import { useState } from "react";
import { DEFAULT_OPEN_FAQ, PRICING_FAQS, faqSign, toggleFaq } from "../lib/pricing-faq";

/** The pricing questions: the first starts open, one open at a time, the open one closes when clicked again. */
export function PricingFaq() {
  const [open, setOpen] = useState(DEFAULT_OPEN_FAQ);

  return (
    <section style={{ background: "#F5F7FA", padding: "88px 0" }}>
      <div className="wrap" style={{ maxWidth: "860px" }}>
        <h2 className="h" style={{ fontSize: "34px", color: "#012C5F", textAlign: "center", marginBottom: "28px" }}>
          Pricing questions
        </h2>
        {PRICING_FAQS.map((faq, index) => {
          const isOpen = open === index;
          return (
            <div key={faq.question} style={{ background: "#FFFFFF", border: "1px solid #E3E8EF", borderRadius: "14px", marginBottom: "10px" }}>
              <button
                type="button"
                aria-expanded={isOpen}
                data-testid={`pricing-faq-${index}`}
                onClick={() => setOpen(toggleFaq(open, index))}
                style={{
                  width: "100%",
                  minHeight: "60px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "16px",
                  padding: "0 22px",
                  border: 0,
                  background: "transparent",
                  font: "inherit",
                  fontSize: "16px",
                  fontWeight: 700,
                  color: "#012C5F",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                {faq.question}
                <span aria-hidden="true" style={{ fontSize: "22px", color: "#DC7E2E" }}>
                  {faqSign(isOpen)}
                </span>
              </button>
              {isOpen && (
                <p
                  data-testid={`pricing-faq-answer-${index}`}
                  style={{ margin: 0, padding: "0 22px 20px", fontSize: "15px", lineHeight: 1.65, color: "#4B5563" }}
                >
                  {faq.answer}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
