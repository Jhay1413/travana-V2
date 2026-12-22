import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { AppError } from "../../utils/error-handler";

// How every MCP tool answers (the agency tools and the platform tools): one JSON text block, never any personal data.

export function ok(payload: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

export function toolError(payload: Record<string, unknown>): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify(payload) }] };
}

/** An AppError becomes a readable tool error; anything else a generic one (logged without the payload). Never throws. */
export function failure(err: unknown): CallToolResult {
  if (err instanceof AppError) {
    return toolError({ error: err.message, status: err.statusCode, code: err.code ?? null, ...(err.details ?? {}) });
  }
  console.error("[isell-mcp] tool failed:", err instanceof Error ? err.message : "unknown error");
  return toolError({ error: "The check could not be processed", status: 500 });
}
