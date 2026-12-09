import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type FuelLoad,
  type Loading,
  findFuelProblems,
  findFuelUsedProblems,
  fuelLoadSchema,
  resolveUsableFuel,
} from '../weight-and-balance.js';

// FAA-H-8083-1B, Fig. 6-1 (p. 6-2): two wing tanks of 105.0 gal, 103.0 gal
// usable, at +61.0. At 6 lb/gal (Fig. 6-3 loads 140 gal as 840 lb), each
// holds 630 lb, 12 lb of it unusable. Empty weight is Fig. 6-3's; the other
// weights only fill the profile. The envelope is ours.
const twin: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 3404,
  basicEmptyArm: 35.28,
  maxRampWeight: 5200,
  maxTakeoffWeight: 5200,
  maxLandingWeight: 5200,
  stations: [],
  fuelTanks: [
    { id: 'left', arm: 61, capacity: 630, unusableFuel: 12 },
    { id: 'right', arm: 61, capacity: 630, unusableFuel: 12 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 5200, arm: 32 }],
      aftLimits: [{ weight: 5200, arm: 43.6 }],
    },
  ],
};

const usable = (tankId: string, weight: number): FuelLoad => ({
  tankId,
  weight,
  basis: 'usable',
});
const total = (tankId: string, weight: number): FuelLoad => ({
  tankId,
  weight,
  basis: 'total',
});

describe('findFuelProblems', () => {
  // Fig. 6-3's 840 lb, split evenly between the tanks.
  it('finds no problems when every load fits its tank', () => {
    expect(
      findFuelProblems(twin, [usable('left', 420), usable('right', 420)]),
    ).toEqual([]);
  });

  it('finds no problems with no fuel loads', () => {
    expect(findFuelProblems(twin, [])).toEqual([]);
  });

  it.each([
    ['full usable fuel', usable('left', 618)],
    ['full total fuel', total('left', 630)],
    ['total fuel equal to the unusable fuel', total('left', 12)],
    ['no usable fuel', usable('left', 0)],
  ])('accepts %s', (_, fuelLoad) => {
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([]);
  });

  it('reports a tank id that names no tank', () => {
    expect(findFuelProblems(twin, [usable('tip', 100)])).toEqual([
      { code: 'unknownTank', loadIndex: 0, tankId: 'tip' },
    ]);
  });

  it('reports every load after the first in the same tank', () => {
    expect(
      findFuelProblems(twin, [
        usable('left', 100),
        usable('left', 100),
        total('left', 100),
      ]),
    ).toEqual([
      { code: 'tankListedTwice', loadIndex: 1, tankId: 'left' },
      { code: 'tankListedTwice', loadIndex: 2, tankId: 'left' },
    ]);
  });

  it.each([
    ['usable fuel above usable capacity', usable('left', 618.0001)],
    ['total fuel above capacity', total('left', 630.0001)],
    [
      'parsed fuel with no basis above capacity',
      fuelLoadSchema.parse({ tankId: 'left', weight: 631 }),
    ],
  ])('reports %s', (_, fuelLoad) => {
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([
      { code: 'overCapacity', loadIndex: 0, tankId: 'left' },
    ]);
  });

  it.each([
    ['total fuel below the unusable fuel', total('left', 11.9)],
    ['zero total fuel', total('left', 0)],
    [
      'parsed fuel with no basis below the unusable fuel',
      fuelLoadSchema.parse({ tankId: 'left', weight: 0 }),
    ],
  ])('reports %s', (_, fuelLoad) => {
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([
      { code: 'belowUnusableFuel', loadIndex: 0, tankId: 'left' },
    ]);
  });

  it('reports problems in load order, one for each load', () => {
    expect(
      findFuelProblems(twin, [
        total('right', 700),
        usable('left', 420),
        total('right', 0),
        usable('tip', 50),
      ]),
    ).toEqual([
      { code: 'overCapacity', loadIndex: 0, tankId: 'right' },
      { code: 'tankListedTwice', loadIndex: 2, tankId: 'right' },
      { code: 'unknownTank', loadIndex: 3, tankId: 'tip' },
    ]);
  });
});

