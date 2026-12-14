import { describe, expect, it } from 'vitest';

import {
  type ProfileUnits,
  areaUnitSchema,
  floorLoadUnitsSchema,
  profileUnitsSchema,
} from '@/weight-and-balance.js';

const units: ProfileUnits = { weightUnit: 'kg', lengthUnit: 'mm' };

describe('profileUnitsSchema', () => {
  it.each([
    ['kilograms and millimeters', units],
    ['pounds and inches', { weightUnit: 'lb', lengthUnit: 'in' }],
    [
      'pounds, inches and square feet',
      { weightUnit: 'lb', lengthUnit: 'in', areaUnit: 'ft2' },
    ],
  ])('accepts %s', (_, value) => {
    expect(profileUnitsSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a missing weight unit', { lengthUnit: 'mm' }],
    ['a missing length unit', { weightUnit: 'kg' }],
    ['an unknown weight unit', { ...units, weightUnit: 'g' }],
    ['an unknown length unit', { ...units, lengthUnit: 'yd' }],
    ['a misspelled key', { weightUnit: 'kg', lenghtUnit: 'mm' }],
    ['an unknown area unit', { ...units, areaUnit: 'yd2' }],
  ])('rejects %s', (_, value) => {
    expect(profileUnitsSchema.safeParse(value).success).toBe(false);
  });
});

describe('areaUnitSchema', () => {
  it('has the square of each length unit', () => {
    expect(areaUnitSchema.options).toEqual(['in2', 'ft2', 'm2', 'cm2', 'mm2']);
  });
});

describe('floorLoadUnitsSchema', () => {
  it('accepts a weight and an area unit', () => {
    const value = { weightUnit: 'lb', areaUnit: 'ft2' };
    expect(floorLoadUnitsSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a missing area unit', { weightUnit: 'lb' }],
    ['a missing weight unit', { areaUnit: 'ft2' }],
    ['a length unit', { weightUnit: 'lb', areaUnit: 'ft' }],
    ['an unknown key', { weightUnit: 'lb', areaUnit: 'ft2', lengthUnit: 'in' }],
  ])('rejects %s', (_, value) => {
    expect(floorLoadUnitsSchema.safeParse(value).success).toBe(false);
  });
});
