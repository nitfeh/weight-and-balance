import { describe, expect, it } from 'vitest';

import { type FuelTank, fuelTankSchema } from '../../weight-and-balance.js';

// FAA-H-8083-1B, Fig. 6-1 (p. 6-2): a wing tank of 105.0 gal, 103.0 gal
// usable, at +61.0, at 6 lb/gal.
const leftTank: FuelTank = {
  id: 'left',
  arm: 61,
  capacity: 630,
  unusableFuel: 12,
};

describe('fuelTankSchema', () => {
  it('accepts a tank', () => {
    expect(fuelTankSchema.parse(leftTank)).toEqual(leftTank);
  });

  it('accepts a negative arm', () => {
    expect(fuelTankSchema.safeParse({ ...leftTank, arm: -14 }).success).toBe(
      true,
    );
  });

  it('accepts no unusable fuel', () => {
    expect(
      fuelTankSchema.safeParse({ ...leftTank, unusableFuel: 0 }).success,
    ).toBe(true);
  });

  it.each([
    ['an empty id', { ...leftTank, id: '' }],
    ['a zero capacity', { ...leftTank, capacity: 0, unusableFuel: 0 }],
    ['a negative capacity', { ...leftTank, capacity: -630 }],
    ['a capacity of NaN', { ...leftTank, capacity: Number.NaN }],
    [
      'an infinite capacity',
      { ...leftTank, capacity: Number.POSITIVE_INFINITY },
    ],
    ['negative unusable fuel', { ...leftTank, unusableFuel: -12 }],
    ['unusable fuel equal to capacity', { ...leftTank, unusableFuel: 630 }],
    ['unusable fuel above capacity', { ...leftTank, unusableFuel: 631 }],
    ['an infinite arm', { ...leftTank, arm: Number.POSITIVE_INFINITY }],
    ['a missing unusable fuel', { id: 'left', arm: 61, capacity: 630 }],
    ['a misspelled key', { ...leftTank, capacty: 630 }],
  ])('rejects %s', (_, tank) => {
    expect(fuelTankSchema.safeParse(tank).success).toBe(false);
  });
});
