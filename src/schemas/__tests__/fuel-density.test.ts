import { describe, expect, it } from 'vitest';

import { type FuelDensity, fuelDensitySchema } from '@/weight-and-balance.js';

const density: FuelDensity = {
  weight: 6,
  weightUnit: 'lb',
  volumeUnit: 'usGallon',
};

describe('fuelDensitySchema', () => {
  it.each([
    ['pounds per US gallon', density],
    [
      'kilograms per liter',
      { weight: 0.72, weightUnit: 'kg', volumeUnit: 'liter' },
    ],
  ])('accepts %s', (_, value) => {
    expect(fuelDensitySchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a weight of zero', { ...density, weight: 0 }],
    ['a negative weight', { ...density, weight: -6 }],
    ['a weight of NaN', { ...density, weight: Number.NaN }],
    ['an infinite weight', { ...density, weight: Infinity }],
    ['an unknown volume unit', { ...density, volumeUnit: 'impGallon' }],
    ['an unknown weight unit', { ...density, weightUnit: 'g' }],
    ['a misspelled key', { ...density, volume: 'usGallon' }],
  ])('rejects %s', (_, value) => {
    expect(fuelDensitySchema.safeParse(value).success).toBe(false);
  });
});
