import { describe, expect, it } from "vitest";
import { toSocialUrl } from "./social-links";

describe("toSocialUrl", () => {
  it("turns a handle into the network's link", () => {
    expect(toSocialUrl("facebook", "sunnytravel")).toBe("https://www.facebook.com/sunnytravel");
    expect(toSocialUrl("instagram", " @sunny.travel ")).toBe("https://www.instagram.com/sunny.travel");
    expect(toSocialUrl("instagram", "sunny.travel")).toBe("https://www.instagram.com/sunny.travel");
    expect(toSocialUrl("tiktok", "@sunny")).toBe("https://www.tiktok.com/@sunny");
    expect(toSocialUrl("youtube", "@sunny")).toBe("https://www.youtube.com/@sunny");
    expect(toSocialUrl("linkedin", "@sunny")).toBe("https://www.linkedin.com/company/sunny");
  });

  it("adds https to an address typed without it", () => {
    expect(toSocialUrl("facebook", "facebook.com/sunny")).toBe("https://facebook.com/sunny");
    expect(toSocialUrl("youtube", "youtube.com/@sunny")).toBe("https://youtube.com/@sunny");
    expect(toSocialUrl("instagram", "www.instagram.com/sunny")).toBe("https://www.instagram.com/sunny");
    expect(toSocialUrl("reviews", "uk.trustpilot.com")).toBe("https://uk.trustpilot.com");
    expect(toSocialUrl("facebook", "http://facebook.com/sunny")).toBe("https://facebook.com/sunny");
  });

  it("leaves blanks empty and anything else as typed", () => {
    expect(toSocialUrl("facebook", "  ")).toBe("");
    expect(toSocialUrl("facebook", "Sunny Travel")).toBe("Sunny Travel");
    expect(toSocialUrl("reviews", "@sunny")).toBe("@sunny");
    expect(toSocialUrl("instagram", "javascript:alert(1)")).toBe("javascript:alert(1)");
  });
});
