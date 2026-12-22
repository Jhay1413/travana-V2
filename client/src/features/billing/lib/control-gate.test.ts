import { describe, it, expect } from "vitest";
import { CANCEL_PENDING_TITLE, VIEW_ONLY_TITLE, controlGate, planChangeGate } from "./control-gate";

const stripe = { viewOnly: false, configured: true, billingMode: "stripe" as const };

describe("controlGate", () => {
  it("a Stripe agency on a configured server may use every control", () => {
    expect(controlGate(stripe)).toEqual({ disabled: false, title: undefined });
  });

  it("a Super Admin signed in as the agency is view only, whatever else is true", () => {
    const gate = controlGate({ ...stripe, viewOnly: true });
    expect(gate).toEqual({ disabled: true, title: VIEW_ONLY_TITLE });
    expect(controlGate({ ...stripe, viewOnly: true, billingMode: "manual" }).title).toBe(VIEW_ONLY_TITLE);
    expect(controlGate({ ...stripe, viewOnly: true }, false).title).toBe(VIEW_ONLY_TITLE);
  });

  it("a Travana-managed agency cannot use Stripe controls but can still save billing details", () => {
    const manual = { ...stripe, billingMode: "manual" as const };
    expect(controlGate(manual).disabled).toBe(true);
    expect(controlGate(manual).title).toContain("managed by Travana");
    expect(controlGate(manual, false)).toEqual({ disabled: false, title: undefined });
  });

  it("with no Stripe key the Stripe controls are off, with a reason", () => {
    const gate = controlGate({ ...stripe, configured: false });
    expect(gate.disabled).toBe(true);
    expect(gate.title).toContain("isn’t available yet");
    expect(controlGate({ ...stripe, configured: false }, false).disabled).toBe(false);
  });
});

describe("planChangeGate", () => {
  const live = { ...stripe, cancelAtPeriodEnd: false, hasSubscription: true };

  it("is open for a running plan", () => {
    expect(planChangeGate(live)).toEqual({ disabled: false, title: undefined });
  });

  it("a plan that is set to end cannot be changed: the apply buttons say to undo the cancellation first", () => {
    const gate = planChangeGate({ ...live, cancelAtPeriodEnd: true });
    expect(gate).toEqual({ disabled: true, title: CANCEL_PENDING_TITLE });
    expect(CANCEL_PENDING_TITLE).toContain("Undo the cancellation first");
  });

  it("does not block choosing a first plan, and the view-only / managed reasons win", () => {
    expect(planChangeGate({ ...live, hasSubscription: false, cancelAtPeriodEnd: true }).disabled).toBe(false);
    expect(planChangeGate({ ...live, cancelAtPeriodEnd: true, viewOnly: true }).title).toBe(VIEW_ONLY_TITLE);
    expect(planChangeGate({ ...live, cancelAtPeriodEnd: true, billingMode: "manual" }).title).toContain("managed by Travana");
  });
});
