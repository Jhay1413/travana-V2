import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../utils/sendseven", () => ({ isPlatformConfigured: vi.fn(() => true), platformRequest: vi.fn() }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("../sendseven-webhook/sendseven-webhook.service", () => ({ sendsevenWebhookService: { connectWebhook: vi.fn() } }));
vi.mock("./conversation-integration.repository", () => ({ conversationIntegrationRepository: { findByOrg: vi.fn(), setTenantId: vi.fn() } }));

import { platformRequest } from "../../utils/sendseven";
import { organizationRepository } from "../organization/organization.repository";
import { sendsevenWebhookService } from "../sendseven-webhook/sendseven-webhook.service";
import { conversationIntegrationRepository } from "./conversation-integration.repository";
import { sendsevenProvisioningService } from "./sendseven-provisioning.service";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.mocked(conversationIntegrationRepository.findByOrg).mockResolvedValue(null);
  vi.mocked(organizationRepository.findById).mockResolvedValue({ id: "org-1", name: "Org", slug: "org" } as never);
  vi.mocked(sendsevenWebhookService.connectWebhook).mockResolvedValue({ endpointId: "e", url: "u" });
  vi.mocked(platformRequest).mockResolvedValue({ id: "tenant-1" });
});

describe("sendsevenProvisioningService.provisionForOrg", () => {
  it("makes one tenant for calls made at the same time, and only the first reports creating it", async () => {
    const [a, b] = await Promise.all([
      sendsevenProvisioningService.provisionForOrg("org-1"),
      sendsevenProvisioningService.provisionForOrg("org-1"),
    ]);
    expect(platformRequest).toHaveBeenCalledTimes(1);
    expect(conversationIntegrationRepository.setTenantId).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ tenantId: "tenant-1", created: true });
    expect(b).toEqual({ tenantId: "tenant-1", created: false });
  });

  it("can be tried again after a failure", async () => {
    vi.mocked(platformRequest).mockRejectedValueOnce(new Error("down"));
    await expect(sendsevenProvisioningService.provisionForOrg("org-1")).rejects.toThrow("down");
    await expect(sendsevenProvisioningService.provisionForOrg("org-1")).resolves.toEqual({ tenantId: "tenant-1", created: true });
  });
});
