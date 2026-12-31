import { describe, expect, it } from "vitest";
import { isSvg, sniffImageMime } from "./image-sniff";

describe("sniffImageMime", () => {
  it("recognises the raster types by their first bytes", () => {
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(sniffImageMime(Buffer.from("GIF89a"))).toBe("image/gif");
    expect(sniffImageMime(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageMime(Buffer.from("<svg></svg>"))).toBeNull();
  });
});

describe("isSvg", () => {
  it("accepts a document whose first element is <svg>, after any prologue", () => {
    for (const text of [
      "<svg></svg>",
      '\uFEFF  <?xml version="1.0"?>\n<!-- logo -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<svg xmlns="http://www.w3.org/2000/svg"/>',
    ]) {
      expect(isSvg(Buffer.from(text)), text).toBe(true);
    }
  });

  it("refuses a doctype with an internal subset, and entity declarations anywhere", () => {
    for (const text of [
      '<!DOCTYPE svg [ <!ENTITY a "b"> ]><svg/>',
      '<?xml version="1.0"?><!DOCTYPE svg SYSTEM "x.dtd" [ ]><svg/>',
      '<svg><!ENTITY a "b"></svg>',
    ]) {
      expect(isSvg(Buffer.from(text)), text).toBe(false);
    }
  });

  it("refuses HTML (even with an svg inside), text and other bytes", () => {
    for (const text of ["<html><svg></svg></html>", "<!DOCTYPE html><html></html>", "hello <svg>", "<svgx/>", ""]) {
      expect(isSvg(Buffer.from(text)), text).toBe(false);
    }
  });
});
