export interface PricingFaq {
  question: string;
  answer: string;
}

export const PRICING_FAQS: readonly PricingFaq[] = [
  {
    question: "Is there a contract?",
    answer: "[Monthly rolling or minimum term TBC.] You can move between plans as your team changes.",
  },
  {
    question: "Do my agents still get The Hub?",
    answer: "Yes. Every user on every plan has The Hub built in: community, Training Academy, deals and news.",
  },
  {
    question: "Can I move up or down a plan?",
    answer: "Yes. Start on Single Agent and move to Agency or Platinum when you add people. Your data comes with you.",
  },
  {
    question: "Can you bring my data across?",
    answer: "Yes. Clients, bookings and tour operators can be imported from CSV. Platinum includes a dedicated data import.",
  },
  {
    question: "What if I just want The Hub?",
    answer: "The Hub is free on its own for every verified UK travel agent. You only pay if you want the Platform.",
  },
];

/** The first question starts open. */
export const DEFAULT_OPEN_FAQ = 0;
/** The value of "nothing open". */
export const NO_OPEN_FAQ = -1;

/** One open at a time; toggling the open one closes it. */
export function toggleFaq(open: number, index: number): number {
  return open === index ? NO_OPEN_FAQ : index;
}

export function faqSign(isOpen: boolean): string {
  return isOpen ? "−" : "+";
}
