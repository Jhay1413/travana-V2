import { describe, expect, it } from 'vitest';
import { dateAppearsIn, nameAppears, nightsFromEvidence, parseMoneyEvidence } from './value-evidence';

describe('dateAppearsIn', () => {
  it('matches ISO', () => expect(dateAppearsIn('Departs 2027-03-12 ok', '2027-03-12')).toBe(true));
  it('matches dd/mm/yyyy in UK order', () => {
    expect(dateAppearsIn('on 12/03/2027', '2027-03-12')).toBe(true);
    expect(dateAppearsIn('on 12/03/27', '2027-03-12')).toBe(true);
  });
  it('rejects the US day/month swap', () => {
    expect(dateAppearsIn('on 03/12/2027', '2027-03-12')).toBe(false);
  });
  it('matches "12 Mar", "12th March" and "Mar 12"', () => {
    expect(dateAppearsIn('Fri 12 Mar', '2027-03-12')).toBe(true);
    expect(dateAppearsIn('the 12th March', '2027-03-12')).toBe(true);
    expect(dateAppearsIn('Mar 12', '2027-03-12')).toBe(true);
  });
  it('rejects a different day or month', () => {
    expect(dateAppearsIn('13 Mar', '2027-03-12')).toBe(false);
    expect(dateAppearsIn('12 Apr', '2027-03-12')).toBe(false);
    expect(dateAppearsIn('3 Dec', '2027-03-12')).toBe(false);
  });
  it('rejects a printed year that differs', () => {
    expect(dateAppearsIn('12 Mar 2026', '2027-03-12')).toBe(false);
    expect(dateAppearsIn('12 Mar 2027', '2027-03-12')).toBe(true);
  });
  it('rejects non-ISO input', () => expect(dateAppearsIn('12 Mar', 'nope')).toBe(false));
});

describe('nameAppears', () => {
  it('matches a whole phrase case-insensitively', () => {
    expect(nameAppears('Visit Santa Cruz de Tenerife today', 'SANTA CRUZ DE TENERIFE')).toBe(true);
  });
  it('rejects a substring inside a longer word', () => {
    expect(nameAppears('Jerome and friends', 'rome')).toBe(false);
    expect(nameAppears('Romeo', 'rome')).toBe(false);
  });
  it('handles accents', () => {
    expect(nameAppears('Arrive in São Paulo at noon', 'são paulo')).toBe(true);
    expect(nameAppears('Málagas', 'Málaga')).toBe(false);
  });
  it('collapses whitespace on both sides', () => {
    expect(nameAppears('Santa   Cruz\n de  Tenerife', ' Santa Cruz  de Tenerife ')).toBe(true);
  });
  it('never matches an empty name', () => expect(nameAppears('anything', '  ')).toBe(false));
});

describe('parseMoneyEvidence', () => {
  it.each([
    ['£1,234.50', 1234.5],
    ['1234', 1234],
    ['£899pp', 899],
    ['£899 per person', 899],
    ['GBP 2,000', 2000],
    ['  $1,000.5 ', 1000.5],
    ['€45', 45],
  ])('%s -> %s', (input, expected) => expect(parseMoneyEvidence(input)).toBe(expected));

  it.each([
    ['from £1,200 to £1,500'],
    [''],
    ['no money here'],
    ['£1.234'],
    ['£12,34'],
    ['£0'],
  ])('%j -> null', (input) => expect(parseMoneyEvidence(input)).toBeNull());
});

describe('nightsFromEvidence', () => {
  it.each([
    ['7 nights', 7],
    ['7-night cruise', 7],
    ['14 Nts', 14],
    ['1 night', 1],
  ])('%s -> %s', (input, expected) => expect(nightsFromEvidence(input)).toBe(expected));

  it.each([[''], ['seven nights'], ['0 nights'], ['100 nights'], ['7 days']])('%j -> null', (input) =>
    expect(nightsFromEvidence(input)).toBeNull(),
  );
});
