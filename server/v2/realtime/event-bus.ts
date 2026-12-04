import { EventEmitter } from "node:events";
import type { RealtimeEvent } from "./realtime.types";

// Singleton in-process event bus, namespaced by orgId (the emitter's event
// name IS the orgId — that namespacing is the tenant guard). Under the
// Reserved VM (single always-on instance) deployment this bus IS the real
// delivery mechanism; it's kept behind this publish/subscribe interface so a
// future multi-instance deployment could swap it for Postgres LISTEN/NOTIFY
// or Redis pub/sub without touching any caller.
//
// This is infra, like a logger — services may import it directly.
const emitter = new EventEmitter();

// Many concurrent SSE subscribers (one per open staff tab, across every org)
// share this single emitter instance. Node's default cap of 10 listeners
// would log spurious MaxListenersExceeded warnings well before that's a real
// problem, so raise it generously. Listener count is bounded by real
// connections (each unsubscribes on stream close), not by an unbounded loop.
emitter.setMaxListeners(0); // 0 = unlimited

const userChannel = (userId: string): string => `user:${userId}`;

export const eventBus = {
  publish(orgId: string, event: RealtimeEvent): void {
    emitter.emit(orgId, event);
  },

  // Returns an unsubscribe function.
  subscribe(orgId: string, handler: (event: RealtimeEvent) => void): () => void {
    emitter.on(orgId, handler);
    return () => {
      emitter.off(orgId, handler);
    };
  },

  // Per-user channel, for events only one person may see (e.g. notifications).
  // The emitter name is `user:<userId>`; org ids are UUIDs so it cannot collide
  // with an org channel. Filtering happens here on the server, at the bus, so a
  // different user in the same org is never even handed the event.
  publishToUser(userId: string, event: RealtimeEvent): void {
    emitter.emit(userChannel(userId), event);
  },

  subscribeUser(userId: string, handler: (event: RealtimeEvent) => void): () => void {
    const channel = userChannel(userId);
    emitter.on(channel, handler);
    return () => {
      emitter.off(channel, handler);
    };
  },
};
