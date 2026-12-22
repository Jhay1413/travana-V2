import { describe, it, expect, vi, beforeEach } from "vitest";
import multer from "multer";
import { errorHandler } from "./error.middleware";
import { AppError } from "../utils/error-handler";

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("errorHandler", () => {
  it("maps an AppError to its statusCode and message", () => {
    const res = mockRes();

    errorHandler(new AppError("Booking not found", 404), {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: "Booking not found" });
  });

  it("adds the code and any details an AppError carries next to the message", () => {
    const res = mockRes();

    errorHandler(new AppError("Moved", 409, true, "MOVED", { target: "x:1" }), {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: "Moved", code: "MOVED", target: "x:1" });
  });

  it("maps a Multer file-size error to a friendly 400", () => {
    const res = mockRes();

    errorHandler(new multer.MulterError("LIMIT_FILE_SIZE"), {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      success: false,
      message: "One or more files exceed the maximum allowed size.",
    });
  });

  it("falls back to 500 for an unexpected error (and does not leak its message)", () => {
    const res = mockRes();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    errorHandler(new Error("ECONNREFUSED secret-host:5432"), {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: "Internal server error" });
    errSpy.mockRestore();
  });

  it("never logs a body-parser error object (its raw body can hold a password): a short message only, answered 400", () => {
    const res = mockRes();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const err = Object.assign(new SyntaxError("Unexpected token"), { type: "entity.parse.failed", body: '{"password":"hunter2"' });

    errorHandler(err, {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: "The request body could not be read" });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("hunter2");
    expect(spy.mock.calls[0]).toEqual(["[error] request body rejected: entity.parse.failed"]);
    spy.mockRestore();
  });
});
