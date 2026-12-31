import { describe, expect, it } from "vitest";
import type { AgencyProfileData } from "@shared/agency-profile/agency-profile.contract";
import { DEFAULT_BRAND_COLOURS } from "@shared/agency-profile/brand-theme";
import { toPreviewView } from "./preview-view";
import { setField, toFormState, type ProfileFieldKey, type ProfileFormState } from "./profile-form";

const blank = toFormState({
  name: "Tinas Travel",
  slug: "tinas",
  brandColor: null,
  logoUrl: null,
  settings: {
    profile: {} as AgencyProfileData["settings"]["profile"],
    branding: {} as AgencyProfileData["settings"]["branding"],
    social: {} as AgencyProfileData["settings"]["social"],
    legal: {} as AgencyProfileData["settings"]["legal"],
  },
});

function form(values: Partial<Record<ProfileFieldKey, string>>): ProfileFormState {
  return (Object.entries(values) as [ProfileFieldKey, string][]).reduce(
    (next, [key, value]) => setField(next, key, value),
    blank,
  );
}

describe("toPreviewView", () => {
  it("uses the Hub colours and the first font when nothing is set", () => {
    const view = toPreviewView(blank);
    expect(view.main).toBe(DEFAULT_BRAND_COLOURS.main);
    expect(view.button).toBe(DEFAULT_BRAND_COLOURS.button);
    expect(view.text).toBe(DEFAULT_BRAND_COLOURS.text);
    expect(view.fontFamily).toBe("'Poppins', sans-serif");
  });

  it("keeps the default for a half-typed colour and picks readable foregrounds", () => {
    expect(toPreviewView(form({ brandColor: "#12" })).main).toBe(DEFAULT_BRAND_COLOURS.main);
    expect(toPreviewView(form({ brandColor: "#FFFFFF" })).onMain).not.toBe("#ffffff");
    expect(toPreviewView(form({ brandColor: "#000000" })).onMain).toBe("#ffffff");
  });

  it("maps the chosen font to its family name", () => {
    const view = toPreviewView(form({ "branding.headingFont": "playfair-display" }));
    expect(view.headingFont).toBe("playfair-display");
    expect(view.fontFamily).toBe("'Playfair Display', sans-serif");
  });

  it("falls back to a placeholder name", () => {
    expect(toPreviewView(form({ name: "  " })).name).toBe("Your business");
  });

  it("lets each logo stand in for the other", () => {
    expect(toPreviewView(blank).logo).toBe("");
    expect(toPreviewView(form({ logoUrl: "light.png" })).logoDark).toBe("light.png");
    expect(toPreviewView(form({ "branding.logoDarkUrl": "dark.png" })).logo).toBe("dark.png");
    const both = toPreviewView(form({ logoUrl: "light.png", "branding.logoDarkUrl": "dark.png" }));
    expect([both.logo, both.logoDark]).toEqual(["light.png", "dark.png"]);
  });

  it("shows licence placeholders until the numbers are typed", () => {
    const empty = toPreviewView(blank);
    expect(empty.footer).toBe("ABTA [number] · ATOL [number]");
    expect(empty.badges).toEqual(["ABTA", "ATOL"]);

    const filled = toPreviewView(
      form({
        "profile.registeredName": "Tinas Travel Ltd",
        "profile.companyNumber": "01234567",
        "profile.abta": "P1234",
        "profile.atol": "9999",
      }),
    );
    expect(filled.footer).toBe("Tinas Travel Ltd · Company 01234567 · ABTA P1234 · ATOL 9999");
    expect(filled.badges).toEqual(["ABTA P1234", "ATOL 9999"]);
  });

  it("joins the quote footer and terms link", () => {
    expect(toPreviewView(blank).quoteSmallPrint).toBe("");
    const view = toPreviewView(form({ "legal.quoteFooter": "Prices can change.", "legal.termsUrl": "https://x.test/t" }));
    expect(view.quoteSmallPrint).toBe("Prices can change. Terms: https://x.test/t");
  });

  it("lists the social networks that are filled in", () => {
    expect(toPreviewView(blank).socials).toBe("Add your social links to show them here");
    const view = toPreviewView(form({ "social.youtube": "@tinas", "social.facebook": "tinas" }));
    expect(view.socials).toBe("Facebook · YouTube");
  });

  it("keeps the line breaks in the sign-off", () => {
    expect(toPreviewView(form({ "legal.emailSignOff": "Speak soon,\nThe team\n" })).signOff).toBe("Speak soon,\nThe team");
  });
});
