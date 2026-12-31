import sharp from "sharp";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./agency-profile.repository", () => ({
  agencyProfileRepository: { findByOrgId: vi.fn(), save: vi.fn() },
}));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findBySlug: vi.fn() } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordFromRequest: vi.fn() } }));
const send = vi.hoisted(() => vi.fn());
vi.mock("../../config/s3", () => ({ s3Client: { send }, S3_BUCKET: "bucket" }));

import { activityLogService } from "../activity-log/activity-log.service";
import { organizationRepository } from "../organization/organization.repository";
import { agencyProfileRepository } from "./agency-profile.repository";
import { agencyProfileService as service } from "./agency-profile.service";

const DATA_LOGO = "data:image/png;base64,AAAA";
const OWN = "/api/v2/files/img?key=org-branding%2Fo1%2Flogo.png";

const row = (over: Record<string, unknown> = {}) => ({
  name: "Acme",
  slug: "acme",
  brandColor: "#112233",
  logoUrl: DATA_LOGO,
  settings: { profile: { phone: "0191", website: "old.example" }, billing: { vatNumber: "B1" } },
  ...over,
});

const saved = () => vi.mocked(agencyProfileRepository.save).mock.calls[0];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValue(row());
  vi.mocked(organizationRepository.findBySlug).mockResolvedValue(null);
});

