import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/database', async () => {
  const m = await import('../../test/capture-db');
  return { db: m.captureDb };
});

import { normaliseForMatch, travelHiddenRepository } from './travel-hidden.repository';
import { renderWhere, resetCapture, setRows, whereCalls } from '../../test/capture-db';

beforeEach(() => resetCapture());

describe('normaliseForMatch', () => {
  it('trims, lowercases and collapses spaces like the Import Deal matcher', () => {
    expect(normaliseForMatch('  Costa   BLANCA ')).toBe('costa blanca');
  });
});

describe('matchVisibility', () => {
  it('matches the name case- and space-insensitively and returns each row\'s visibility', async () => {
    setRows([{ visible: false }, { visible: true }]);
    const result = await travelHiddenRepository.matchVisibility('country', ' SPAIN ');
    expect(result).toEqual([false, true]);
    const { text, params } = renderWhere(0);
    expect(text).toContain('regexp_replace(trim(');
    expect(text).toContain('\\s+');
    expect(params).toContain('spain');
  });

  it('scopes to the parent when given', async () => {
    setRows([]);
    await travelHiddenRepository.matchVisibility('destination', 'Costa', 'c1');
    expect(renderWhere(0).params).toEqual(['costa', 'c1']);
    resetCapture();
    setRows([]);
    await travelHiddenRepository.matchVisibility('hotel', 'Sol', 'r1');
    expect(renderWhere(0).params).toEqual(['sol', 'r1']);
    resetCapture();
    setRows([]);
    await travelHiddenRepository.matchVisibility('resort', 'Calpe');
    expect(renderWhere(0).params).toEqual(['calpe']);
  });

  it('every board basis and room type check queries the table', async () => {
    setRows([{ visible: true }]);
    expect(await travelHiddenRepository.matchVisibility('board-basis', 'HB')).toEqual([true]);
    expect(await travelHiddenRepository.matchVisibility('room-types', 'Double')).toEqual([true]);
  });

  it('does not query for a blank name', async () => {
    expect(await travelHiddenRepository.matchVisibility('country', '   ')).toEqual([]);
    expect(whereCalls).toHaveLength(0);
  });
});
