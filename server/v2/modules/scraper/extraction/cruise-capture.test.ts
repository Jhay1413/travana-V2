import { describe, expect, it } from 'vitest';
import { runExtractionSpec, runExtractionSpecDetailed } from './extraction.interpreter';
import type { ExtractionSpec } from './extraction.types';
import { validateQuote } from './extraction.validate';
import { eligibleRepairFields } from './ai-repair';
import { classifyRepairedField } from './repair-candidates';
import { planAiFallback } from './fallback-plan';
import { supplierScraperSeed } from '../../../../../scripts/seed-data/supplier-scrapers';
import { applyFallbackFields } from './fallback-apply';
import { buildFallbackSlice, MAX_SLICE_CHARS } from './capture-slice';
import { verifyFallbackFields } from './fallback-verify';
import {
  TUI_CRUISE_DEEP, TUI_CRUISE_HEADINGS, TUI_CRUISE_TITLE, TUI_CRUISE_URL, TUI_CRUISE_VISIBLE,
} from './tui-cruise-capture.fixture';

const CRUISE_SPEC: ExtractionSpec = { version: 1, packageType: 'cruise', constants: { tour_operator: 'TUI' }, fields: {} };
const run = (spec: ExtractionSpec = CRUISE_SPEC) =>
  runExtractionSpec(spec, { title: TUI_CRUISE_TITLE, url: TUI_CRUISE_URL, text: TUI_CRUISE_VISIBLE, deepText: TUI_CRUISE_DEEP, headings: TUI_CRUISE_HEADINGS }, 'x');
const planFor = (spec: ExtractionSpec = CRUISE_SPEC) => {
  const { quote, cruiseLineFromOperator } = runExtractionSpecDetailed(spec, { title: TUI_CRUISE_TITLE, url: TUI_CRUISE_URL, text: TUI_CRUISE_VISIBLE, deepText: TUI_CRUISE_DEEP, headings: TUI_CRUISE_HEADINGS }, 'x');
  const validation = validateQuote(quote, { url: TUI_CRUISE_URL, text: TUI_CRUISE_VISIBLE, title: TUI_CRUISE_TITLE, spec, headings: TUI_CRUISE_HEADINGS });
  return { quote, plan: planAiFallback(quote, validation, spec, undefined, { title: TUI_CRUISE_TITLE, url: TUI_CRUISE_URL, headings: TUI_CRUISE_HEADINGS }, undefined, undefined, cruiseLineFromOperator) };
};
const capture = { title: TUI_CRUISE_TITLE, url: TUI_CRUISE_URL, headings: TUI_CRUISE_HEADINGS, text: TUI_CRUISE_VISIBLE, deepText: TUI_CRUISE_DEEP };
const NOW = new Date('2026-12-01');

describe('nights from the link', () => {
  const withQuery = (q: string) => `https://x.test/cruise/deal?${q}`;
  const nights = (url: string, spec: ExtractionSpec = CRUISE_SPEC) =>
    runExtractionSpec(spec, { title: '', url, text: 'nothing here' }, 'x').no_of_nights;

  it('reads the exact cruiseDuration and skips the duration RANGE on the same link', () => {
    expect(nights(withQuery('cruiseDuration=14&duration=8-14'))).toBe(14);
    expect(nights(TUI_CRUISE_URL)).toBe(14);
  });
  it('does not read a range as nights when it is the only parameter', () => {
    expect(nights(withQuery('duration=8-14'))).toBe(0);
  });
  it('still reads the plain duration and nights params', () => {
    expect(nights(withQuery('duration=7'))).toBe(7);
    expect(nights(withQuery('nights=10'))).toBe(10);
  });
  it('lets a page-stated value win over the link', () => {
    expect(nights(TUI_CRUISE_URL, { ...CRUISE_SPEC, constants: { tour_operator: 'TUI', no_of_nights: 10 } })).toBe(10);
  });
  it('imports this capture with 14 nights', () => {
    expect(run().no_of_nights).toBe(14);
  });
});

describe('ship name from hidden text reaches the AI slice', () => {
  const { plan } = planFor();

  it('plans the ship and the line for an operator-only cruise', () => {
    expect(plan.fields).toEqual(expect.arrayContaining(['ship_name', 'cruise_line']));
  });
  it('includes the ship heading in the slice and stays inside the budget', () => {
    const slice = buildFallbackSlice(capture, plan);
    expect(slice.segments.some((s) => s.includes('Marella Discovery 2'))).toBe(true);
    expect(slice.content.length).toBeLessThanOrEqual(MAX_SLICE_CHARS);
  });
  it('is not satisfied by "worshippers" or a "Ships" nav item, so the hidden text is searched', () => {
    const slice = buildFallbackSlice(capture, plan);
    expect(slice.content).toContain('HIDDEN TEXT EXCERPTS');
    expect(slice.segments.some((s) => /worshippers/.test(s) && !s.includes('Marella Discovery 2'))).toBe(false);
  });
  it('the verifier accepts the ship and line a model would answer', () => {
    const slice = buildFallbackSlice(capture, plan);
    const out = verifyFallbackFields(
      { ship_name: { value: 'Marella Discovery 2', evidence: 'Marella Discovery 2' }, cruise_line: { value: 'Marella Cruises', evidence: 'Marella Cruises' } },
      slice,
      NOW,
    );
    expect(out.fields).toEqual({ ship_name: 'Marella Discovery 2', cruise_line: 'Marella Cruises' });
    expect(out.rejected).toEqual([]);
  });
  it('a filled ship_name ends up in the response', () => {
    const fresh = planFor();
    applyFallbackFields(fresh.quote, { ship_name: 'Marella Discovery 2' }, fresh.plan);
    expect(fresh.quote.ship_name).toBe('Marella Discovery 2');
  });
  it('adds no named heading when no paragraph repeats its heading', () => {
    const slice = buildFallbackSlice(
      { ...capture, text: 'Plain\nSome unrelated paragraph that never repeats the heading above it at all.', deepText: 'Cabins\nA different sentence entirely about rooms and more rooms.' },
      plan,
    );
    expect(slice.content).not.toContain('NAMED HEADINGS');
  });
});

