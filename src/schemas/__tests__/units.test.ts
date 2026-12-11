import { describe, expect, it } from 'vitest';

import { type ProfileUnits, profileUnitsSchema } from '@/weight-and-balance.js';

const units: ProfileUnits = { weightUnit: 'kg', lengthUnit: 'mm' };

describe('profileUnitsSchema', () => {
  it.each([
    ['kilograms and millimeters', units],
    ['pounds and inches', { weightUnit: 'lb', lengthUnit: 'in' }],
  ])('accepts %s', (_, value) => {
    expect(profileUnitsSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a missing weight unit', { lengthUnit: 'mm' }],
    ['a missing length unit', { weightUnit: 'kg' }],
    ['an unknown weight unit', { ...units, weightUnit: 'g' }],
    ['an unknown length unit', { ...units, lengthUnit: 'yd' }],
    ['a misspelled key', { weightUnit: 'kg', lenghtUnit: 'mm' }],
  ])('rejects %s', (_, value) => {
    expect(profileUnitsSchema.safeParse(value).success).toBe(false);
  });
});
