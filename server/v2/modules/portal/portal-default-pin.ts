import crypto from 'crypto';
import { normalizePhoneNumber } from '@shared/phone';
import { DEFAULT_PORTAL_PIN } from './portal-auth';

/**
 * The PIN a client with no PIN on record can sign in with: the last 4 digits of
 * their phone number (identical for 07..., +44... and 0044... forms), or
 * DEFAULT_PORTAL_PIN when there is no usable phone (fewer than 4 digits).
 * Signing in with it always forces a new PIN to be chosen.
 */
export function defaultPortalPin(phone: string | null | undefined): string {
  const stored = normalizePhoneNumber(phone);
  const digits = (stored ?? phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : DEFAULT_PORTAL_PIN;
}

/** Constant-time check that a typed PIN equals the client's default PIN. */
export function matchesDefaultPortalPin(typed: string, phone: string | null | undefined): boolean {
  const a = Buffer.from(typed);
  const b = Buffer.from(defaultPortalPin(phone));
  // Pad both so a different length is compared in the same time, then require equal length.
  const len = Math.max(a.length, b.length, 1);
  const pa = Buffer.alloc(len);
  const pb = Buffer.alloc(len);
  a.copy(pa);
  b.copy(pb);
  return crypto.timingSafeEqual(pa, pb) && a.length === b.length;
}

/** True when a newly chosen PIN is one of the guessable defaults for this client. */
export function isGuessableNewPin(newPin: string, phone: string | null | undefined): boolean {
  return newPin === DEFAULT_PORTAL_PIN || newPin === defaultPortalPin(phone);
}
