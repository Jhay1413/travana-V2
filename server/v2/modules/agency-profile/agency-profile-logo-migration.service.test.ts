import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("../../config/s3", () => ({ s3Client: { send }, S3_BUCKET: "bucket" }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findAll: vi.fn() } }));
vi.mock("./agency-profile.repository", () => ({ agencyProfileRepository: { replaceImage: vi.fn() } }));

import { organizationRepository } from "../organization/organization.repository";
import { agencyProfileRepository } from "./agency-profile.repository";
import { migrateOrgLogos } from "./agency-profile-logo-migration.service";

const SVG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')}`;
const org = (id: string, logoUrl: string | null, iconUrl: string | null = null) =>
  ({ id, name: id, logoUrl, settings: { branding: { iconUrl } } }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({});
  vi.mocked(agencyProfileRepository.replaceImage).mockResolvedValue(true);
  vi.mocked(organizationRepository.findAll).mockResolvedValue([
    org("a", SVG, SVG),
    org("b", "/api/v2/files/img?key=org-branding%2Fb%2Fx.png"),
    org("c", "data:image/png;base64,AAAA"),
  ]);
});

describe("migrateOrgLogos", () => {
  it("dry run reports what would change and writes nothing", async () => {
    const summary = await migrateOrgLogos({ apply: false });
    expect(summary.organisations).toBe(3);
    expect(summary.converted.map((c) => `${c.orgId}:${c.slot}`)).toEqual(["a:logo", "a:icon"]);
    expect(summary.failed).toMatchObject([{ orgId: "c", slot: "logo", reason: "not a readable image" }]);
    expect(send).not.toHaveBeenCalled();
    expect(agencyProfileRepository.replaceImage).not.toHaveBeenCalled();
  });

  it("apply uploads PNGs under the agency and swaps each value only while it is unchanged", async () => {
    await migrateOrgLogos({ apply: true });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].input.ContentType).toBe("image/png");
    expect(vi.mocked(agencyProfileRepository.replaceImage).mock.calls).toEqual([
      ["a", "logo", SVG, expect.stringContaining("org-branding%2Fa%2Flogo%2F")],
      ["a", "icon", SVG, expect.stringContaining("org-branding%2Fa%2Ficon%2F")],
    ]);
  });

  it("counts a value changed meanwhile as skipped and removes its upload", async () => {
    vi.mocked(agencyProfileRepository.replaceImage).mockResolvedValueOnce(false);
    const summary = await migrateOrgLogos({ apply: true });
    expect(summary.skipped.map((s) => s.slot)).toEqual(["logo"]);
    expect(summary.converted.map((s) => s.slot)).toEqual(["icon"]);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("removes the upload and reports the failure when the write fails", async () => {
    vi.mocked(agencyProfileRepository.replaceImage).mockRejectedValue(new Error("db down"));
    const summary = await migrateOrgLogos({ apply: true });
    expect(summary.converted).toEqual([]);
    expect(summary.failed.filter((f) => f.reason === "db down")).toHaveLength(2);
    expect(send).toHaveBeenCalledTimes(4);
  });
});
