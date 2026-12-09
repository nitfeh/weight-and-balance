import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  findBasicOperatingWeight,
  findEmptyWeight,
  resolveWeightLimits,
} from '../weight-and-balance.js';

// The envelopes in this file are ours: a single limit point on each line
// only fills the profile. Nothing here checks a CG.
const c172s: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1663,
  basicEmptyArm: 39.67,
  maxRampWeight: 2558,
  maxTakeoffWeight: 2550,
  maxLandingWeight: 2550,
  stations: [],
  fuelTanks: [],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 2550, arm: 35 }],
      aftLimits: [{ weight: 2550, arm: 47.3 }],
    },
  ],
};

describe('resolveWeightLimits', () => {
  it('passes ramp, takeoff and landing limits through', () => {
    const limits = resolveWeightLimits(c172s);
    expect(limits.maxRampWeight).toBe(2558);
    expect(limits.maxTakeoffWeight).toBe(2550);
    expect(limits.maxLandingWeight).toBe(2550);
  });

  it('uses maximum takeoff weight when there is no zero-fuel limit', () => {
    expect(resolveWeightLimits(c172s).maxZeroFuelWeight).toBe(2550);
  });

  it('keeps a given zero-fuel limit', () => {
    const limits = resolveWeightLimits({ ...c172s, maxZeroFuelWeight: 2400 });
    expect(limits.maxZeroFuelWeight).toBe(2400);
  });

  it('works in the profile’s own units without converting', () => {
    const metric: AircraftProfile = {
      weightUnit: 'kg',
      lengthUnit: 'mm',
      basicEmptyWeight: 400,
      basicEmptyArm: -150,
      maxRampWeight: 652,
      maxTakeoffWeight: 650,
      maxLandingWeight: 620,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 650, arm: -400 }],
          aftLimits: [{ weight: 650, arm: 200 }],
        },
      ],
    };
    expect(resolveWeightLimits(metric)).toEqual({
      maxRampWeight: 652,
      maxTakeoffWeight: 650,
      maxLandingWeight: 620,
      maxZeroFuelWeight: 650,
    });
  });
});

// FAA-H-8083-1B, Fig. 7-4 (p. 7-5): an alteration removes three items and
// installs three others.
const c182: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1876,
  basicEmptyArm: 36.1,
  maxRampWeight: 2960,
  maxTakeoffWeight: 2950,
  maxLandingWeight: 2950,
  stations: [],
  fuelTanks: [],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 2950, arm: 33 }],
      aftLimits: [{ weight: 2950, arm: 46 }],
    },
  ],
  optionalEquipment: [
    { id: 'old-radio', weight: 12.2, arm: 15.8, inBasicEmptyWeight: true },
    { id: 'power-supply', weight: 9.2, arm: 95, inBasicEmptyWeight: true },
    { id: 'old-elt', weight: 3.2, arm: 135, inBasicEmptyWeight: true },
    { id: 'new-radio', weight: 8.4, arm: 14.6, inBasicEmptyWeight: false },
    { id: 'new-elt', weight: 1.7, arm: 135, inBasicEmptyWeight: false },
    { id: 'seat', weight: 21, arm: 97, inBasicEmptyWeight: false },
  ],
};

