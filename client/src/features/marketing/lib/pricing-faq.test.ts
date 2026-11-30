import { describe, expect, it } from "vitest";
import { DEFAULT_OPEN_FAQ, NO_OPEN_FAQ, PRICING_FAQS, faqSign, toggleFaq } from "./pricing-faq";

describe("pricing FAQ", () => {
  it("has the five questions of the design", () => {
    expect(PRICING_FAQS).toHaveLength(5);
    expect(PRICING_FAQS[0].question).toBe("Is there a contract?");
  });

  it("starts with the first question open", () => {
    expect(DEFAULT_OPEN_FAQ).toBe(0);
  });

  it("opens another question and closes the previous one", () => {
    expect(toggleFaq(0, 2)).toBe(2);
    expect(toggleFaq(2, 4)).toBe(4);
  });

  it("closes the open question when it is clicked again", () => {
    expect(toggleFaq(0, 0)).toBe(NO_OPEN_FAQ);
    expect(toggleFaq(3, 3)).toBe(NO_OPEN_FAQ);
  });

  it("opens a question when none is open", () => {
    expect(toggleFaq(NO_OPEN_FAQ, 1)).toBe(1);
  });

  it("holds a single open index, so at most one question is open", () => {
    let open = DEFAULT_OPEN_FAQ;
    for (const click of [1, 3, 3, 0, 4]) {
      open = toggleFaq(open, click);
      expect(PRICING_FAQS.filter((_, index) => index === open).length).toBeLessThanOrEqual(1);
    }
  });

  it("shows a minus when open and a plus when closed", () => {
    expect(faqSign(true)).toBe("−");
    expect(faqSign(false)).toBe("+");
  });
});
