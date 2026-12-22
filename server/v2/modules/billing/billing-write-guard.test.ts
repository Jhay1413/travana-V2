import { describe, it, expect, vi } from "vitest";
import { refuseWhileImpersonating } from "./billing-write-guard";

describe("refuseWhileImpersonating", () => {
  it("lets the agency's own owner through", () => {
    const next = vi.fn();
    refuseWhileImpersonating({ impersonating: false } as never, {} as never, next);
    expect(next).toHaveBeenCalledWith();
  });

  it("lets a request with no impersonation flag through", () => {
    const next = vi.fn();
    refuseWhileImpersonating({} as never, {} as never, next);
    expect(next).toHaveBeenCalledWith();
  });

  it("refuses a Super Admin signed in as the agency with 403 BILLING_IMPERSONATION_READ_ONLY", () => {
    const next = vi.fn();
    refuseWhileImpersonating({ impersonating: true } as never, {} as never, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]![0]).toMatchObject({ statusCode: 403, code: "BILLING_IMPERSONATION_READ_ONLY" });
  });
});
