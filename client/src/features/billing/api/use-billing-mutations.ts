import { useMutation, useQueryClient } from "@tanstack/react-query";
import { billingApi } from "./billing.api";
import { billingKeys } from "./use-billing-queries";

/** After any change the whole Billing page is stale (plan card, usage, invoices, methods, details): reload it all. */
function useRefreshBilling() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: billingKeys.all });
}

/** Asks what a plan change would cost. A read in effect, so nothing is refreshed. */
export function usePreviewPlanChange() {
  return useMutation({ mutationFn: billingApi.previewPlan });
}

export function useChangePlan() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.changePlan, onSuccess: refresh });
}

export function useCancelPendingChange() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.cancelPendingChange, onSuccess: refresh });
}

/** Both return a Stripe page address; the caller sends the browser there, so nothing to refresh yet. */
export function useStartCheckout() {
  return useMutation({ mutationFn: billingApi.checkout });
}

export function useSetupPaymentMethod() {
  return useMutation({ mutationFn: billingApi.setupPaymentMethod });
}

export function useMakeDefaultMethod() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.makeDefault, onSuccess: refresh });
}

export function useSaveBillingDetails() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.saveDetails, onSuccess: refresh });
}

export function useApplyPromo() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.applyPromo, onSuccess: refresh });
}

export function usePausePlan() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.pause, onSuccess: refresh });
}

export function useResumePlan() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.resume, onSuccess: refresh });
}

export function useCancelPlan() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.cancel, onSuccess: refresh });
}

export function useUndoCancelPlan() {
  const refresh = useRefreshBilling();
  return useMutation({ mutationFn: billingApi.undoCancel, onSuccess: refresh });
}

export function useEmailInvoice() {
  return useMutation({ mutationFn: billingApi.emailInvoice });
}
