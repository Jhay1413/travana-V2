import { describe, it, expect } from "vitest";
import { agencyImageSlotSchema, agencyProfilePatchSchema, toWhatsappDigits } from "./agency-profile.contract";

const parse = (body: unknown) => agencyProfilePatchSchema.safeParse(body);

describe("agencyProfilePatchSchema", () => {
  it("accepts an empty patch and partial sections, adding no keys", () => {
    expect(parse({}).success).toBe(true);
    const result = parse({ settings: { profile: { tagline: " Hi " } } });
    expect(result.success && result.data).toEqual({ settings: { profile: { tagline: "Hi" } } });
  });

  it("turns blank strings into null", () => {
    const result = parse({
      brandColor: "",
      logoUrl: " ",
      settings: { profile: { email: "", website: "  ", companyNumber: " " }, social: { facebook: "" } },
    });
    expect(result.success && result.data).toEqual({
      brandColor: null,
      logoUrl: null,
      settings: { profile: { email: null, website: null, companyNumber: null }, social: { facebook: null } },
    });
  });

  it("rejects unknown keys at every level", () => {
    for (const body of [
      { plan: "x" },
      { settings: { billing: {} } },
      { settings: { profile: { nope: "1" } } },
      { settings: { branding: { nope: "1" } } },
      { settings: { social: { phone: "1" } } },
      { settings: { legal: { nope: "1" } } },
    ]) {
      expect(parse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("normalises the company number and checks its shape", () => {
    const ok = parse({ settings: { profile: { companyNumber: "sc 123456" } } });
    expect(ok.success && ok.data.settings?.profile?.companyNumber).toBe("SC123456");
    expect(parse({ settings: { profile: { companyNumber: "1234" } } }).success).toBe(false);
  });

  it("enforces field rules", () => {
    const bad = [
      { name: " " },
      { slug: "Bad Slug" },
      { brandColor: "#fff" },
      { settings: { profile: { email: "nope" } } },
      { settings: { profile: { complaintsEmail: "nope" } } },
      { settings: { profile: { website: "example.com" } } },
      { settings: { profile: { tradingSince: "2012-13" } } },
      { settings: { profile: { tagline: "a".repeat(121) } } },
      { settings: { profile: { about: "a".repeat(1001) } } },
      { settings: { profile: { whatsappNumber: "call us" } } },
      { settings: { branding: { headingFont: "comic-sans" } } },
      { settings: { social: { instagram: "http://instagram.com/x" } } },
      { settings: { legal: { termsUrl: "javascript:alert(1)" } } },
      { settings: { legal: { quoteFooter: "<b>x</b>" } } },
      { settings: { legal: { emailSignOff: "a".repeat(501) } } },
    ];
    for (const body of bad) expect(parse(body).success, JSON.stringify(body)).toBe(false);
    expect(parse({ settings: { profile: { tradingSince: "2012-05" }, legal: { emailSignOff: "Speak soon,\nThe team <3" } } }).success).toBe(true);
  });

  it("knows the image slots", () => {
    expect(agencyImageSlotSchema.options).toEqual(["logo", "logoDark", "icon", "emailHeader", "shareImage", "badge"]);
  });
});

describe("toWhatsappDigits", () => {
  it("gives wa.me digits for UK and international numbers", () => {
    expect(toWhatsappDigits("07123 456789")).toBe("447123456789");
    expect(toWhatsappDigits("+353 (0) 87 123 4567")).toBe("353871234567");
    expect(toWhatsappDigits("00353 87 123 4567")).toBe("353871234567");
  });
  it("gives null when the country cannot be told", () => {
    expect(toWhatsappDigits("123 4567")).toBeNull();
    expect(toWhatsappDigits(null)).toBeNull();
  });
});