describe('resolveUsableFuel', () => {
  it('keeps usable fuel as it is', () => {
    expect(
      resolveUsableFuel(twin, [usable('left', 420), usable('right', 420)]),
    ).toEqual([
      { tankId: 'left', weight: 420, unusableSubtracted: 0 },
      { tankId: 'right', weight: 420, unusableSubtracted: 0 },
    ]);
  });

  it('subtracts the unusable fuel from total fuel and reports it', () => {
    expect(
      resolveUsableFuel(twin, [total('left', 432), total('right', 432)]),
    ).toEqual([
      { tankId: 'left', weight: 420, unusableSubtracted: 12 },
      { tankId: 'right', weight: 420, unusableSubtracted: 12 },
    ]);
  });

  it('treats parsed fuel with no basis as total fuel', () => {
    const fuelLoad = fuelLoadSchema.parse({ tankId: 'left', weight: 432 });
    expect(resolveUsableFuel(twin, [fuelLoad])).toEqual([
      { tankId: 'left', weight: 420, unusableSubtracted: 12 },
    ]);
  });

  it('gives no usable fuel for total fuel equal to the unusable fuel', () => {
    expect(resolveUsableFuel(twin, [total('left', 12)])).toEqual([
      { tankId: 'left', weight: 0, unusableSubtracted: 12 },
    ]);
  });

  it('returns nothing for no fuel loads', () => {
    expect(resolveUsableFuel(twin, [])).toEqual([]);
  });

  it('throws a RangeError for the first problem', () => {
    const fuelLoads = [
      usable('left', 420),
      usable('tip', 50),
      total('right', 0),
    ];
    expect(() => resolveUsableFuel(twin, fuelLoads)).toThrow(RangeError);
    expect(() => resolveUsableFuel(twin, fuelLoads)).toThrow(
      'Fuel load 1 in tank "tip": unknownTank',
    );
  });
});

describe('findFuelUsedProblems', () => {
  const loading = (
    fuelLoads: FuelLoad[],
    startAndTaxiFuel: number,
    fuelBurned: number,
  ): Loading => ({
    installedEquipmentIds: [],
    loads: [],
    fuelLoads,
    startAndTaxiFuel,
    fuelBurned,
  });
  const both = [usable('left', 420), total('right', 432)];

  it('finds no problem when the fuel used is less than the usable fuel', () => {
    expect(findFuelUsedProblems(twin, loading(both, 24, 600))).toEqual([]);
  });

  it('finds no problem when every bit of usable fuel is used', () => {
    expect(findFuelUsedProblems(twin, loading(both, 40, 800))).toEqual([]);
  });

  it('finds no problem with no fuel and no fuel used', () => {
    expect(findFuelUsedProblems(twin, loading([], 0, 0))).toEqual([]);
  });

  it('reports start and taxi fuel above the usable fuel', () => {
    expect(findFuelUsedProblems(twin, loading(both, 840.5, 0))).toEqual([
      { code: 'startAndTaxiFuelOverUsableFuel' },
    ]);
  });

  it('reports fuel burned above what is left after start and taxi', () => {
    expect(findFuelUsedProblems(twin, loading(both, 40, 800.5))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });

  it('reports any fuel used when no fuel is loaded', () => {
    expect(findFuelUsedProblems(twin, loading([], 0, 1))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });

  it('counts only the fuel loads with no problem', () => {
    const fuelLoads = [
      usable('left', 420),
      usable('left', 100),
      usable('tip', 100),
      total('right', 700),
    ];
    expect(findFuelUsedProblems(twin, loading(fuelLoads, 0, 420))).toEqual([]);
    expect(findFuelUsedProblems(twin, loading(fuelLoads, 0, 421))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });
});
