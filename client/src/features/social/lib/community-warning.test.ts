import { describe, expect, it } from "vitest";
import { communitySourceWarningText, generalItemToDeal } from "./general-post";
import type { GeneralPostItem } from "../api/social-post.api";

describe("communitySourceWarningText", () => {
  it("words the two warnings and is silent otherwise", () => {
    expect(communitySourceWarningText("changed")).toBe("Source deal changed since you added it");
    expect(communitySourceWarningText("withdrawn")).toBe("Source deal withdrawn");
    expect(communitySourceWarningText(null)).toBeNull();
    expect(communitySourceWarningText(undefined)).toBeNull();
  });
});

describe("generalItemToDeal", () => {
  const item: GeneralPostItem = {
    id: "p1", title: "T", post: "x", post_images: null, onlySocialsId: null, postSchedule: null, only_socials_targets: null,
    created_at: null, created_by: null, creator_name: null, branch_id: null, branch_name: null, isGeneralPost: true, status: "draft",
  };

  it("carries the community source warning into the editor's deal", () => {
    expect(generalItemToDeal({ ...item, communitySourceWarning: "withdrawn" }).communitySourceWarning).toBe("withdrawn");
    expect(generalItemToDeal(item).communitySourceWarning).toBeNull();
  });
});
