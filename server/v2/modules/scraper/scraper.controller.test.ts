import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';

const { importFromPage } = vi.hoisted(() => ({ importFromPage: vi.fn() }));
vi.mock('./scraper.service', () => ({ scraperService: { importFromPage } }));
vi.mock('../../utils/scope', () => ({ getScope: () => ({ orgId: 'org-1', userId: 'user-1' }) }));

import { scraperController } from './scraper.controller';

// Locks the HTTP contract of POST import-page: with no AI fill the body is exactly
// what it was before the AI fallback existed; with an AI fill `aiFilled` is added
// and the message says so.

const quote = { sales_price: 1200, accommodation: 'Hotel Sol' };
const validation = { level: 'ok', issues: [] };
const baseResult = {
  quote,
  validation,
  supplierKey: 'acme',
  supplierName: 'Acme',
  created: false,
  specGenerated: false,
  specRestored: false,
  specNeedsReview: false,
  aiFilled: [] as string[],
  notes: [] as string[],
};

async function callImportPage(): Promise<{ status: number; body: Record<string, unknown> }> {
  let status = 0;
  let body: Record<string, unknown> = {};
  const done = new Promise<void>((resolve) => {
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json(payload: Record<string, unknown>) {
        body = payload;
        resolve();
        return res;
      },
    } as unknown as Response;
    scraperController.importPage({ body: {} } as Request, res, (err?: unknown) => {
      if (err) throw err;
    });
  });
  await done;
  return { status, body };
}

beforeEach(() => importFromPage.mockReset());

describe('scraperController.importPage', () => {
  it('is byte-identical to the old shape when the AI filled nothing', async () => {
    importFromPage.mockResolvedValue({ ...baseResult });
    const { status, body } = await callImportPage();
    expect(status).toBe(200);
    expect(body).toEqual({ success: true, message: 'Imported deal from Acme', data: { ...quote, validation } });
    expect(Object.keys(body.data as object)).not.toContain('aiFilled');
    expect(JSON.stringify(body)).toBe(JSON.stringify({ success: true, message: 'Imported deal from Acme', data: { ...quote, validation } }));
  });

  it('adds aiFilled and the check-them note when the AI filled fields', async () => {
    importFromPage.mockResolvedValue({ ...baseResult, aiFilled: ['sales_price', 'itinerary'] });
    const { body } = await callImportPage();
    expect(body.message).toBe('Imported deal from Acme. Some fields were read by AI from the page — check them.');
    expect(body.data).toEqual({ ...quote, validation, aiFilled: ['sales_price', 'itinerary'] });
  });

  it('says why the cruise section is missing when a cruise page met a holiday-only supplier', async () => {
    const warned = { level: 'warn', issues: [{ code: 'CRUISE_PAGE_ON_HOLIDAY_SPEC', level: 'warn', message: 'x' }] };
    // The sentence comes from the service (notes); the controller only joins it on.
    importFromPage.mockResolvedValue({
      ...baseResult,
      validation: warned,
      notes: ['This looks like a cruise page but no cruise supplier is set up for this site, so it was imported as a holiday.'],
    });
    const { body } = await callImportPage();
    expect(body.message).toBe(
      'Imported deal from Acme. This looks like a cruise page but no cruise supplier is set up for this site, so it was imported as a holiday.',
    );
    expect(Object.keys(body)).toEqual(['success', 'message', 'data']);
  });

  it('does not double a trailing full stop in the existing messages', async () => {
    importFromPage.mockResolvedValue({ ...baseResult, created: true, aiFilled: ['sales_price'] });
    const { body } = await callImportPage();
    expect(body.message).toBe(
      'Created supplier "Acme" from this page and generated its extraction spec — approve it in Supplier Scrapers. Some fields were read by AI from the page — check them.',
    );
  });

  it('keeps picks alongside aiFilled', async () => {
    importFromPage.mockResolvedValue({
      ...baseResult,
      aiFilled: ['no_of_nights'],
      picks: { applied: [], problems: [], preserved: [] },
    });
    const { body } = await callImportPage();
    const data = body.data as Record<string, unknown>;
    expect(data.aiFilled).toEqual(['no_of_nights']);
    expect(data.picks).toEqual({ supplierKey: 'acme', applied: [], problems: [], preserved: [], specNeedsReview: false });
  });
});
