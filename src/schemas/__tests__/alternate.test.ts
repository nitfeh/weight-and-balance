import { describe, expect, it } from 'vitest';

import { alternateSchema } from '@/weight-and-balance.js';

describe('alternateSchema', () => {
  it.each([
    ['alternate fuel alone', { alternateFuel: 6000 }],
    ['no alternate fuel', { alternateFuel: 0 }],
    [
      "the aerodrome's maximum landing weight",
      { alternateFuel: 9000, aerodromeMaxLandingWeight: 130000 },
    ],
  ])('accepts %s', (_, value) => {
    expect(alternateSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['negative alternate fuel', { alternateFuel: -1 }],
    ['alternate fuel of NaN', { alternateFuel: Number.NaN }],
    ['no alternate fuel given', {}],
    [
      'a maximum landing weight of zero',
      { alternateFuel: 9000, aerodromeMaxLandingWeight: 0 },
    ],
    ['a misspelled key', { alternateFuel: 9000, fuelBurned: 9000 }],
  ])('rejects %s', (_, value) => {
    expect(alternateSchema.safeParse(value).success).toBe(false);
  });
});
