import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, parsePrefs, prefsStorageKey, serialisePrefs, switchStoredPrefs } from "./trip-prefs";

describe("saved preferences", () => {
  it("keys storage per user", () => {
    expect(prefsStorageKey("u1")).not.toBe(prefsStorageKey("u2"));
    expect(prefsStorageKey(undefined)).toBe("trip-explorer.prefs.anonymous");
  });

  it("round-trips", () => {
    const prefs = { layout: "board" as const, columns: ["client" as const, "price" as const], dense: true };
    expect(parsePrefs(serialisePrefs(prefs))).toEqual(prefs);
  });

  it("falls back to the defaults for nothing, junk or the wrong shape", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{not json")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("42")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("null")).toEqual(DEFAULT_PREFS);
  });

  it("drops unknown layouts and columns", () => {
    const parsed = parsePrefs(JSON.stringify({ layout: "globe", columns: ["price", "nope", 7], dense: "yes" }));
    expect(parsed.layout).toBe("table");
    expect(parsed.columns).toEqual(["price"]);
    expect(parsed.dense).toBe(false);
  });

  it("keeps the default columns when none are valid", () => {
    expect(parsePrefs(JSON.stringify({ columns: ["nope"] })).columns).toEqual(DEFAULT_PREFS.columns);
  });
});

describe("switching from the anonymous key to the signed-in user", () => {
  const anonymous = { key: prefsStorageKey(undefined), prefs: DEFAULT_PREFS };
  const saved = { layout: "board" as const, columns: ["client" as const, "price" as const], dense: true };

  it("applies the user's stored layout, columns and density", () => {
    const next = switchStoredPrefs(anonymous, prefsStorageKey("u1"), () => saved);
    expect(next).toEqual({ key: prefsStorageKey("u1"), prefs: saved });
  });

  it("keeps the current choices when the user has nothing stored", () => {
    const chosen = { key: anonymous.key, prefs: { ...DEFAULT_PREFS, layout: "cards" as const } };
    expect(switchStoredPrefs(chosen, prefsStorageKey("u1"), () => null).prefs.layout).toBe("cards");
  });

  it("does nothing, and reads nothing, while the key is the same", () => {
    let reads = 0;
    expect(switchStoredPrefs(anonymous, anonymous.key, () => { reads += 1; return saved; })).toBe(anonymous);
    expect(reads).toBe(0);
  });
});
