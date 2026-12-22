import { describe, expect, it } from "vitest";
import { cleanFlags, redactPersonalData } from "./isell-check.redact";
import { parseIsellCheck } from "./isell-check.validator";
import { hay6765189 } from "./isell-check.fixtures";

describe("redactPersonalData", () => {
  it("removes email addresses", () => {
    expect(redactPersonalData("Email kxwitch@hotmail.co.uk missing from Passengers tab")).toBe("Email [email removed] missing from Passengers tab");
    expect(redactPersonalData("a.b+c@sub.example.org and x@y.io")).toBe("[email removed] and [email removed]");
  });

  it.each([
    ["DOB 2001-10-15 on lead", "DOB [date removed] on lead"],
    ["born 15/10/2001", "born [date removed]"],
    ["born 5/3/99", "born [date removed]"],
    ["born 15-10-01", "born [date removed]"],
    ["born 15.10.2001", "born [date removed]"],
    ["born 15 October 2001", "born [date removed]"],
    ["born 1st Oct 01", "born [date removed]"],
    ["born October 15, 2001", "born [date removed]"],
    ["born 2001/10/15", "born [date removed]"],
  ])("removes the date in %s", (input, expected) => {
    expect(redactPersonalData(input)).toBe(expected);
  });

  it.each([
    ["call 07700 900123 now", "call [number removed] now"],
    ["call 07700900123", "call [number removed]"],
    ["call +44 7700 900123", "call [number removed]"],
    ["call (0191) 555-0100", "call [number removed]"],
  ])("removes the phone number in %s", (input, expected) => {
    expect(redactPersonalData(input)).toBe(expected);
  });

  it("leaves money, HAY references, counts and ordinary text alone", () => {
    for (const text of [
      "Costings deposit (£600.00) differs from Receipts total (£500.00)",
      "Balance £1,285.08 due, total £1,785.08",
      "HAY-6740030 and HAY-12345678 checked",
      "2 adults, 1 child, 1 infant; 10 nights",
      "Paid in full at booking; Costings deposit column shows £0.00",
      "Flight LS521 NCL to FUE",
    ]) expect(redactPersonalData(text)).toBe(text);
  });
});

describe("cleanFlags", () => {
  it("trims, redacts, drops empties and cuts each flag to 200 characters", () => {
    const out = cleanFlags(["  ok flag  ", "", "   ", `x${"y".repeat(400)}`, "mail me a@b.co"]);
    expect(out[0]).toBe("ok flag");
    expect(out[1]).toHaveLength(200);
    expect(out[2]).toBe("mail me [email removed]");
    expect(out).toHaveLength(3);
  });

  it("keeps at most 20 flags", () => {
    expect(cleanFlags(Array.from({ length: 60 }, (_, i) => `flag ${i}`))).toHaveLength(20);
  });
});

describe("the validator never lets personal data in free text reach the stored input", () => {
  it("flags and deposit method are redacted before the service sees them", () => {
    const body = hay6765189() as Record<string, any>;
    body.flags = ["Email kxwitch@hotmail.co.uk only on Contact tab", "Lead born 1970-01-07", "Phone 07700 900123"];
    body.payments.deposit_method = "Visa 15/10/2001";
    const parsed = parseIsellCheck(body);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const stored = JSON.stringify(parsed.data);
    expect(stored).not.toMatch(/kxwitch|1970-01-07|07700|15\/10\/2001/);
    expect(parsed.data.grokFlags).toEqual(["Email [email removed] only on Contact tab", "Lead born [date removed]", "Phone [number removed]"]);
    expect(parsed.data.depositMethod).toBe("Visa [date removed]");
  });

  it("too many or too long flags are cut, not rejected", () => {
    const body = hay6765189() as Record<string, any>;
    body.flags = Array.from({ length: 40 }, () => "z".repeat(900));
    const parsed = parseIsellCheck(body);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.grokFlags).toHaveLength(20);
      expect(parsed.data.grokFlags[0]).toHaveLength(200);
    }
  });
});
