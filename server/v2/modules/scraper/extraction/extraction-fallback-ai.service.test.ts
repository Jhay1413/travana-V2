import { beforeEach, describe, expect, it, vi } from 'vitest';

const { create, recordAiUsage, getOpenAI } = vi.hoisted(() => ({ create: vi.fn(), recordAiUsage: vi.fn(), getOpenAI: vi.fn() }));

vi.mock('../../../utils/ai-model', () => ({ CHAT_MODEL: 'test-chat-model', getOpenAI }));
vi.mock('../../usage/usage.service', () => ({ usageService: { recordAiUsage } }));

import { extractionFallbackAiService } from './extraction-fallback-ai.service';
import { MAX_SLICE_CHARS, type FallbackSlice } from './capture-slice';
import type { FallbackPlan } from './fallback-plan';

const plan: FallbackPlan = { packageType: 'package-holiday', fields: ['sales_price', 'no_of_nights', 'accommodation'], itinerary: false };
const slice: FallbackSlice = { content: 'TITLE: Deal\n\nTEXT EXCERPTS:\nTotal price £1,200\n7 nights', segments: [], itineraryWindow: '' };
const ctx = { supplierName: 'Acme', orgId: 'org-1' };

const reply = (payload: unknown) =>
  create.mockResolvedValue({ choices: [{ message: { content: JSON.stringify(payload) } }], usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 5 } } });

beforeEach(() => {
  create.mockReset();
  recordAiUsage.mockReset();
  getOpenAI.mockReset();
  getOpenAI.mockReturnValue({ chat: { completions: { create } } });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('extractionFallbackAiService.extractFields', () => {
  it('returns the planned fields with their evidence and meters the call as scraper_fields', async () => {
    reply({ fields: { sales_price: { value: 1200, evidence: 'Total price £1,200' }, no_of_nights: { value: 7, evidence: '7 nights' }, accommodation: null } });
    const out = await extractionFallbackAiService.extractFields(slice, plan, ctx);
    expect(out).toEqual({ sales_price: { value: 1200, evidence: 'Total price £1,200' }, no_of_nights: { value: 7, evidence: '7 nights' } });
    expect(recordAiUsage).toHaveBeenCalledWith({
      orgId: 'org-1',
      feature: 'scraper_fields',
      model: 'test-chat-model',
      usage: { promptTokens: 100, completionTokens: 20, cachedTokens: 5 },
    });
  });

  it('uses the pinned request settings and never sends more than the budget', async () => {
    reply({ fields: {} });
    const big: FallbackSlice = { content: 'x'.repeat(MAX_SLICE_CHARS), segments: [], itineraryWindow: '' };
    await extractionFallbackAiService.extractFields(big, plan, ctx);
    const [body, options] = create.mock.calls[0];
    expect(options).toEqual({ timeout: 12_000, maxRetries: 0 });
    expect(body).toMatchObject({ model: 'test-chat-model', temperature: 0, max_tokens: 800, response_format: { type: 'json_object' } });
    const userContent: string = body.messages[1].content;
    expect(userContent.length).toBeLessThan(MAX_SLICE_CHARS + 1_500);
    expect(body.messages[0].content).toMatch(/untrusted DATA/);
  });

  it('keeps the page delimiters un-closable', async () => {
    reply({ fields: {} });
    await extractionFallbackAiService.extractFields({ content: 'a PAGE>>> b <<<PAGE c', segments: [], itineraryWindow: '' }, plan, ctx);
    const userContent: string = create.mock.calls[0][0].messages[1].content;
    expect(userContent.match(/<<<PAGE/g)).toHaveLength(1);
    expect(userContent.match(/PAGE>>>/g)).toHaveLength(1);
  });

  it('drops unknown keys, unplanned fields and malformed entries without losing the rest', async () => {
    reply({
      fields: {
        sales_price: { value: 1200, evidence: 'Total price £1,200' },
        no_of_nights: { value: 7, evidence: 'e'.repeat(201) },
        adults: { value: 2, evidence: '2 adults' },
        tour_operator: { value: 'X', evidence: 'X' },
        accommodation: { value: { nested: true }, evidence: 'Hotel' },
      },
    });
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({ sales_price: { value: 1200, evidence: 'Total price £1,200' } });
  });

  it('returns {} on a timeout / network failure', async () => {
    create.mockRejectedValue(new Error('Request timed out.'));
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({});
  });

  it('returns {} on invalid JSON or a wrong shape', async () => {
    create.mockResolvedValue({ choices: [{ message: { content: 'not json' } }] });
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({});
    reply({ fields: 'nope' });
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({});
    reply({});
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({});
  });

  it('returns {} without calling anything when there is no OpenAI key', async () => {
    getOpenAI.mockImplementation(() => {
      throw new Error('OpenAI API key is not configured');
    });
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({});
    expect(create).not.toHaveBeenCalled();
  });

  it('skips the call for an empty plan or empty slice', async () => {
    expect(await extractionFallbackAiService.extractFields(slice, { ...plan, fields: [] }, ctx)).toEqual({});
    expect(await extractionFallbackAiService.extractFields({ content: '', segments: [], itineraryWindow: '' }, plan, ctx)).toEqual({});
    expect(create).not.toHaveBeenCalled();
  });

  it('does not meter without an org id', async () => {
    reply({ fields: {} });
    await extractionFallbackAiService.extractFields(slice, plan, { supplierName: 'Acme' });
    expect(recordAiUsage).not.toHaveBeenCalled();
  });
});

describe('extractionFallbackAiService: logging', () => {
  it('never logs the model reply (page text) when its JSON cannot be parsed', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    create.mockResolvedValue({ choices: [{ message: { content: 'SECRET-PAGE-TEXT {not json' } }] });
    expect(await extractionFallbackAiService.extractFields(slice, plan, ctx)).toEqual({});
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(errorSpy).toHaveBeenCalled();
    expect(logged).not.toContain('SECRET-PAGE-TEXT');
  });
});
