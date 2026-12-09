import { describe, expect, it } from "vitest";
import { readBlobJsonBody, unwrapBlobErrorBody } from "./blob-error-body";

const json = (body: unknown, type = "application/json; charset=utf-8") => new Blob([JSON.stringify(body)], { type });

describe("readBlobJsonBody", () => {
  it("parses a JSON error blob", async () => {
    expect(await readBlobJsonBody(json({ message: "Nope", code: "ORG_SUSPENDED" }))).toEqual({ message: "Nope", code: "ORG_SUSPENDED" });
  });
  it("ignores non-JSON blobs, bad JSON and non-blobs", async () => {
    expect(await readBlobJsonBody(new Blob(["a,b"], { type: "text/csv" }))).toBeUndefined();
    expect(await readBlobJsonBody(new Blob(["{oops"], { type: "application/json" }))).toBeUndefined();
    expect(await readBlobJsonBody(json([1, 2]))).toBeUndefined();
    expect(await readBlobJsonBody({ message: "plain" })).toBeUndefined();
    expect(await readBlobJsonBody(undefined)).toBeUndefined();
  });
});

describe("unwrapBlobErrorBody", () => {
  it("replaces the response body with the parsed object", async () => {
    const error = { response: { data: json({ message: "Suspended", code: "ORG_SUSPENDED" }) as unknown } };
    await unwrapBlobErrorBody(error);
    expect(error.response.data).toEqual({ message: "Suspended", code: "ORG_SUSPENDED" });
  });
  it("leaves other bodies alone", async () => {
    const error = { response: { data: { message: "x" } as unknown } };
    await unwrapBlobErrorBody(error);
    expect(error.response.data).toEqual({ message: "x" });
  });
});
