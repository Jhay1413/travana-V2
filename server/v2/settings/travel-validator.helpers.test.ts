import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { emptyToNull, validateCreateByRole } from './travel-validator.helpers';

describe('emptyToNull', () => {
  it('turns blank into null and trims', () => {
    expect(emptyToNull('')).toBeNull();
    expect(emptyToNull('   ')).toBeNull();
    expect(emptyToNull(null)).toBeNull();
    expect(emptyToNull(undefined)).toBeUndefined();
    expect(emptyToNull(' abc ')).toBe('abc');
  });
});

describe('validateCreateByRole', () => {
  const quick = z.object({ body: z.object({ name: z.string() }).strict() });
  const full = z.object({ body: z.object({ name: z.string(), is_active: z.boolean().optional() }).strict() });
  const run = async (roles: string[], body: unknown) => {
    const next = vi.fn();
    const req = { body, query: {}, params: {}, orgRoles: roles } as unknown as Request;
    await validateCreateByRole(quick, full)(req, {} as Response, next);
    return next.mock.calls[0]?.[0] as { statusCode?: number } | undefined;
  };

  it('holds everyday roles to the quick-add schema', async () => {
    expect(await run(['agent'], { name: 'x' })).toBeUndefined();
    expect((await run(['agent'], { name: 'x', is_active: false }))?.statusCode).toBe(400);
    expect((await run(['org_admin'], { name: 'x', is_active: false }))?.statusCode).toBe(400);
  });

  it('lets the platform admin send the full payload', async () => {
    expect(await run(['platform_admin'], { name: 'x', is_active: false })).toBeUndefined();
    expect((await run(['platform_admin'], { name: 'x', extra: 1 }))?.statusCode).toBe(400);
  });
});
