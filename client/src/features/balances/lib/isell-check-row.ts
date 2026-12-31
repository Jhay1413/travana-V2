export interface IsellRowButton {
  label: string;
  disabled: boolean;
  /** Why the button cannot be pressed at all; shown on hover. */
  tooltip: string | null;
  ariaLabel: string;
}

/** The "Check iSell" button on a Balances row. The server enforces set-up, access and the wait between requests. */
export function isellRowButton(input: { clientName: string; hasHaysRef: boolean; pending: boolean; requested: boolean }): IsellRowButton {
  const { clientName } = input;
  const idle = { label: "Check iSell", ariaLabel: `Check iSell for ${clientName}` };
  if (!input.hasHaysRef) return { ...idle, disabled: true, tooltip: "Add a HAY reference to this booking first" };
  if (input.pending) return { label: "Requesting...", ariaLabel: `Requesting an iSell check for ${clientName}`, disabled: true, tooltip: null };
  if (input.requested) return { label: "Requested", ariaLabel: `iSell check requested for ${clientName}`, disabled: true, tooltip: null };
  return { ...idle, disabled: false, tooltip: null };
}
