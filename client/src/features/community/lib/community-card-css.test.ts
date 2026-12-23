import { describe, expect, it } from "vitest";
import { cardArtStyle } from "../components/community-post-card";
import { cssUrl } from "./community-card";

const PROXY = "/api/v2/files/img?key=community-posts%2Fb462%2F1797.jpg";

describe("cssUrl", () => {
  it("leaves an already-encoded proxy URL unchanged", () => {
    expect(cssUrl(PROXY)).toBe(PROXY);
  });

  it("leaves an external https URL unchanged", () => {
    expect(cssUrl("https://images.e2e.test/x.jpg")).toBe("https://images.e2e.test/x.jpg");
  });

  it("escapes characters that would break out of url(\"...\")", () => {
    expect(cssUrl('a"b\\c\nd e(f)g\'h')).toBe("a%22b%5Ccd%20e%28f%29g%27h");
  });
});

describe("cardArtStyle", () => {
  it("puts the proxy URL in the background exactly once-encoded", () => {
    const style = cardArtStyle("beach", PROXY);
    expect(String(style.backgroundImage)).toContain(`url("${PROXY}")`);
    expect(String(style.backgroundImage)).not.toContain("%252F");
  });
});
