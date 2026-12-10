import { describe, expect, it } from 'vitest';

import { type OilDensity, oilDensitySchema } from '@/weight-and-balance.js';

const density: OilDensity = {
  weight: 1.875,
  weightUnit: 'lb',
  volumeUnit: 'usQuart',
};

describe('oilDensitySchema', () => {
  it.each([
    ['pounds per US quart', density],
    [
      'pounds per US gallon',
      { weight: 7.5, weightUnit: 'lb', volumeUnit: 'usGallon' },
    ],
    [
      'kilograms per liter',
      { weight: 0.88, weightUnit: 'kg', volumeUnit: 'liter' },
    ],
  ])('accepts %s', (_, value) => {
    expect(oilDensitySchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a weight of zero', { ...density, weight: 0 }],
    ['a negative weight', { ...density, weight: -1.875 }],
    ['a weight of NaN', { ...density, weight: Number.NaN }],
    ['an infinite weight', { ...density, weight: Infinity }],
    ['an unknown volume unit', { ...density, volumeUnit: 'impQuart' }],
    ['an unknown weight unit', { ...density, weightUnit: 'g' }],
    ['a misspelled key', { ...density, volume: 'usQuart' }],
  ])('rejects %s', (_, value) => {
    expect(oilDensitySchema.safeParse(value).success).toBe(false);
  });
});
