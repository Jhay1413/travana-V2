import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./portal-branding.repository", () => ({
  portalBrandingRepository: {
    findActiveBySlug: vi.fn(),
    findForClient: vi.fn(),
    findActiveAgentForClient: vi.fn(),
  },
}));

import { neutralBranding, portalBrandingService, toPortalBranding } from "./portal-branding.service";
import { portalBrandingRepository } from "./portal-branding.repository";

const repo = vi.mocked(portalBrandingRepository);

const ALLOWED_KEYS = [
  "abta", "address", "agentName", "atol", "brandColor", "companyNumber", "email", "iata", "iconUrl", "legal",
  "logoDarkUrl", "logoUrl", "name", "phone", "quoteFooter", "registeredName", "social", "theme", "whatsappDigits",
  "whatsappNumber",
];
const NO_SOCIAL = { facebook: null, instagram: null, tiktok: null, youtube: null, linkedin: null, reviews: null };
const NO_LEGAL = { termsUrl: null, privacyUrl: null, bookingConditionsUrl: null };
const OWN_DARK = "/api/v2/files/img?key=org-branding%2Fo1%2FlogoDark%2Fa.png";

const themedOrg = (branding: Record<string, unknown>, brandColor: string | null = "#1A5FB4") => ({
  name: "Sunny Travel",
  logoUrl: null,
  brandColor,
  settings: { branding },
});

const publicOrg = {
  ...themedOrg({ hubThemeEnabled: true, logoDarkUrl: OWN_DARK }),
  settings: {
    branding: { hubThemeEnabled: true, logoDarkUrl: OWN_DARK },
    profile: {
      whatsappNumber: "07700 900123",
      emergencyPhone: " 07700 900999 ",
      complaintsEmail: "complaints@sunny.example",
      iata: "91-2 3456",
      registeredName: "Sunny Travel Ltd",
      companyNumber: "01234567",
      vatNumber: "GB999",
    },
    social: {
      facebook: "https://facebook.com/sunny",
      instagram: "http://instagram.com/sunny",
      tiktok: "javascript:alert(1)",
      youtube: "//youtube.com/sunny",
      linkedin: `https://linkedin.com/${"a".repeat(600)}`,
      reviews: "HTTPS://reviews.example/sunny",
      secret: "https://private.example",
    },
    legal: {
      termsUrl: "https://sunny.example/terms",
      privacyUrl: "data:text/html,x",
      bookingConditionsUrl: "/conditions",
      quoteFooter: `  ${"f".repeat(600)}  `,
      emailSignOff: "Cheers",
    },
  },
};

const fullOrg = {
  name: "Sunny Travel",
  logoUrl: "https://cdn.example.com/logo.png",
  brandColor: "#1A5FB4",
  settings: {
    // Everything below the profile/branding keys is private to the agency and must never be exposed.
    plan: "enterprise",
    billing: { vatNumber: "GB123", contactEmail: "billing@example.com" },
    onboarding: { step: 4 },
    branding: { iconUrl: "https://cdn.example.com/icon.png", secretNote: "nope" },
    profile: {
      phone: "01234 567890",
      email: "hello@sunny.example",
      addressLine1: "1 High Street",
      addressLine2: "",
      town: "Leeds",
      county: "West Yorkshire",
      postcode: "LS1 1AA",
      atol: "ATOL 1234",
      abta: "Y1234",
      website: "https://sunny.example",
    },
  },
};

beforeEach(() => vi.clearAllMocks());

