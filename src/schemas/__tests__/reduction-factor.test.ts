import { describe, expect, it } from 'vitest';

import { reductionFactorSchema } from '@/weight-and-balance.js';

describe('reductionFactorSchema', () => {
  it.each([1, 100, 1000])('accepts %s', (factor) => {
    expect(reductionFactorSchema.parse(factor)).toBe(factor);
  });

  it.each([10, 0, -100, '100', Number.NaN])('rejects %s', (factor) => {
    expect(reductionFactorSchema.safeParse(factor).success).toBe(false);
  });
});
