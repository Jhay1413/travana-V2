import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const recordAiUsage = vi.fn();
const checkAiAllowed = vi.fn();
let hasKey = true;

vi.mock("../../utils/ai-model", () => ({
  CHAT_MODEL: "test-model",
  getOpenAI: () => {
    if (!hasKey) throw new Error("OpenAI API key is not configured");
    return { chat: { completions: { create } } };
  },
}));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed: (...a: unknown[]) => checkAiAllowed(...a), recordAiUsage: (...a: unknown[]) => recordAiUsage(...a) } }));

import { elementAiSchema, elementFromAiAnswer, openAiElementReader } from "./isell-import.ai";

const answer = (content: unknown, usage = { prompt_tokens: 10, completion_tokens: 5 }) => ({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }], usage });

const GOOD = {
  kind: "accommodation",
  supplier: "Test Cruise Line Limited",
  operatorReference: "9990001",
  grossPounds: 800,
  hotelName: "Test Ship",
  nights: 7,
  flights: [{ flightNumber: "1001", departureAirport: "lgw", departureDateTime: "2027-09-20T06:00", arrivalAirport: "PMI", arrivalDateTime: "2027-09-20T09:30" }],
};

beforeEach(() => {
  create.mockReset();
  recordAiUsage.mockReset();
  checkAiAllowed.mockReset().mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
  hasKey = true;
});

describe("elementAiSchema", () => {
  it("fills what the model left out with null and uppercases airport codes", () => {
    const parsed = elementAiSchema.parse(GOOD);
    expect(parsed.resort).toBeNull();
    expect(parsed.flights[0].departureAirport).toBe("LGW");
  });
  it("refuses an unknown kind, a bad date, a bad airport code and money out of range", () => {
    expect(elementAiSchema.safeParse({ ...GOOD, kind: "cruise" }).success).toBe(false);
    expect(elementAiSchema.safeParse({ ...GOOD, fromDate: "20/09/2027" }).success).toBe(false);
    expect(elementAiSchema.safeParse({ ...GOOD, flights: [{ ...GOOD.flights[0], departureAirport: "LONDON" }] }).success).toBe(false);
    expect(elementAiSchema.safeParse({ ...GOOD, grossPounds: -5 }).success).toBe(false);
    expect(elementAiSchema.safeParse({ ...GOOD, grossPounds: 5_000_000 }).success).toBe(false);
  });
});

describe("elementFromAiAnswer", () => {
  it("converts pounds to pence and always marks the element as read by the AI", () => {
    const el = elementFromAiAnswer(elementAiSchema.parse({ ...GOOD, grossPounds: 1200.5 }));
    expect(el.grossPence).toBe(120050);
    expect(el.fromAi).toBe(true);
    expect(el.flights).toHaveLength(1);
  });
});

describe("openAiElementReader", () => {
  it("sends only the (already redacted) text, asks for JSON, validates the answer and meters the use", async () => {
    create.mockResolvedValue(answer(GOOD));
    const el = await openAiElementReader.readElement("Ref No: 9990001 [name] [dob]", { orgId: "org-1", userId: "u1" });
    expect(el).toMatchObject({ kind: "accommodation", hotelName: "Test Ship", operatorReference: "9990001", grossPence: 80000, fromAi: true });
    const request = create.mock.calls[0][0] as { response_format: unknown; temperature: number; messages: Array<{ role: string; content: string }> };
    expect(request.response_format).toEqual({ type: "json_object" });
    expect(request.temperature).toBe(0);
    expect(request.messages[1]).toEqual({ role: "user", content: JSON.stringify({ text: "Ref No: 9990001 [name] [dob]" }) });
    expect(recordAiUsage).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", feature: "isell_import", userId: "u1" }));
  });

  it("cuts very long text before it is sent", async () => {
    create.mockResolvedValue(answer(GOOD));
    await openAiElementReader.readElement("x".repeat(9000), { orgId: "org-1", userId: null });
    const sent = JSON.parse((create.mock.calls[0][0] as { messages: Array<{ content: string }> }).messages[1].content) as { text: string };
    expect(sent.text.length).toBe(4000);
  });

  it("does not call the model when the agency's AI usage limit is reached", async () => {
    checkAiAllowed.mockResolvedValue({ allowed: false, remaining: 0, warnThresholdCrossed: true });
    expect(await openAiElementReader.readElement("text", { orgId: "org-1", userId: null })).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("returns null (element stays unread) for no key, a network error, bad JSON or the wrong shape", async () => {
    hasKey = false;
    expect(await openAiElementReader.readElement("text", { orgId: "o", userId: null })).toBeNull();
    hasKey = true;
    create.mockRejectedValueOnce(new Error("boom"));
    expect(await openAiElementReader.readElement("text", { orgId: "o", userId: null })).toBeNull();
    create.mockResolvedValueOnce(answer("not json"));
    expect(await openAiElementReader.readElement("text", { orgId: "o", userId: null })).toBeNull();
    create.mockResolvedValueOnce(answer({ kind: "something else" }));
    expect(await openAiElementReader.readElement("text", { orgId: "o", userId: null })).toBeNull();
  });
});
