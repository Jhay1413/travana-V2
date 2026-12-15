import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./catalogue-history.service", () => ({ catalogueHistoryService: { recordChange: vi.fn() } }));
vi.mock("../../modules/activity-log/activity-log.request-context", () => ({ currentActivityRequest: vi.fn() }));

import { recordCatalogueCreates } from "./catalogue-history.record";
import { catalogueHistoryService } from "./catalogue-history.service";
import { currentActivityRequest } from "../../modules/activity-log/activity-log.request-context";

const recordChange = vi.mocked(catalogueHistoryService.recordChange);

beforeEach(() => {
  vi.clearAllMocks();
  recordChange.mockResolvedValue(undefined);
  vi.mocked(currentActivityRequest).mockReturnValue({
    ipAddress: null, userAgent: null, userId: "u-req", orgId: "o-req", impersonating: false,
  });
});

describe("recordCatalogueCreates", () => {
  it("writes one create per distinct id, with the request's user and org by default", () => {
    recordCatalogueCreates("tags", ["a", "b", "a"]);
    expect(recordChange).toHaveBeenCalledTimes(2);
    expect(recordChange).toHaveBeenCalledWith({
      slug: "tags", action: "create", entityId: "a", before: null, actor: { userId: "u-req", orgId: "o-req" },
    });
  });

  it("uses an explicit actor when given, and a null actor outside a request", () => {
    recordCatalogueCreates("parks", ["p"], { userId: "u1", orgId: null });
    expect(recordChange).toHaveBeenLastCalledWith(expect.objectContaining({ actor: { userId: "u1", orgId: null } }));
    vi.mocked(currentActivityRequest).mockReturnValue(null);
    recordCatalogueCreates("parks", ["q"]);
    expect(recordChange).toHaveBeenLastCalledWith(expect.objectContaining({ actor: { userId: null, orgId: null } }));
  });

  it("does nothing for no ids", () => {
    recordCatalogueCreates("tags", []);
    expect(recordChange).not.toHaveBeenCalled();
  });

  it("never throws, whether the history write rejects or throws synchronously", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    recordChange.mockRejectedValueOnce(new Error("db down"));
    expect(() => recordCatalogueCreates("tags", ["a"])).not.toThrow();
    recordChange.mockImplementationOnce(() => { throw new Error("sync boom"); });
    expect(() => recordCatalogueCreates("tags", ["b"])).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