describe("toPortalBranding", () => {
  it("returns only the allowlisted keys", () => {
    const out = toPortalBranding(fullOrg, { agent: { firstName: "Jo", lastName: "Bloggs" } });
    expect(Object.keys(out).sort()).toEqual(ALLOWED_KEYS);
  });

  it("maps the agency's data", () => {
    expect(toPortalBranding(fullOrg)).toEqual({
      name: "Sunny Travel",
      logoUrl: "https://cdn.example.com/logo.png",
      iconUrl: "https://cdn.example.com/icon.png",
      brandColor: "#1a5fb4",
      phone: "01234 567890",
      email: "hello@sunny.example",
      address: "1 High Street, Leeds, West Yorkshire, LS1 1AA",
      atol: "ATOL 1234",
      abta: "Y1234",
      logoDarkUrl: null,
      theme: null,
      whatsappNumber: null,
      whatsappDigits: null,
      social: NO_SOCIAL,
      legal: NO_LEGAL,
      quoteFooter: null,
      iata: null,
      registeredName: null,
      companyNumber: null,
    });
  });

  it("omits atol and abta unless the agency entered them", () => {
    const out = toPortalBranding({ ...fullOrg, settings: { profile: { phone: "1", atol: "  ", abta: "" } } });
    expect("atol" in out).toBe(false);
    expect("abta" in out).toBe(false);
  });

  it("returns only the agent's first name, and only when there is an agent", () => {
    expect(toPortalBranding(fullOrg, { agent: { firstName: "Jo", lastName: "Bloggs" } }).agentName).toBe("Jo");
    expect("agentName" in toPortalBranding(fullOrg)).toBe(false);
    expect("agentName" in toPortalBranding(fullOrg, { agent: { firstName: " ", lastName: "X" } })).toBe(false);
  });

  it("drops an invalid colour and unsafe URLs", () => {
    const out = toPortalBranding({
      ...fullOrg,
      brandColor: "red",
      logoUrl: "javascript:alert(1)",
      settings: { branding: { iconUrl: "data:image/png;base64,AAA" } },
    });
    expect(out.brandColor).toBeNull();
    expect(out.logoUrl).toBeNull();
    expect(out.iconUrl).toBeNull();
  });

  it("tolerates a missing or odd settings value", () => {
    expect(toPortalBranding({ name: "A", logoUrl: null, brandColor: null, settings: null }).address).toBeNull();
    expect(toPortalBranding({ name: "A", logoUrl: null, brandColor: null, settings: [1, 2] }).phone).toBeNull();
    expect(toPortalBranding({ name: "A", logoUrl: null, brandColor: null, settings: "x" }).email).toBeNull();
  });
});

describe("getForSlug", () => {
  it("returns the agency's branding for an active slug", async () => {
    repo.findActiveBySlug.mockResolvedValue(fullOrg);
    const out = await portalBrandingService.getForSlug("Sunny-Travel");
    expect(repo.findActiveBySlug).toHaveBeenCalledWith("sunny-travel");
    expect(out.name).toBe("Sunny Travel");
    expect("agentName" in out).toBe(false);
  });

  it("returns the neutral default for an unknown or inactive slug, without throwing", async () => {
    repo.findActiveBySlug.mockResolvedValue(undefined);
    await expect(portalBrandingService.getForSlug("nobody")).resolves.toEqual(neutralBranding());
  });

  it("returns the neutral default for a malformed slug without touching the database", async () => {
    await expect(portalBrandingService.getForSlug("../etc/passwd")).resolves.toEqual(neutralBranding());
    expect(repo.findActiveBySlug).not.toHaveBeenCalled();
  });

  it("the neutral default has the same shape as a real response minus optional keys", () => {
    expect(Object.keys(neutralBranding()).sort()).toEqual(ALLOWED_KEYS.filter((k) => !["abta", "atol", "agentName"].includes(k)));
  });
});

describe("getForClient", () => {
  it("returns the customer's own agency with their active agent's first name", async () => {
    repo.findForClient.mockResolvedValue({ orgId: "o1", slug: "sunny", org: fullOrg });
    repo.findActiveAgentForClient.mockResolvedValue({ firstName: "Jo", lastName: "Bloggs" });
    const out = await portalBrandingService.getForClient("c1");
    expect(repo.findActiveAgentForClient).toHaveBeenCalledWith("c1", "o1");
    expect(out.agentName).toBe("Jo");
    expect(out.name).toBe("Sunny Travel");
    expect(out.slug).toBe("sunny");
  });

  it("omits agentName when the customer has no active agent", async () => {
    repo.findForClient.mockResolvedValue({ orgId: "o1", slug: "sunny", org: fullOrg });
    repo.findActiveAgentForClient.mockResolvedValue(undefined);
    expect("agentName" in (await portalBrandingService.getForClient("c1"))).toBe(false);
  });

  it("returns the neutral default when the customer has no agency", async () => {
    repo.findForClient.mockResolvedValue(undefined);
    await expect(portalBrandingService.getForClient("c1")).resolves.toEqual(neutralBranding());
    expect(repo.findActiveAgentForClient).not.toHaveBeenCalled();
  });
});