describe("get", () => {
  it("returns every key (null when unset), keeps legacy values, leaves out billing and scores completeness", async () => {
    const result = await service.get("o1");
    expect(result.settings.profile).toMatchObject({ phone: "0191", website: "old.example", tagline: null });
    expect(result.settings.branding).toMatchObject({ iconUrl: null, headingFont: null, hubThemeEnabled: false });
    expect(result.settings).not.toHaveProperty("billing");
    expect(result.completeness).toMatchObject({ done: 1, total: 12 });
  });

  it("404s when the organisation is missing", async () => {
    vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValue(null);
    await expect(service.get("o1")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("update: images", () => {
  it("accepts this agency's own upload and null", async () => {
    await service.update("o1", { logoUrl: OWN, settings: { branding: { iconUrl: "/api/v2/files/img?key=org-branding/o1/i.png" } } });
    expect(saved()[1].columns).toEqual({ logoUrl: OWN });
    vi.mocked(agencyProfileRepository.save).mockClear();
    await service.update("o1", { logoUrl: null });
    expect(saved()[1].columns).toEqual({ logoUrl: null });
  });

  it("rejects another agency's key, other prefixes, external and data: URLs, and query tricks", async () => {
    for (const url of [
      "/api/v2/files/img?key=org-branding%2Fo2%2Flogo.png",
      "/api/v2/files/img?key=org-branding%2Fo1%2F",
      "/api/v2/files/img?key=org-branding%2Fo1%2F..%2Fo2%2Fa.png",
      "/api/v2/files/img?key=quote-images%2Fa.png",
      "/api/v2/files/img?key=org-branding/o1/a.png&key=client-files/x",
      "https://evil.example/logo.png",
      "data:image/png;base64,BBBB",
    ]) {
      await expect(service.update("o1", { logoUrl: url }), url).rejects.toMatchObject({ statusCode: 400 });
      await expect(service.update("o1", { settings: { branding: { badgeUrl: url } } }), url).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(agencyProfileRepository.save).not.toHaveBeenCalled();
  });

  it("lets a stored data: logo pass back only when unchanged, without writing it", async () => {
    await service.update("o1", { logoUrl: DATA_LOGO, name: "Acme Travel" });
    expect(saved()[1].columns).toEqual({ name: "Acme Travel" });
  });
});

describe("update: merge, theme and audit", () => {
  it("writes only the changed keys per section and audits their names, never values", async () => {
    await service.update("o1", {
      name: "Acme",
      settings: { profile: { phone: "0191", website: "", tagline: "Hello" }, legal: { termsUrl: "https://a.example/t" } },
    });
    expect(saved()).toEqual([
      "o1",
      { columns: {}, sections: { profile: { website: null, tagline: "Hello" }, legal: { termsUrl: "https://a.example/t" } } },
    ]);
    const [entry, overrides] = vi.mocked(activityLogService.recordFromRequest).mock.calls[0];
    expect(entry).toMatchObject({ action: "settings.agency.update", entityId: "o1" });
    expect(entry.metadata).toEqual({ fields: ["profile.website", "profile.tagline", "legal.termsUrl"] });
    expect(overrides).toEqual({ orgId: "o1" });
  });

  it("switches the hub theme on when a theme value changes, whatever the client sends", async () => {
    await service.update("o1", { settings: { branding: { buttonColor: "#000000", hubThemeEnabled: false } } });
    expect(saved()[1].sections.branding).toEqual({ buttonColor: "#000000", hubThemeEnabled: true });

    vi.mocked(agencyProfileRepository.save).mockClear();
    await service.update("o1", { brandColor: "#445566" });
    expect(saved()[1]).toEqual({ columns: { brandColor: "#445566" }, sections: { branding: { hubThemeEnabled: true } } });
  });

  it("does not switch the theme on for other saves", async () => {
    await service.update("o1", { settings: { profile: { town: "Durham" }, branding: {} } });
    expect(saved()[1].sections.branding).toBeUndefined();
  });

  it("switches it on for each theme field, including clearing one", async () => {
    vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValue(row({ settings: { branding: { textColor: "#000000" } } }));
    for (const branding of [{ buttonColor: "#111111" }, { textColor: null }, { headingFont: "inter" }]) {
      vi.mocked(agencyProfileRepository.save).mockClear();
      await service.update("o1", { settings: { branding } });
      expect(saved()[1].sections.branding, JSON.stringify(branding)).toEqual({ ...branding, hubThemeEnabled: true });
    }
  });

  it("leaves the theme off when the same values are sent again or only a picture changes", async () => {
    vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValue(
      row({ settings: { branding: { buttonColor: "#AABBCC", textColor: "#000000", headingFont: "inter" } } }),
    );
    await service.update("o1", {
      brandColor: "#112233",
      settings: { branding: { buttonColor: "#AABBCC", textColor: "#000000", headingFont: "inter", hubThemeEnabled: true } },
    });
    expect(agencyProfileRepository.save).not.toHaveBeenCalled();
    await service.update("o1", { logoUrl: OWN, brandColor: "#112233" });
    expect(saved()[1]).toEqual({ columns: { logoUrl: OWN }, sections: {} });
  });

  it("writes and logs nothing when nothing changed", async () => {
    await service.update("o1", { name: "Acme", settings: { profile: { phone: "0191" } } });
    expect(agencyProfileRepository.save).not.toHaveBeenCalled();
    expect(activityLogService.recordFromRequest).not.toHaveBeenCalled();
  });

  it("re-parses the body and refuses unknown keys", async () => {
    await expect(service.update("o1", { settings: { billing: {} } })).rejects.toMatchObject({ statusCode: 400 });
    expect(agencyProfileRepository.save).not.toHaveBeenCalled();
  });
});

describe("update: slug", () => {
  it("409s when another agency has it", async () => {
    vi.mocked(organizationRepository.findBySlug).mockResolvedValue({ id: "o2" } as never);
    await expect(service.update("o1", { slug: "taken" })).rejects.toMatchObject({ statusCode: 409 });
    expect(agencyProfileRepository.save).not.toHaveBeenCalled();
  });

  it("409s when the unique constraint wins a race", async () => {
    vi.mocked(agencyProfileRepository.save).mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "23505" }));
    await expect(service.update("o1", { slug: "taken" })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("saves a free one and does not look up an unchanged one", async () => {
    await service.update("o1", { slug: "acme" });
    expect(organizationRepository.findBySlug).not.toHaveBeenCalled();
    await service.update("o1", { slug: "acme-new" });
    expect(saved()[1].columns).toEqual({ slug: "acme-new" });
  });
});

describe("update: replaced and legacy images", () => {
  const key = (name: string) => `org-branding/o1/${name}`;
  const url = (name: string) => `/api/v2/files/img?key=${encodeURIComponent(key(name))}`;
  const sent = (command: string): string[] =>
    send.mock.calls.filter(([c]) => c.constructor.name === command).map(([c]) => c.input.Key);
  const deletedKeys = () => sent("DeleteObjectCommand");
  const uploadedKeys = () => sent("PutObjectCommand");
  // A real 1x1 PNG.
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({});
  });

  const stored = (before: Record<string, unknown>, after: Record<string, unknown>) =>
    vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValueOnce(row(before)).mockResolvedValueOnce(row(after));

  it("deletes a replaced or cleared upload, but not one another field still shows", async () => {
    stored(
      { logoUrl: url("logo/old.png"), settings: { branding: { iconUrl: url("icon/old.png"), badgeUrl: url("logo/old.png") } } },
      { logoUrl: url("logo/new.png"), settings: { branding: { iconUrl: null, badgeUrl: url("logo/old.png") } } },
    );
    await service.update("o1", { logoUrl: url("logo/new.png"), settings: { branding: { iconUrl: null } } });
    expect(deletedKeys()).toEqual([key("icon/old.png")]);
  });

  it("never deletes outside the agency's own prefix, and a failed delete does not fail the save", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    stored({ logoUrl: "/api/v2/files/img?key=org-branding%2Fo2%2Fa.png" }, { logoUrl: null });
    await service.update("o1", { logoUrl: null });
    expect(send).not.toHaveBeenCalled();
    stored({ logoUrl: url("logo/old.png") }, { logoUrl: null });
    send.mockRejectedValueOnce(new Error("s3 down"));
    await expect(service.update("o1", { logoUrl: null })).resolves.toMatchObject({ logoUrl: null });
  });

  it("uploads an unchanged data: logo and icon and saves the proxy URLs", async () => {
    vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValue(row({ logoUrl: PNG, settings: { branding: { iconUrl: PNG } } }));
    await service.update("o1", { logoUrl: PNG, settings: { branding: { iconUrl: PNG } } });
    const [logoKey, iconKey] = uploadedKeys();
    expect(logoKey).toMatch(/^org-branding\/o1\/logo\/.+\.png$/);
    expect(iconKey).toMatch(/^org-branding\/o1\/icon\/.+\.png$/);
    expect(saved()[1]).toEqual({
      columns: { logoUrl: `/api/v2/files/img?key=${encodeURIComponent(logoKey)}` },
      sections: { branding: { iconUrl: `/api/v2/files/img?key=${encodeURIComponent(iconKey)}` } },
    });
  });

  it("saves the rest when an old data: logo cannot be converted", async () => {
    await service.update("o1", { logoUrl: DATA_LOGO, name: "Acme Travel" });
    expect(send).not.toHaveBeenCalled();
    expect(saved()[1].columns).toEqual({ name: "Acme Travel" });
  });

  it("removes the converted copy again when the save fails", async () => {
    vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValue(row({ logoUrl: PNG }));
    vi.mocked(agencyProfileRepository.save).mockRejectedValueOnce(new Error("db down"));
    await expect(service.update("o1", { logoUrl: PNG })).rejects.toThrow("db down");
    expect(uploadedKeys()).toHaveLength(1);
    expect(deletedKeys()).toEqual(uploadedKeys());
  });
});

describe("uploadImage", () => {
  const svg = (w: number, h: number) =>
    Buffer.from(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><script>alert(1)</script><rect width="${w}" height="${h}" fill="red"/></svg>`);
  const png = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: "#ff0000" } }).png().toBuffer();
  const put = () => send.mock.calls[0][0].input as { Key: string; ContentType: string; Body: Buffer };

  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({});
  });

  it("stores a raster under the agency's own slot, and does not touch the profile", async () => {
    const buffer = await png(600, 600);
    const result = await service.uploadImage("o1", "icon", { buffer });
    expect(put().Key).toMatch(/^org-branding\/o1\/icon\/\d+-[0-9a-f-]+\.png$/);
    expect(await sharp(put().Body).metadata()).toMatchObject({ format: "png", width: 600, height: 600 });
    expect(result).toEqual({ url: `/api/v2/files/img?key=${encodeURIComponent(put().Key)}`, width: 600, height: 600, warnings: [] });
    expect(agencyProfileRepository.save).not.toHaveBeenCalled();
  });

  it("keeps the type of a JPEG and a WebP", async () => {
    for (const [format, ext] of [["jpeg", "jpg"], ["webp", "webp"]] as const) {
      send.mockClear();
      const buffer = await sharp(await png(20, 10))[format]().toBuffer();
      await service.uploadImage("o1", "logo", { buffer });
      expect(put().ContentType).toBe(`image/${format}`);
      expect(put().Key.endsWith(`.${ext}`)).toBe(true);
    }
  });

  it("strips photo metadata (EXIF, GPS) and applies the rotation", async () => {
    const buffer = await sharp(await png(40, 20))
      .jpeg()
      .withExif({ IFD0: { Copyright: "Jo Bloggs" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(buffer).metadata()).exif).toBeDefined();

    const result = await service.uploadImage("o1", "logo", { buffer });

    const meta = await sharp(put().Body).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    // Orientation 6 is a quarter turn: 40 × 20 on disk is shown as 20 × 40.
    expect([meta.width, meta.height]).toEqual([20, 40]);
    expect(result).toMatchObject({ width: 20, height: 40 });
    expect(put().Body.includes("Jo Bloggs")).toBe(false);
  });

  it("shrinks a large raster to 4096 on its long side", async () => {
    const result = await service.uploadImage("o1", "logo", { buffer: await png(5000, 100) });
    expect(result).toMatchObject({ width: 4096, height: 82 });
    expect(await sharp(put().Body).metadata()).toMatchObject({ width: 4096, height: 82 });
  });

  it("refuses an image of more than 40 million pixels without storing it", async () => {
    const buffer = await png(7000, 6000);
    await expect(service.uploadImage("o1", "logo", { buffer })).rejects.toMatchObject({ statusCode: 400 });
    expect(send).not.toHaveBeenCalled();
  }, 30_000);

  it("turns an SVG into a PNG no bigger than 2048 on the long side", async () => {
    for (const [w, h] of [[300, 75], [9000, 2250]]) {
      send.mockClear();
      const result = await service.uploadImage("o1", "emailHeader", { buffer: svg(w, h) });
      expect(put().ContentType).toBe("image/png");
      expect(put().Body.subarray(1, 4).toString()).toBe("PNG");
      expect(result).toMatchObject({ width: 2048, height: 512, warnings: [] });
    }
  });

  it("refuses HTML named as a picture, a GIF, a broken SVG and no file", async () => {
    for (const buffer of [Buffer.from("<html><svg/></html>"), Buffer.from("GIF89a"), Buffer.from("<svg><not-closed"), Buffer.alloc(0)]) {
      await expect(service.uploadImage("o1", "logo", { buffer })).rejects.toMatchObject({
        statusCode: 400,
        message: "Use a PNG, JPG, WebP or SVG image.",
      });
    }
    await expect(service.uploadImage("o1", "logo", undefined)).rejects.toMatchObject({ statusCode: 400 });
    expect(send).not.toHaveBeenCalled();
  });

  it("warns about shape and size without blocking", async () => {
    const icon = "Icon should be square and at least 512 × 512.";
    const header = "Email header works best at 1200 × 300.";
    const share = "Sharing image works best at 1200 × 630.";
    const cases = [
      ["icon", 512, 512, []], ["icon", 300, 300, [icon]], ["icon", 800, 600, [icon]],
      ["badge", 100, 100, []], ["badge", 200, 100, [icon]],
      ["emailHeader", 1200, 300, []], ["emailHeader", 800, 200, [header]], ["emailHeader", 1200, 600, [header]],
      ["shareImage", 1200, 630, []], ["shareImage", 600, 315, [share]], ["shareImage", 1200, 1200, [share]],
      ["logo", 10, 10, []], ["logoDark", 10, 90, []],
    ] as const;
    for (const [slot, width, height, warnings] of cases) {
      const result = await service.uploadImage("o1", slot, { buffer: await png(width, height) });
      expect(result.warnings, `${slot} ${width}x${height}`).toEqual(warnings);
    }
  });
});

describe("deleteStagedImage", () => {
  const url = "/api/v2/files/img?key=org-branding%2Fo1%2Flogo%2Fstaged.png";

  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({});
  });

  it("deletes an unsaved upload of the caller's own", async () => {
    await service.deleteStagedImage("o1", url);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].input.Key).toBe("org-branding/o1/logo/staged.png");
  });

  it("404s another agency's, other prefixes and other URLs", async () => {
    for (const bad of [
      "/api/v2/files/img?key=org-branding%2Fo2%2Fa.png",
      "/api/v2/files/img?key=client-files%2Fa.pdf",
      "https://evil.example/a.png",
      "data:image/png;base64,AAAA",
    ]) {
      await expect(service.deleteStagedImage("o1", bad), bad).rejects.toMatchObject({ statusCode: 404 });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("400s an image a saved field shows, however the URL is encoded", async () => {
    for (const over of [{ logoUrl: url }, { settings: { branding: { shareImageUrl: decodeURIComponent(url) } } }]) {
      vi.mocked(agencyProfileRepository.findByOrgId).mockResolvedValueOnce(row(over));
      await expect(service.deleteStagedImage("o1", url)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(send).not.toHaveBeenCalled();
  });
});
