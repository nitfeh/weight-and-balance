import { describe, expect, it } from 'vitest';

import { fuelBurnBeforeLandingOptionsSchema } from '@/weight-and-balance.js';

describe('fuelBurnBeforeLandingOptionsSchema', () => {
  it('accepts a category', () => {
    expect(
      fuelBurnBeforeLandingOptionsSchema.parse({ category: 'normal' }),
    ).toEqual({ category: 'normal' });
  });

  it('accepts no category, for a profile with no CG envelope', () => {
    expect(fuelBurnBeforeLandingOptionsSchema.parse({})).toEqual({});
  });

  it.each([
    ['an empty category', { category: '' }],
    ['a misspelled key', { categry: 'normal' }],
  ])('rejects %s', (_, value) => {
    expect(fuelBurnBeforeLandingOptionsSchema.safeParse(value).success).toBe(
      false,
    );
  });
});
