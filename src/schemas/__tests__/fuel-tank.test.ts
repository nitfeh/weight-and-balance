import { describe, expect, it } from 'vitest';

import { type FuelTank, fuelTankSchema } from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 6-1 (p. 6-2): a wing tank of 105.0 gal, 103.0 gal
// usable, at +61.0, at 6 lb/gal.
const leftTank: FuelTank = {
  id: 'left',
  arm: 61,
  capacity: 630,
  unusableFuel: 12,
};

// FAA-H-8083-1B, Fig. 9-5 (p. 9-4): tank 1, whose moment table runs to its
// full capacity of 12,000 lb. Moments are printed divided by 1,000; only the
// first and last rows are used here. No unusable fuel is ours.
const tank1: FuelTank = {
  id: 'tank1',
  capacity: 12000,
  unusableFuel: 0,
  momentTable: [
    { weight: 8500, moment: 8_433_000 },
    { weight: 12000, moment: 11_970_000 },
  ],
};

describe('fuelTankSchema', () => {
  it('accepts a tank with a moment table', () => {
    expect(fuelTankSchema.parse(tank1)).toEqual(tank1);
  });

  it.each([
    ['both an arm and a moment table', { ...tank1, arm: 995 }],
    [
      'neither an arm nor a moment table',
      { id: 'tank1', capacity: 12000, unusableFuel: 0 },
    ],
    [
      'a moment table of one row',
      { ...tank1, momentTable: [{ weight: 8500, moment: 8_433_000 }] },
    ],
    ['unusable fuel equal to capacity', { ...tank1, unusableFuel: 12000 }],
  ])('rejects a tank with %s', (_, tank) => {
    expect(fuelTankSchema.safeParse(tank).success).toBe(false);
  });

  it('accepts a tank', () => {
    expect(fuelTankSchema.parse(leftTank)).toEqual(leftTank);
  });

  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2): fuel at (-8.4 lateral offset).
  it.each([
    ['a fixed arm', { ...leftTank, lateralArm: -8.4 }],
    ['a moment table', { ...tank1, lateralArm: 0 }],
  ])('accepts a lateral arm on a tank with %s', (_, tank) => {
    expect(fuelTankSchema.parse(tank)).toEqual(tank);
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
    ['a lateral arm of NaN', { ...tank1, lateralArm: Number.NaN }],
    ['a missing unusable fuel', { id: 'left', arm: 61, capacity: 630 }],
    ['a misspelled key', { ...leftTank, capacty: 630 }],
  ])('rejects %s', (_, tank) => {
    expect(fuelTankSchema.safeParse(tank).success).toBe(false);
  });
});
