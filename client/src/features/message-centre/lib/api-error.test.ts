import { describe, expect, it } from "vitest";
import { apiErrorMessage, readApiError } from "./api-error";

/** What the shared axios interceptor rejects with. */
function interceptorError(status: number, body: Record<string, unknown>): Error {
  const e = new Error((body.message as string | undefined) ?? "Request failed with status code " + status) as Error & { status?: number; code?: string; data?: Record<string, unknown> };
  e.status = status;
  e.code = body.code as string | undefined;
  e.data = body;
  return e;
}

describe("readApiError", () => {
  it("reads message, status, code and details from the interceptor's Error", () => {
    const err = interceptorError(409, { message: "hello is in use by the quote link message.", code: "TEMPLATE_IN_USE", uses: ["quote_link"] });
    const info = readApiError(err);
    expect(info.message).toBe("hello is in use by the quote link message.");
    expect(info.status).toBe(409);
    expect(info.code).toBe("TEMPLATE_IN_USE");
    expect(info.details.uses).toEqual(["quote_link"]);
  });
  it("reads an auto_message_blocked reason from the details", () => {
    const info = readApiError(interceptorError(409, { message: "Choose a template first.", code: "auto_message_blocked", reason: "pick_template" }));
    expect(info.code).toBe("auto_message_blocked");
    expect(info.details.reason).toBe("pick_template");
  });
  it("falls back to the Axios shape", () => {
    const err = { message: "Request failed", response: { status: 503, data: { message: "Templates can't be saved until the latest database update has been applied.", code: "X" } } };
    const info = readApiError(err);
    expect(info.message).toBe("Templates can't be saved until the latest database update has been applied.");
    expect(info.status).toBe(503);
    expect(info.code).toBe("X");
  });
  it("ignores an axios transport code such as ERR_BAD_REQUEST", () => {
    expect(readApiError({ code: "ERR_BAD_REQUEST", response: { status: 400, data: {} } }).code).toBeUndefined();
  });
  it("reads the 404 / 501 status the overview does not retry", () => {
    expect(readApiError(interceptorError(404, {})).status).toBe(404);
    expect(readApiError({ response: { status: 501 } }).status).toBe(501);
  });
  it("is empty for anything that is not an error", () => {
    expect(readApiError(null)).toEqual({ message: null, status: undefined, code: undefined, details: {} });
    expect(readApiError("boom").status).toBeUndefined();
  });
});

describe("apiErrorMessage", () => {
  it("uses the server message from the interceptor's Error (duplicate name, 503 sentence)", () => {
    expect(apiErrorMessage(interceptorError(409, { message: "A template called hello already exists" }))).toBe("A template called hello already exists");
  });
  it("uses the server message from the Axios shape (the 409 list of uses)", () => {
    const err = { message: "Request failed", response: { data: { message: "Used by Quote link, Balance reminder." } } };
    expect(apiErrorMessage(err)).toBe("Used by Quote link, Balance reminder.");
  });
  it("uses the body's error field when there is no message", () => {
    expect(apiErrorMessage({ response: { data: { error: "Not allowed" } } })).toBe("Not allowed");
  });
  it("falls back to plain words, never the raw axios text", () => {
    expect(apiErrorMessage({ message: "Request failed with status code 500" })).toBe("Something went wrong. Please try again.");
    expect(apiErrorMessage(interceptorError(500, {}))).toBe("Something went wrong. Please try again.");
    expect(apiErrorMessage(null, "Nope")).toBe("Nope");
  });
});
