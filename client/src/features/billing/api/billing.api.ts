import axiosClient from "@/api/client/axios-client";
import { BILLING_ENDPOINTS } from "@/api/endpoints";
import type {
  BillingDetails,
  BillingDetailsInput,
  BillingInvoiceArchive,
  BillingInvoiceDetail,
  BillingInvoiceList,
  BillingOverview,
  BillingPaymentMethodItem,
  BillingRedirect,
  BillingStatusLight,
  BillingUpcomingInvoice,
  BillingUsage,
  InvoiceEmailed,
  PaymentMethodDefaulted,
  PaymentMethodSetupType,
  PlanCancelScheduled,
  PlanChangeApplied,
  PlanChangeInput,
  PlanChangePreview,
  PlanPaused,
  PromoApplied,
  PublicPlan,
} from "../types";

// The shared axios client's response interceptor already unwraps the server's { data: X } envelope, so every call
// here types the response as the payload itself (see api/client/interceptors.ts).
export const billingApi = {
  overview: async (): Promise<BillingOverview> => {
    const { data } = await axiosClient.get<BillingOverview>(BILLING_ENDPOINTS.overview);
    return data;
  },
  status: async (): Promise<BillingStatusLight> => {
    const { data } = await axiosClient.get<BillingStatusLight>(BILLING_ENDPOINTS.status);
    return data;
  },
  usage: async (): Promise<BillingUsage> => {
    const { data } = await axiosClient.get<BillingUsage>(BILLING_ENDPOINTS.usage);
    return data;
  },
  plans: async (): Promise<PublicPlan[]> => {
    const { data } = await axiosClient.get<PublicPlan[]>(BILLING_ENDPOINTS.plans);
    return data;
  },
  invoices: async (year: number | null): Promise<BillingInvoiceList> => {
    const { data } = await axiosClient.get<BillingInvoiceList>(BILLING_ENDPOINTS.invoices, { params: year === null ? {} : { year } });
    return data;
  },
  upcomingInvoice: async (): Promise<BillingUpcomingInvoice | null> => {
    const { data } = await axiosClient.get<BillingUpcomingInvoice | null>(BILLING_ENDPOINTS.upcomingInvoice);
    return data;
  },
  invoice: async (id: string): Promise<BillingInvoiceDetail> => {
    const { data } = await axiosClient.get<BillingInvoiceDetail>(BILLING_ENDPOINTS.invoice(id));
    return data;
  },
  invoiceArchive: async (year: number): Promise<BillingInvoiceArchive> => {
    const { data } = await axiosClient.get<BillingInvoiceArchive>(BILLING_ENDPOINTS.invoiceArchive, { params: { year } });
    return data;
  },
  paymentMethods: async (): Promise<BillingPaymentMethodItem[]> => {
    const { data } = await axiosClient.get<BillingPaymentMethodItem[]>(BILLING_ENDPOINTS.paymentMethods);
    return data;
  },

  // ---- Changes (the server refuses all of them while a Super Admin is signed in as the agency) ----
  checkout: async (input: PlanChangeInput): Promise<BillingRedirect> => {
    const { data } = await axiosClient.post<BillingRedirect>(BILLING_ENDPOINTS.checkout, input);
    return data;
  },
  previewPlan: async (input: PlanChangeInput): Promise<PlanChangePreview> => {
    const { data } = await axiosClient.post<PlanChangePreview>(BILLING_ENDPOINTS.planPreview, input);
    return data;
  },
  changePlan: async (input: PlanChangeInput): Promise<PlanChangeApplied> => {
    const { data } = await axiosClient.post<PlanChangeApplied>(BILLING_ENDPOINTS.plan, input);
    return data;
  },
  cancelPendingChange: async (): Promise<void> => {
    await axiosClient.delete(BILLING_ENDPOINTS.planPending);
  },
  setupPaymentMethod: async (type: PaymentMethodSetupType): Promise<BillingRedirect> => {
    const { data } = await axiosClient.post<BillingRedirect>(BILLING_ENDPOINTS.paymentMethodSetup, { type });
    return data;
  },
  makeDefault: async (paymentMethodId: string): Promise<PaymentMethodDefaulted> => {
    const { data } = await axiosClient.post<PaymentMethodDefaulted>(BILLING_ENDPOINTS.paymentMethodDefault(paymentMethodId));
    return data;
  },
  saveDetails: async (input: BillingDetailsInput): Promise<BillingDetails> => {
    const { data } = await axiosClient.patch<BillingDetails>(BILLING_ENDPOINTS.details, input);
    return data;
  },
  applyPromo: async (code: string): Promise<PromoApplied> => {
    const { data } = await axiosClient.post<PromoApplied>(BILLING_ENDPOINTS.promo, { code });
    return data;
  },
  pause: async (): Promise<PlanPaused> => {
    const { data } = await axiosClient.post<PlanPaused>(BILLING_ENDPOINTS.pause);
    return data;
  },
  resume: async (): Promise<void> => {
    await axiosClient.post(BILLING_ENDPOINTS.resume);
  },
  cancel: async (): Promise<PlanCancelScheduled> => {
    const { data } = await axiosClient.post<PlanCancelScheduled>(BILLING_ENDPOINTS.cancel);
    return data;
  },
  undoCancel: async (): Promise<void> => {
    await axiosClient.post(BILLING_ENDPOINTS.cancelUndo);
  },
  emailInvoice: async (invoiceId: string): Promise<InvoiceEmailed> => {
    const { data } = await axiosClient.post<InvoiceEmailed>(BILLING_ENDPOINTS.invoiceEmail(invoiceId));
    return data;
  },
};