describe('cruise line read off the page when only the operator fallback is present', () => {
  it('reports the operator substitution as a fact and plans cruise_line', () => {
    const { quote, plan } = planFor();
    expect(quote.cruise_line).toBe('TUI');
    expect(runExtractionSpecDetailed(CRUISE_SPEC, { title: TUI_CRUISE_TITLE, url: TUI_CRUISE_URL, text: TUI_CRUISE_VISIBLE }, 'x').cruiseLineFromOperator).toBe(true);
    expect(plan.fields).toContain('cruise_line');
  });
  it('plans cruise_line when the spec has a cruise_line rule that resolves empty', () => {
    const spec: ExtractionSpec = { ...CRUISE_SPEC, fields: { cruise_line: { from: 'text', regex: 'NEVER-PRINTED (\w+)' } } };
    const { quote, plan } = planFor(spec);
    expect(quote.cruise_line).toBe('TUI');
    expect(plan.fields).toContain('cruise_line');
  });
  it('seeded cruise lines whose operator IS the line (rule with a literal fallback) are never planned', () => {
    const seeds = supplierScraperSeed.filter((x) => x.config.extraction?.fields?.cruise_line && x.config.extraction.fields.cruise_line.fallback !== undefined);
    expect(seeds.length).toBeGreaterThanOrEqual(5);
    for (const seed of seeds) {
      const sp = { ...seed.config.extraction, packageType: 'cruise' } as ExtractionSpec;
      const r = runExtractionSpecDetailed(sp, { title: '', url: 'https://x.test/deal', text: 'nothing readable here' }, 'x');
      expect(r.cruiseLineFromOperator, seed.supplierKey).toBe(false);
      const plan = planAiFallback(r.quote, validateQuote(r.quote, { url: 'https://x.test/deal', text: '', spec: sp }), sp, undefined, undefined, undefined, undefined, r.cruiseLineFromOperator);
      expect(plan.fields, seed.supplierKey).not.toContain('cruise_line');
    }
  });
  it('does not plan a declared cruise_line constant', () => {
    const spec = { ...CRUISE_SPEC, constants: { tour_operator: 'TUI', cruise_line: 'TUI' } };
    expect(planFor(spec).plan.fields).not.toContain('cruise_line');
  });
  it('does not plan a human-picked cruise_line rule', () => {
    const spec: ExtractionSpec = { ...CRUISE_SPEC, fields: { cruise_line: { from: 'title', regex: '^(.+?) \\|', group: 1, origin: 'picked' } } };
    const { quote, plan } = planFor(spec);
    expect(quote.cruise_line).toBe('Marella Cruises');
    expect(plan.fields).not.toContain('cruise_line');
  });
  it('does not plan a line the page really names', () => {
    const spec: ExtractionSpec = { ...CRUISE_SPEC, fields: { cruise_line: { from: 'title', regex: '^(.+?) \\|', group: 1 } } };
    expect(planFor(spec).plan.fields).not.toContain('cruise_line');
  });
  it('a verified AI line replaces the fallback and is reported; none verified keeps it and reports nothing', () => {
    const a = planFor();
    const filled = applyFallbackFields(a.quote, { cruise_line: 'Marella Cruises' }, a.plan);
    expect(a.quote.cruise_line).toBe('Marella Cruises');
    expect(filled.names).toContain('cruise_line');

    const b = planFor();
    const none = applyFallbackFields(b.quote, {}, b.plan);
    expect(b.quote.cruise_line).toBe('TUI');
    expect(none.names).toEqual([]);
  });
  it('repair: a planned fallback line counts as a failed rule; only a verified AI value is a candidate', () => {
    const { plan } = planFor();
    expect(classifyRepairedField({ planned: plan.fields.includes('cruise_line'), value: 'TUI', errorOnField: false })).toBe('failure');
    expect(eligibleRepairFields(['cruise_line'], plan.fields, CRUISE_SPEC)).toEqual(['cruise_line']);
    expect(eligibleRepairFields([], plan.fields, CRUISE_SPEC)).toEqual([]);
  });
});
