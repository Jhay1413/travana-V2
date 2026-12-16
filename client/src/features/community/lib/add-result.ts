import type { AddToSocialResult } from "../types";

export interface AddResultToast {
  title: string;
  description: string;
  variant?: "destructive";
}

/** Toast shown after "Add to social posts"; null when it was newly added and its text was written (the user goes straight to scheduling). */
export function addResultToast(result: AddToSocialResult): AddResultToast | null {
  if (result.alreadyAdded) {
    return { title: "Already added", description: "Your shop already has this deal in Social Posts. Opening that post." };
  }
  if (result.generationFailed) {
    return {
      title: "Added, but the text needs a check",
      description: "The post was added but its text couldn't be written automatically, so please check it before scheduling.",
      variant: "destructive",
    };
  }
  return null;
}
