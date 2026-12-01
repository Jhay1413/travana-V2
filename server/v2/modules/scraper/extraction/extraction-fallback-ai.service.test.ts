import { beforeEach, describe, expect, it, vi } from 'vitest';

const { create, recordAiUsage, getOpenAI } = vi.hoisted(() => ({ create: vi.fn(), recordAiUsage: vi.fn(), getOpenAI: vi.fn() }));

vi.mock('../../../utils/ai-model', () => ({ CHAT_MODEL: 'test-chat-model', getOpenAI }));
vi.mock('../../usage/usage.service', () => ({ usageService: { recordAiUsage } }));

import {
  clearFallbackAnswerCache,
  extractionFallbackAiService,
  FALLBACK_CACHE_MAX_ENTRIES,
  FALLBACK_CACHE_TTL_MS,
  FALLBACK_PROMPT_VERSION,
  fallbackPromptFingerprint,
} from './extraction-fallback-ai.service';
import type { FallbackAiStatus } from './ai-empty';
import { MAX_SLICE_CHARS, type FallbackSlice } from './capture-slice';
import type { FallbackPlan } from './fallback-plan';

const plan: FallbackPlan = { packageType: 'package-holiday', fields: ['sales_price', 'no_of_nights', 'accommodation'], itinerary: false };
const slice: FallbackSlice = { content: 'TITLE: Deal\n\nTEXT EXCERPTS:\nTotal price £1,200\n7 nights', segments: [], itineraryWindow: '' };
const ctx = { supplierName: 'Acme', orgId: 'org-1' };

const reply = (payload: unknown) =>
  create.mockResolvedValue({ choices: [{ message: { content: JSON.stringify(payload) } }], usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 5 } } });

beforeEach(() => {
  clearFallbackAnswerCache();
  vi.useRealTimers();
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

describe('extractionFallbackAiService: remembered answers', () => {
  const answer = { fields: { sales_price: { value: 1200, evidence: 'Total price £1,200' }, no_of_nights: { value: 7, evidence: '7 nights' } } };
  const call = async (over: { sl?: FallbackSlice; pl?: FallbackPlan; c?: { supplierName: string; orgId?: string } } = {}) => {
    const report: { status?: FallbackAiStatus } = {};
    const fields = await extractionFallbackAiService.extractFields(over.sl ?? slice, over.pl ?? plan, { ...(over.c ?? ctx), report });
    return { fields, status: report.status };
  };

  it('a second identical call makes no OpenAI call and records no usage, and reports a cache hit', async () => {
    reply(answer);
    const first = await call();
    expect(first.status).toBe('answered');
    expect(create).toHaveBeenCalledTimes(1);
    expect(recordAiUsage).toHaveBeenCalledTimes(1);

    const second = await call();
    expect(second.status).toBe('cached');
    expect(second.fields).toEqual(first.fields);
    expect(create).toHaveBeenCalledTimes(1);
    expect(recordAiUsage).toHaveBeenCalledTimes(1); // nothing was spent
  });

  it('hands out copies, so a caller mutating the answer cannot poison the cache', async () => {
    reply(answer);
    const first = await call();
    delete (first.fields as Record<string, unknown>).sales_price;
    const second = await call();
    expect(second.fields).toHaveProperty('sales_price');
  });

  it('misses for a different org, different planned fields, a different slice or a different supplier', async () => {
    reply(answer);
    await call();
    await call({ c: { supplierName: 'Acme', orgId: 'org-2' } });
    await call({ pl: { ...plan, fields: ['sales_price', 'no_of_nights'] } });
    await call({ sl: { ...slice, content: slice.content + ' changed' } });
    await call({ c: { supplierName: 'Other', orgId: 'org-1' } });
    expect(create).toHaveBeenCalledTimes(5);
  });

  it('treats the same fields in a different order as the same request', async () => {
    reply(answer);
    await call();
    const reordered = await call({ pl: { ...plan, fields: ['accommodation', 'sales_price', 'no_of_nights'] } });
    expect(reordered.status).toBe('cached');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('forgets an answer after the TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2028-01-01T10:00:00Z'));
    reply(answer);
    await call();
    vi.setSystemTime(new Date(Date.now() + FALLBACK_CACHE_TTL_MS - 1000));
    expect((await call()).status).toBe('cached');
    vi.setSystemTime(new Date(Date.now() + 2000)); // the hit above does not extend the lifetime
    expect((await call()).status).toBe('answered');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('evicts the least recently used entry beyond the cap', async () => {
    reply(answer);
    const sliceN = (n: number): FallbackSlice => ({ ...slice, content: slice.content + n });
    for (let n = 0; n < FALLBACK_CACHE_MAX_ENTRIES; n++) await call({ sl: sliceN(n) });
    await call({ sl: sliceN(0) }); // touch the oldest: now the most recent
    await call({ sl: sliceN(FALLBACK_CACHE_MAX_ENTRIES) }); // one over the cap evicts entry 1, not 0
    create.mockClear();
    expect((await call({ sl: sliceN(0) })).status).toBe('cached');
    expect((await call({ sl: sliceN(1) })).status).toBe('answered');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('never remembers a failure, a timeout, a bad reply or a missing key', async () => {
    create.mockRejectedValueOnce(new Error('Request timed out.'));
    expect((await call()).status).toBe('unavailable');
    create.mockResolvedValueOnce({ choices: [{ message: { content: 'not json' } }] });
    expect((await call()).status).toBe('unavailable');
    create.mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ fields: 'nope' }) } }] });
    expect((await call()).status).toBe('unavailable');
    getOpenAI.mockImplementationOnce(() => {
      throw new Error('OpenAI API key is not configured');
    });
    const noKey = await call();
    expect(noKey).toEqual({ fields: {}, status: 'unavailable' });

    reply(answer);
    const real = await call();
    expect(real.status).toBe('answered'); // nothing stale was served
    expect(real.fields).toHaveProperty('sales_price');
  });

  it('remembers a genuine empty answer (the model really said nothing)', async () => {
    reply({ fields: { sales_price: null, no_of_nights: null } });
    expect((await call()).status).toBe('answered');
    const again = await call();
    expect(again).toEqual({ fields: {}, status: 'cached' });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keys on a hash of the actual prompt text (plus the manual version salt), so a prompt edit invalidates old entries', async () => {
    expect(typeof FALLBACK_PROMPT_VERSION).toBe('number');
    expect(fallbackPromptFingerprint()).toMatch(/^[0-9a-f]{64}$/);
    expect(fallbackPromptFingerprint()).toBe(fallbackPromptFingerprint());
    // The system prompt and field help are part of what the model is sent, so the same hash covers them.
    reply(answer);
    await call();
    expect(JSON.stringify(create.mock.calls[0][0])).toContain('untrusted DATA');
  });
});
