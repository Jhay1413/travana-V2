import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./tag.repository", () => ({
  tagRepository: {
    detachTagFromQuote: vi.fn(),
    addTagsToQuote: vi.fn(),
    replaceQuoteTags: vi.fn(),
    replaceBookingTags: vi.fn(),
  },
}));
vi.mock("../../settings/catalogue-history/catalogue-history.record", () => ({ recordCatalogueCreates: vi.fn() }));

import { tagService } from "./tag.service";
import { tagRepository } from "./tag.repository";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("tagService.detachQuoteTag", () => {
  it("detaches via the repository for that quote and tag only", async () => {
    vi.mocked(tagRepository.detachTagFromQuote).mockResolvedValue(true);
    await expect(tagService.detachQuoteTag("q1", "t1")).resolves.toBeUndefined();
    expect(tagRepository.detachTagFromQuote).toHaveBeenCalledWith("q1", "t1");
  });

  it("is a 404 when the tag is not on the quote", async () => {
    vi.mocked(tagRepository.detachTagFromQuote).mockResolvedValue(false);
    await expect(tagService.detachQuoteTag("q1", "t1")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("tagService: newly created tags are recorded in the catalogue history", () => {
  it("addQuoteTags records only the tags the repository reports as created", async () => {
    vi.mocked(tagRepository.addTagsToQuote).mockResolvedValue(["t-new"]);
    await tagService.addQuoteTags("q1", ["new", "old"]);
    expect(recordCatalogueCreates).toHaveBeenCalledWith("tags", ["t-new"]);
  });

  it("updateQuoteTags and updateBookingTags record their created tags too", async () => {
    vi.mocked(tagRepository.replaceQuoteTags).mockResolvedValue(["t1"]);
    vi.mocked(tagRepository.replaceBookingTags).mockResolvedValue(["t2"]);
    await tagService.updateQuoteTags("q1", ["a"]);
    await tagService.updateBookingTags("b1", ["b"]);
    expect(recordCatalogueCreates).toHaveBeenCalledWith("tags", ["t1"]);
    expect(recordCatalogueCreates).toHaveBeenCalledWith("tags", ["t2"]);
  });
});
