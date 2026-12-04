import { describe, expect, it } from "vitest";
import type { UpscaleJob } from "@/features/image-upscale";
import { preformatCandidates, preformatStatus } from "./preformat-status";
import type { UrlImage } from "./editor.types";

const img = (url: string, selected: boolean, size?: [number, number]): UrlImage => ({
  url,
  name: "n",
  source: "quote",
  selected,
  ...(size ? { sourceWidth: size[0], sourceHeight: size[1] } : {}),
});

let n = 0;
const job = (originalUrl: string, over: Partial<UpscaleJob> = {}): UpscaleJob => ({
  id: `j${++n}`,
  quoteId: "q",
  sourceKind: "quote_image",
  originalUrl,
  resultUrl: null,
  status: "queued",
  error: null,
  scale: null,
  sourceWidth: null,
  sourceHeight: null,
  resultWidth: null,
  resultHeight: null,
  replacedOnQuote: false,
  revertedAt: null,
  createdAt: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`,
  startedAt: null,
  finishedAt: null,
  ...over,
});
const done = (url: string) => job(url, { status: "done", resultUrl: "/r", resultWidth: 1080, resultHeight: 1080 });

describe("preformatCandidates", () => {
  it("is the ticked images, minus gifs and images already exactly 1080x1080", () => {
    const list = [
      img("a.jpg", true),
      img("b.jpg", false),
      img("c.gif", true),
      img("d.jpg", true, [1080, 1080]),
      img("e.jpg", true, [1600, 900]),
    ];
    expect(preformatCandidates(list)).toEqual(["a.jpg", "e.jpg"]);
  });
});

describe("preformatStatus", () => {
  it("counts queued/processing candidates as formatting and ignores unticked ones", () => {
    const list = [img("a", true), img("b", true), img("c", false)];
    const jobs = [job("a"), job("b", { status: "processing" }), job("c")];
    expect(preformatStatus(list, jobs, new Set())).toEqual({ formatting: 2, readyMeasured: 0 });
  });

  it("a finished copy is ready, not formatting; only measured images count towards readyMeasured", () => {
    const list = [img("a", true, [800, 600]), img("b", true)];
    expect(preformatStatus(list, [done("a"), done("b")], new Set())).toEqual({ formatting: 0, readyMeasured: 1 });
  });

  it("failed jobs are neither formatting nor ready (scheduling falls back to inline)", () => {
    const list = [img("a", true, [800, 600])];
    expect(preformatStatus(list, [job("a", { status: "failed", error: "x" })], new Set())).toEqual({ formatting: 0, readyMeasured: 0 });
  });

  it("the newest job wins: a re-queue after a failure shows as formatting", () => {
    const list = [img("a", true, [800, 600])];
    const failed = job("a", { status: "failed" });
    const requeued = job("a");
    expect(preformatStatus(list, [failed, requeued], new Set()).formatting).toBe(1);
  });

  it("a just-requested image with no job yet counts as formatting", () => {
    expect(preformatStatus([img("a", true)], [], new Set(["a"]))).toEqual({ formatting: 1, readyMeasured: 0 });
  });

  it("a reverted result is not ready", () => {
    const reverted = { ...done("a"), revertedAt: "2026-01-02T00:00:00Z" };
    expect(preformatStatus([img("a", true, [800, 600])], [reverted], new Set()).readyMeasured).toBe(0);
  });
});
