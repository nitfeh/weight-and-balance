import { describe, expect, it } from 'vitest';

import { type FuelLoad, fuelLoadSchema } from '../../weight-and-balance.js';

const fuelLoad: FuelLoad = { tankId: 'left', weight: 420, basis: 'usable' };

describe('fuelLoadSchema', () => {
  it.each([
    ['usable fuel', fuelLoad],
    ['total fuel', { ...fuelLoad, basis: 'total' }],
    ['zero fuel', { ...fuelLoad, weight: 0 }],
  ])('accepts %s', (_, load) => {
    expect(fuelLoadSchema.parse(load)).toEqual(load);
  });

  it('defaults to total fuel when there is no basis', () => {
    expect(fuelLoadSchema.parse({ tankId: 'left', weight: 420 })).toEqual({
      tankId: 'left',
      weight: 420,
      basis: 'total',
    });
  });

  it.each([
    ['a negative weight', { ...fuelLoad, weight: -1 }],
    ['a weight of NaN', { ...fuelLoad, weight: Number.NaN }],
    ['an unknown basis', { ...fuelLoad, basis: 'gallons' }],
    ['an empty tank id', { ...fuelLoad, tankId: '' }],
    ['a misspelled key', { ...fuelLoad, tank: 'left' }],
  ])('rejects %s', (_, load) => {
    expect(fuelLoadSchema.safeParse(load).success).toBe(false);
  });
});
