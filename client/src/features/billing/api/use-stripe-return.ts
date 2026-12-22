import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { parseStripeReturn, withoutStripeReturn } from "../lib/billing-messages";
import { pollUntil } from "../lib/poll";
import type { BillingOverview, BillingReporter } from "../types";
import { billingApi } from "./billing.api";
import { billingKeys } from "./use-billing-queries";

/** About thirty seconds in all: Stripe's webhook normally lands within a few. */
const CHECKOUT_POLL = { attempts: 15, delayMs: 2000 };
const SETUP_POLL = { attempts: 8, delayMs: 2000 };

const RUNNING = new Set<BillingOverview["status"]>(["active", "trialing", "past_due"]);

/**
 * Handles the owner coming back from Stripe's hosted page (`?checkout=success|cancel` or `?setup=success|cancel`). The
 * address is cleaned straight away so a reload does not repeat it. After a successful checkout the overview is re-read
 * until the plan is live (the webhook flips it), then the page says so.
 */
export function useStripeReturn(report: BillingReporter): void {
  const queryClient = useQueryClient();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const ret = parseStripeReturn(window.location.search);
    if (!ret) return;
    window.history.replaceState(null, "", `${window.location.pathname}${withoutStripeReturn(window.location.search)}${window.location.hash}`);

    const refresh = () => queryClient.invalidateQueries({ queryKey: billingKeys.all });
    const read = async (): Promise<BillingOverview> => {
      const overview = await billingApi.overview();
      queryClient.setQueryData(billingKeys.overview(), overview);
      return overview;
    };

    if (ret.kind === "checkout" && ret.result === "cancel") {
      report.success("Checkout was canceled. You haven’t been charged.");
      return;
    }
    if (ret.kind === "setup" && ret.result === "cancel") {
      report.success("Nothing changed. Your payment method is as it was.");
      return;
    }

    if (ret.kind === "checkout") {
      report.success("Confirming your payment…");
      void pollUntil(read, (o) => o.hasSubscription && RUNNING.has(o.status), CHECKOUT_POLL).then((live) => {
        void refresh();
        report.success(live ? `Your plan is active. Welcome to Travana${live.plan ? ` ${live.plan.name}` : ""}.` : "We’re still confirming your payment. This page will update when it arrives.");
      });
      return;
    }

    const before = queryClient.getQueryData<BillingOverview>(billingKeys.overview())?.paymentMethod?.label ?? null;
    report.success("Saving your payment method…");
    void pollUntil(read, (o) => (o.paymentMethod?.label ?? null) !== before, SETUP_POLL).then((changed) => {
      void refresh();
      report.success(changed ? "Your payment method is saved." : "Your payment method is being saved. It will show here in a moment.");
    });
  }, [queryClient, report]);
}