describe("theme", () => {
  const colours = { buttonColor: "#AA5500", textColor: "#101010", headingFont: "inter" };

  it("is null unless the agency has enabled it", () => {
    for (const hubThemeEnabled of [undefined, false, "true", 1]) {
      expect(toPortalBranding(themedOrg({ ...colours, hubThemeEnabled })).theme).toBeNull();
    }
  });

  it("carries the agency's colours and font once enabled", () => {
    expect(toPortalBranding(themedOrg({ ...colours, hubThemeEnabled: true })).theme).toEqual({
      main: "#1a5fb4",
      button: "#aa5500",
      text: "#101010",
      headingFont: "inter",
    });
  });

  it("leaves the main colour unset when it is the sign-up blue nobody chose", () => {
    for (const blue of ["#2563eb", "#2563EB"]) {
      const out = toPortalBranding(themedOrg({ ...colours, hubThemeEnabled: true }, blue));
      expect(out.theme).toEqual({ main: null, button: "#aa5500", text: "#101010", headingFont: "inter" });
    }
  });

  it("nulls each invalid or unset value on its own", () => {
    const org = themedOrg({ hubThemeEnabled: true, buttonColor: "red; }", headingFont: "comic-sans" }, "#fff");
    expect(toPortalBranding(org).theme).toEqual({ main: null, button: null, text: null, headingFont: null });
  });
});

describe("public profile fields", () => {
  it("passes the dark logo, licences, company details and a wa.me number", () => {
    expect(toPortalBranding(publicOrg)).toMatchObject({
      logoDarkUrl: OWN_DARK,
      whatsappNumber: "07700 900123",
      whatsappDigits: "447700900123",
      iata: "91-2 3456",
      registeredName: "Sunny Travel Ltd",
      companyNumber: "01234567",
      quoteFooter: "f".repeat(500),
    });
  });

  it("gives no wa.me digits for a number it cannot read", () => {
    const out = toPortalBranding({ ...publicOrg, settings: { profile: { whatsappNumber: "call us" } } });
    expect(out.whatsappDigits).toBeNull();
  });

  it("social and legal links are https only, and only the named ones", () => {
    const out = toPortalBranding(publicOrg);
    expect(out.social).toEqual({ ...NO_SOCIAL, facebook: "https://facebook.com/sunny", reviews: "HTTPS://reviews.example/sunny" });
    expect(out.legal).toEqual({ ...NO_LEGAL, termsUrl: "https://sunny.example/terms" });
    expect(JSON.stringify(out)).not.toMatch(/private\.example|Cheers|GB999/);
  });

  it("refuses unsafe dark logo URLs", () => {
    for (const logoDarkUrl of ["data:image/png;base64,AAA", "javascript:alert(1)", "//evil.example/x.png"]) {
      expect(toPortalBranding(themedOrg({ logoDarkUrl })).logoDarkUrl).toBeNull();
    }
  });
});

describe("audience", () => {
  it("omits the emergency number and complaints email for the public (the default)", () => {
    for (const out of [toPortalBranding(publicOrg), toPortalBranding(publicOrg, { audience: "public" })]) {
      expect("emergencyPhone" in out).toBe(false);
      expect("complaintsEmail" in out).toBe(false);
      expect(JSON.stringify(out)).not.toMatch(/900999|complaints@/);
    }
  });

  it("includes them for a customer", () => {
    expect(toPortalBranding(publicOrg, { audience: "customer" })).toMatchObject({
      emergencyPhone: "07700 900999",
      complaintsEmail: "complaints@sunny.example",
    });
  });

  it("the slug lookup is public; the signed-in read is the customer's", async () => {
    repo.findActiveBySlug.mockResolvedValue(publicOrg);
    repo.findForClient.mockResolvedValue({ orgId: "o1", slug: "sunny", org: publicOrg });
    repo.findActiveAgentForClient.mockResolvedValue(undefined);
    expect("emergencyPhone" in (await portalBrandingService.getForSlug("sunny"))).toBe(false);
    expect(await portalBrandingService.getForClient("c1")).toMatchObject({ emergencyPhone: "07700 900999" });
  });
});
