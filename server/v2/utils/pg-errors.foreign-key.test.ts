import { describe, expect, it } from 'vitest';
import { isForeignKeyViolation } from './pg-errors';

describe('isForeignKeyViolation', () => {
  it('recognises 23503 directly and wrapped as a cause', () => {
    expect(isForeignKeyViolation({ code: '23503' })).toBe(true);
    expect(isForeignKeyViolation({ cause: { code: '23503' } })).toBe(true);
  });

  it('ignores other errors', () => {
    expect(isForeignKeyViolation({ code: '23505' })).toBe(false);
    expect(isForeignKeyViolation(new Error('x'))).toBe(false);
    expect(isForeignKeyViolation(null)).toBe(false);
    expect(isForeignKeyViolation('23503')).toBe(false);
  });
});