describe('findEmptyWeight', () => {
  it('removes and installs items as in FAA Fig. 7-4', () => {
    const empty = findEmptyWeight(c182, ['new-radio', 'new-elt', 'seat']);
    expect(empty.weight).toBeCloseTo(1882.5, 10);
    // The figure prints 68,613.9 after rounding the radio's -192.76 to -192.8.
    expect(empty.moment).toBeCloseTo(68613.98, 10);
    expect(empty.arm).toBe(empty.moment / empty.weight);
    expect(empty.arm.toFixed(1)).toBe('36.4');
  });

  it('leaves basic empty weight unchanged when every item is as weighed', () => {
    const empty = findEmptyWeight(c182, [
      'old-radio',
      'power-supply',
      'old-elt',
    ]);
    expect(empty.weight).toBe(1876);
    expect(empty.moment).toBe(1876 * 36.1);
    expect(empty.arm).toBeCloseTo(36.1, 10);
  });

  it('removes an item that basic empty weight includes', () => {
    const empty = findEmptyWeight(c182, ['old-radio', 'power-supply']);
    expect(empty.weight).toBeCloseTo(1876 - 3.2, 10);
    expect(empty.moment).toBeCloseTo(1876 * 36.1 - 3.2 * 135, 10);
  });

  it('ignores an installed id given twice', () => {
    const once = findEmptyWeight(c182, [
      'old-radio',
      'power-supply',
      'old-elt',
      'seat',
    ]);
    const twice = findEmptyWeight(c182, [
      'old-radio',
      'power-supply',
      'old-elt',
      'seat',
      'seat',
    ]);
    expect(twice).toEqual(once);
  });

  it('returns basic empty weight when there is no optional equipment', () => {
    expect(findEmptyWeight(c172s, [])).toEqual({
      weight: 1663,
      moment: 1663 * 39.67,
      arm: (1663 * 39.67) / 1663,
    });
  });

  it('throws for an id that names no item', () => {
    expect(() => findEmptyWeight(c182, ['autopilot'])).toThrow(RangeError);
    expect(() => findEmptyWeight(c172s, ['seat'])).toThrow(/"seat"/);
  });

  it('works in the profile’s own units without converting', () => {
    const metric: AircraftProfile = {
      weightUnit: 'kg',
      lengthUnit: 'mm',
      basicEmptyWeight: 400,
      basicEmptyArm: -150,
      maxRampWeight: 652,
      maxTakeoffWeight: 650,
      maxLandingWeight: 620,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 650, arm: -400 }],
          aftLimits: [{ weight: 650, arm: 200 }],
        },
      ],
      optionalEquipment: [
        { id: 'pedals', weight: 2, arm: -900, inBasicEmptyWeight: true },
        { id: 'pod', weight: 10, arm: 1200, inBasicEmptyWeight: false },
      ],
    };
    expect(findEmptyWeight(metric, ['pod'])).toEqual({
      weight: 408,
      moment: -60000 + 1800 + 12000,
      arm: (-60000 + 1800 + 12000) / 408,
    });
  });
});

describe('findBasicOperatingWeight', () => {
  const withFixedWeights: AircraftProfile = {
    ...c182,
    stations: [
      { type: 'seat', id: 'pilot', arm: 37, fixedWeight: 170 },
      { type: 'seat', id: 'copilot', arm: 37 },
      { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
      {
        type: 'cargo',
        id: 'baggage',
        arm: 97,
        maxWeight: 120,
        fixedWeight: 20,
      },
      { type: 'aircraftItem', id: 'oil', arm: -14, fixedWeight: 15 },
    ],
  };

  it('adds every fixed weight and its moment to the empty weight', () => {
    const installed = ['new-radio', 'new-elt', 'seat'];
    const empty = findEmptyWeight(withFixedWeights, installed);
    const bow = findBasicOperatingWeight(withFixedWeights, installed);
    expect(bow.weight).toBeCloseTo(empty.weight + 170 + 20 + 15, 10);
    expect(bow.moment).toBeCloseTo(
      empty.moment + 170 * 37 + 20 * 97 + 15 * -14,
      10,
    );
    expect(bow.arm).toBe(bow.moment / bow.weight);
  });

  it('equals the empty weight when no station has a fixed weight', () => {
    const installed = ['old-radio', 'seat'];
    expect(findBasicOperatingWeight(c182, installed)).toEqual(
      findEmptyWeight(c182, installed),
    );
  });

  it('throws for an id that names no item', () => {
    expect(() => findBasicOperatingWeight(withFixedWeights, ['pod'])).toThrow(
      RangeError,
    );
  });
});
