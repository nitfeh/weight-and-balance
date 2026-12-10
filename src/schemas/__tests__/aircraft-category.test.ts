import { describe, expect, it } from 'vitest';

import { aircraftCategorySchema } from '../../weight-and-balance.js';

describe('aircraftCategorySchema', () => {
  // 14 CFR 61.5(b)(1): the aircraft category ratings.
  it.each([
    'airplane',
    'rotorcraft',
    'glider',
    'lighterThanAir',
    'poweredLift',
    'poweredParachute',
    'weightShiftControl',
  ])('accepts %s', (category) => {
    expect(aircraftCategorySchema.parse(category)).toBe(category);
  });

  it.each([
    ['an envelope category', 'normal'],
    ['a class', 'helicopter'],
    ['the regulation spelling', 'lighter-than-air'],
    ['an empty string', ''],
  ])('rejects %s', (_, value) => {
    expect(aircraftCategorySchema.safeParse(value).success).toBe(false);
  });
});
