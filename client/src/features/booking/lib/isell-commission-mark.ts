// "Commission from iSell": after Fill from iSell the form's commission and price are iSell's Profit and Total Cost. The form's
// own auto-commission effect (price x operator %) must leave them alone, however late the operator list loads, until the staff
// change something themselves. Programmatic setValue calls carry no `type`; only a person's edit reports "change".

/**
 * Fields whose hand edit hands the commission back to the normal auto-calculation: the commission itself and the price. Picking an
 * operator or holiday type (which staff must do for anything iSell could not match) does NOT: iSell's Profit stays.
 */
const RESUMING_FIELDS: ReadonlySet<string> = new Set(["commission", "price"]);

export interface CommissionMark {
  set: () => void;
  isSet: () => boolean;
  /** Feed every form change here; returns true when this change cleared the mark. */
  onFieldChange: (name: string | undefined, type: string | undefined) => boolean;
}

export function createCommissionMark(): CommissionMark {
  let marked = false;
  return {
    set: () => {
      marked = true;
    },
    isSet: () => marked,
    onFieldChange: (name, type) => {
      if (!marked || type !== "change" || !name || !RESUMING_FIELDS.has(name)) return false;
      marked = false;
      return true;
    },
  };
}

export interface PriceInputs {
  tourOperatorId: string;
  price: number;
  discount: number;
  serviceCharge: number;
}

/**
 * A SAVED booking keeps its stored commission (which may be iSell's Profit) when its form is opened and saved: the
 * auto-calculation only starts once the operator, price, discount or service charge differs from what was loaded, and then
 * stays on.
 */
export function createSavedCommissionGuard(loaded: PriceInputs | null): (current: PriceInputs) => boolean {
  let open = loaded === null;
  return (current) => {
    open =
      open ||
      loaded === null ||
      current.tourOperatorId !== loaded.tourOperatorId ||
      current.price !== loaded.price ||
      current.discount !== loaded.discount ||
      current.serviceCharge !== loaded.serviceCharge;
    return open;
  };
}

/** Whether the auto-commission effect may write the commission now. */
export const mayAutoCalculateCommission = (mark: CommissionMark): boolean => !mark.isSet();
