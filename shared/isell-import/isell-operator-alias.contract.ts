// "Remembered iSell operators": the agency's staff pick a tour operator once for an iSell supplier name and Travana remembers it.

export const ISELL_OPERATOR_ALIAS_ROLES = ["org_admin", "branch_manager"] as const;

export const ISELL_OPERATOR_ALIAS_LIMITS = { supplierTextMax: 200 } as const;

export const ISELL_OPERATOR_PICK_MESSAGE = "Pick the operator once — Travana will remember it for next time.";

export interface IsellOperatorAliasView {
  id: string;
  /** The supplier name as iSell showed it. */
  supplierText: string;
  operatorId: string;
  operatorName: string;
  createdAt: string;
}

export interface RememberIsellOperatorInput {
  supplierText: string;
  tourOperatorId: string;
}
