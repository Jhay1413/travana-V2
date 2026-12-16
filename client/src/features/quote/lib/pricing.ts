/**
 * Pricing arithmetic shared by the quote and booking forms.
 *
 * Commission = price × operator % − discount + service charge. The discount is
 * taken off the commission (not the price) and the service charge is added to
 * it. Price per person = (price − discount + service charge) / (adults +
 * children).
 */

export type PricingField = "price" | "discount" | "serviceCharge";

export interface PricingSnapshot {
  /** Values as they were BEFORE the edit being applied. */
  price: number;
  discount: number;
  serviceCharge: number;
  commission: number;
  adults: number;
  children: number;
  /** Operator commission %, or null when the operator has none set. */
  operatorCommissionPct: number | null;
  /** Cost of the extras NOT included in the package; counts towards price per person. Defaults to 0. */
  extrasTotal?: number;
}

export interface PricingResult {
  /** New commission, or null when the edit leaves it unchanged. */
  commission: number | null;
  pricePerPerson: number;
}

const round2 = (n: number) => parseFloat(n.toFixed(2));

const num = (v: unknown) => Number(v) || 0;

/** Operator commission percentage from a tour-operator lookup row, or null. */
export function operatorCommissionPct(
  op: { commission_percentage?: string | number | null } | undefined,
): number | null {
  if (op?.commission_percentage == null) return null;
  const pct = parseFloat(String(op.commission_percentage));
  return Number.isNaN(pct) ? null : pct;
}

/** Commission for a freshly chosen operator, given the current price fields. */
export function commissionForOperator(
  pct: number,
  price: unknown,
  discount: unknown,
  serviceCharge: unknown,
): number {
  return round2((num(price) * pct) / 100 - num(discount) + num(serviceCharge));
}

/**
 * The deal finder's per-person price: the total price alone (no discount, service charge or extras, which that form
 * does not show) divided by adults plus children, 2 d.p. Null with no price or nobody travelling.
 * The Community card and the form's "per person" line both read this, so they cannot disagree.
 */
export function totalPerTraveller(price: unknown, adults: unknown, children: unknown): number | null {
  const total = num(price);
  const travellers = num(adults) + num(children);
  if (total <= 0 || travellers <= 0) return null;
  return round2(total / travellers);
}

/**
 * Price per person = (price − discount + service charge) / (adults + children).
 * The single source of truth for this arithmetic — used by both the manual
 * price/discount/service-charge edit handlers (via `recomputePricing` below)
 * and the reactive effect that recomputes it whenever price, discount, service
 * charge or traveller counts change (including a deal import setting them
 * programmatically). Returns 0 rather than dividing by zero when there are no
 * travellers yet.
 */
export function pricePerPersonFor(
  price: unknown,
  discount: unknown,
  serviceCharge: unknown,
  adults: unknown,
  children: unknown,
  /** Cost of the extras NOT included in the package; part of what each traveller pays. */
  extrasTotal: unknown = 0,
): number {
  const total = num(adults) + num(children);
  if (total <= 0) return 0;
  const netPrice = num(price) - num(discount) + num(serviceCharge) + num(extrasTotal);
  return round2(netPrice / total);
}

/**
 * Recompute commission and price-per-person after one of the price fields
 * changes. `prev` must be captured before the form value is updated so the
 * no-operator delta path can compare old and new discount / service charge.
 */
export function recomputePricing(
  field: PricingField,
  nextValue: number,
  prev: PricingSnapshot,
): PricingResult {
  const nextPrice = field === "price" ? nextValue : prev.price;
  const nextDiscount = field === "discount" ? nextValue : prev.discount;
  const nextServiceCharge = field === "serviceCharge" ? nextValue : prev.serviceCharge;

  let commission: number | null = null;
  if (prev.operatorCommissionPct != null && nextPrice > 0) {
    commission = round2((nextPrice * prev.operatorCommissionPct) / 100 - nextDiscount + nextServiceCharge);
  } else if (field === "discount" || field === "serviceCharge") {
    // No operator base to recompute from — adjust the existing commission by
    // the change: discount is deducted, service charge is added.
    const delta = field === "discount" ? prev.discount - nextDiscount : nextServiceCharge - prev.serviceCharge;
    commission = round2(prev.commission + delta);
  }

  const pricePerPerson = pricePerPersonFor(nextPrice, nextDiscount, nextServiceCharge, prev.adults, prev.children, prev.extrasTotal);

  return { commission, pricePerPerson };
}
