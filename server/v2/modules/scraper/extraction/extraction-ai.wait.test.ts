import { describe, expect, it } from 'vitest';
import { dropUnprovenWait } from './extraction-ai.service';
import type { ExtractionSpec } from './extraction.types';

const specWith = (textMatches?: string): ExtractionSpec => ({
  version: 1,
  fields: {},
  ...(textMatches ? { wait: { textMatches, timeoutMs: 30000 } } : {}),
});
const PAGE = '£\n1905.00\npp\nTotal price £3810.00';

describe('dropUnprovenWait (a generated ready-pattern must match its own source page)', () => {
  it('stores the spec without wait when the pattern does not match the page it was learned from', () => {
    const out = dropUnprovenWait(specWith('£\\d+[.,]?\\d*pp'), PAGE);
    expect(out.wait).toBeUndefined();
    expect(out.fields).toEqual({});
  });
  it('drops an invalid pattern too', () => {
    expect(dropUnprovenWait(specWith('£(\\d+'), PAGE).wait).toBeUndefined();
  });
  it('keeps a pattern the page matches', () => {
    expect(dropUnprovenWait(specWith('Total price £[\\d.]+'), PAGE).wait?.textMatches).toBe('Total price £[\\d.]+');
  });
  it('leaves a spec with no wait alone', () => {
    const spec = specWith();
    expect(dropUnprovenWait(spec, PAGE)).toBe(spec);
  });
});
