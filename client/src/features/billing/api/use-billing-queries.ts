import { useQuery } from "@tanstack/react-query";
import { billingApi } from "./billing.api";

export const billingKeys = {
  all: ["billing"] as const,
  overview: () => [...billingKeys.all, "overview"] as const,
  status: () => [...billingKeys.all, "status"] as const,
  usage: () => [...billingKeys.all, "usage"] as const,
  plans: () => [...billingKeys.all, "plans"] as const,
  invoices: (year: number | null) => [...billingKeys.all, "invoices", year] as const,
  upcoming: () => [...billingKeys.all, "invoices", "upcoming"] as const,
  invoice: (id: string) => [...billingKeys.all, "invoice", id] as const,
  paymentMethods: () => [...billingKeys.all, "payment-methods"] as const,
};

export function useBillingOverview() {
  return useQuery({ queryKey: billingKeys.overview(), queryFn: billingApi.overview });
}

/**
 * The light status line. `enabled` keeps it off for everyone who is not the owner. `refetchMs` makes it poll (the lock
 * screen uses it to notice that the owner has paid).
 */
export function useBillingStatus(enabled: boolean, refetchMs?: number) {
  return useQuery({
    queryKey: billingKeys.status(),
    queryFn: billingApi.status,
    enabled,
    // A polling caller wants the truth now (not a cached "not locked" from before the lock); the banner can reuse a minute.
    staleTime: refetchMs ? 0 : 60_000,
    retry: false,
    ...(refetchMs ? { refetchInterval: refetchMs } : {}),
  });
}

export function useBillingUsage() {
  return useQuery({ queryKey: billingKeys.usage(), queryFn: billingApi.usage });
}

/** Only loaded once the plan chooser is opened. */
export function useBillingPlans(enabled: boolean) {
  return useQuery({ queryKey: billingKeys.plans(), queryFn: billingApi.plans, enabled });
}

/** One year of invoices; null asks for the current year. */
export function useBillingInvoices(year: number | null) {
  return useQuery({ queryKey: billingKeys.invoices(year), queryFn: () => billingApi.invoices(year) });
}

export function useUpcomingInvoice(enabled: boolean) {
  return useQuery({ queryKey: billingKeys.upcoming(), queryFn: billingApi.upcomingInvoice, enabled });
}

/** The agency's saved cards and Direct Debits (empty until it has a Stripe customer). Only asked for Stripe agencies. */
export function usePaymentMethods(enabled: boolean) {
  return useQuery({ queryKey: billingKeys.paymentMethods(), queryFn: billingApi.paymentMethods, enabled });
}

export function useBillingInvoice(id: string | null) {
  return useQuery({ queryKey: billingKeys.invoice(id ?? ""), queryFn: () => billingApi.invoice(id as string), enabled: id !== null });
}
