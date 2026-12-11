import {
  TRIP_LIMITS,
  type TripBulkReassignInput,
  type TripBulkReassignResult,
} from "@shared/trip-explorer/trip-explorer.contract";
import { requestErrorMessage } from "@/lib/request-error";

export function chunkIds<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The server moves at most `bulkReassignMax` deals per request, so a bigger selection is sent in chunks, one after another,
 * and the answers are added up. A failure of the first chunk is thrown (nothing moved); a failure later keeps what already
 * moved and lists the rest as not moved.
 */
export async function reassignInChunks(
  input: TripBulkReassignInput,
  send: (chunk: TripBulkReassignInput) => Promise<TripBulkReassignResult>,
  size: number = TRIP_LIMITS.bulkReassignMax,
): Promise<TripBulkReassignResult> {
  const chunks = chunkIds(Array.from(new Set(input.transactionIds)), size);
  const total: TripBulkReassignResult = { moved: 0, failed: [] };
  for (let i = 0; i < chunks.length; i += 1) {
    const ids = chunks[i] as string[];
    try {
      const result = await send({ transactionIds: ids, agentId: input.agentId });
      total.moved += result.moved;
      total.failed.push(...result.failed);
    } catch (err) {
      if (i === 0) throw err;
      const reason = requestErrorMessage(err, "Could not move this deal");
      for (const rest of chunks.slice(i)) for (const transactionId of rest) total.failed.push({ transactionId, reason });
      break;
    }
  }
  return total;
}
