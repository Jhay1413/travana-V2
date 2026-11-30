import { describe, expect, it } from 'vitest';
import { importPageValidator, MAX_API_JSON_CHARS } from './scraper.validator';

function parse(apiJson: unknown) {
  return importPageValidator.parse({
    body: { url: 'https://example.com/deal', text: 'some page text', apiJson },
    query: {},
    params: {},
  }).body;
}

describe('importPageValidator apiJson', () => {
  it('keeps a normal apiJson untouched', () => {
    const blob = { price: 100, flights: [{ from: 'LHR' }] };
    expect(parse(blob).apiJson).toEqual(blob);
  });

  it('accepts a missing apiJson', () => {
    expect(parse(undefined).apiJson).toBeUndefined();
  });

  it('drops (does not reject) an apiJson over the serialised cap', () => {
    const body = parse({ big: 'x'.repeat(MAX_API_JSON_CHARS + 1) });
    expect(body.apiJson).toBeUndefined();
    expect(body.text).toBe('some page text');
  });

  it('keeps an apiJson just under the cap', () => {
    const blob = { big: 'x'.repeat(MAX_API_JSON_CHARS - 100) };
    expect(parse(blob).apiJson).toEqual(blob);
  });

  it('drops an apiJson that cannot be serialised instead of throwing', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(parse(circular).apiJson).toBeUndefined();
  });

  it('still allows text up to 500k so installed v18 bookmarklets keep working', () => {
    const result = importPageValidator.safeParse({
      body: { url: 'https://example.com/deal', text: 'a'.repeat(500_000) },
      query: {},
      params: {},
    });
    expect(result.success).toBe(true);
  });
});
