import type { Request, RequestHandler, Response } from "express";

/**
 * Stand-in for a controller object in route-level tests: every property is a handler that counts the call and answers
 * 200. Lets a test mount a real router and prove which requests reach a handler at all.
 */
export function recordingHandlers(counter: { calls: number }): Record<string, RequestHandler> {
  return new Proxy({} as Record<string, RequestHandler>, {
    get: () => (_req: Request, res: Response) => {
      counter.calls += 1;
      res.status(200).json({ success: true });
    },
  });
}
