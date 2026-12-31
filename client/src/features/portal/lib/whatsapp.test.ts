import { describe, expect, it } from "vitest";
import { whatsappHref } from "./whatsapp";

describe("whatsappHref", () => {
  it("builds a wa.me link from digits only", () => {
    expect(whatsappHref("447700900123")).toBe("https://wa.me/447700900123");
  });
  it("gives nothing for a missing or malformed number", () => {
    for (const bad of [null, "", "07700 900123", "+447700900123", "123"]) expect(whatsappHref(bad)).toBeNull();
  });
});
