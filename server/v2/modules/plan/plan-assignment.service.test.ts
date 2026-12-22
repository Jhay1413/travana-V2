import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./plan.repository", () => ({ planRepository: { findByCode: vi.fn() } }));

import { requireAssignablePlan } from "./plan-assignment.service";
import { planRepository } from "./plan.repository";

beforeEach(() => vi.resetAllMocks());

describe("requireAssignablePlan", () => {
  it("returns an active plan", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "growth", isActive: true } as never);
    await expect(requireAssignablePlan("growth")).resolves.toMatchObject({ code: "growth" });
  });

  it("400s for a code that is not in the plans table", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    await expect(requireAssignablePlan("ultra")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("422s for an archived plan", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "old", isActive: false } as never);
    await expect(requireAssignablePlan("old")).rejects.toMatchObject({ statusCode: 422 });
  });
});
