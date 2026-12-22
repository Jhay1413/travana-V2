import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreatePlanInput, UpdatePlanInput } from "@shared/billing/plan.contract";
import { platformAdminPlansApi } from "./platform-admin-plans.api";
import { planKeys } from "@/features/organization/api/use-plan-queries";

export const adminPlanKeys = {
  all: ["platform-admin", "plans"] as const,
};

export function useAdminPlans() {
  return useQuery({ queryKey: adminPlanKeys.all, queryFn: platformAdminPlansApi.list });
}

/** Any plan change also refreshes the public list agencies read and the audit log. */
function useInvalidatePlans() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: adminPlanKeys.all });
    qc.invalidateQueries({ queryKey: planKeys.all });
    qc.invalidateQueries({ queryKey: ["platform-admin", "audit"] });
  };
}

export function useCreatePlan() {
  const invalidate = useInvalidatePlans();
  return useMutation({
    mutationFn: (input: CreatePlanInput) => platformAdminPlansApi.create(input),
    onSuccess: invalidate,
  });
}

export function useUpdatePlan() {
  const invalidate = useInvalidatePlans();
  return useMutation({
    mutationFn: ({ code, input }: { code: string; input: UpdatePlanInput }) => platformAdminPlansApi.update(code, input),
    onSuccess: invalidate,
  });
}

export function useStripeStatus() {
  return useQuery({ queryKey: [...adminPlanKeys.all, "stripe-status"], queryFn: platformAdminPlansApi.stripeStatus });
}

export function useSyncPlanToStripe() {
  const invalidate = useInvalidatePlans();
  return useMutation({
    mutationFn: (code: string) => platformAdminPlansApi.syncStripe(code),
    onSuccess: invalidate,
  });
}

export function useArchivePlan() {
  const invalidate = useInvalidatePlans();
  return useMutation({
    mutationFn: (code: string) => platformAdminPlansApi.archive(code),
    onSuccess: invalidate,
  });
}
