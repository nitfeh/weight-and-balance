import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  findBasicOperatingWeight,
  findEmptyWeight,
  findMaxLandingWeightOnLine,
  findPartsMissingLateralArm,
  hasLateralData,
  isCgRangeOptional,
  resolveWeightLimits,
} from '@/weight-and-balance.js';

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

// FAA-H-8083-1B, Fig. 8-1 (p. 8-2): 1,545 lb at +101.4, 0.2 in right of
// butt line zero. The equipment item is ours: 10 lb at +64, 10 in left.
const helicopter: AircraftProfile = {
  ...c172s,
  basicEmptyWeight: 1545,
  basicEmptyArm: 101.4,
  basicEmptyLateralArm: 0.2,
  stations: [
    { type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 },
    { type: 'cargo', id: 'baggage', arm: 105, lateralArm: 0 },
  ],
  fuelTanks: [
    { id: 'main', arm: 96, lateralArm: -8.4, capacity: 300, unusableFuel: 12 },
  ],
  optionalEquipment: [
    {
      id: 'dualControls',
      weight: 10,
      arm: 64,
      lateralArm: -10,
      inBasicEmptyWeight: false,
    },
  ],
};

describe('hasLateralData', () => {
  it('is true with a basic empty lateral arm', () => {
    expect(hasLateralData(helicopter)).toBe(true);
  });

  it('is false without one', () => {
    expect(hasLateralData(c172s)).toBe(false);
  });
});

describe('findPartsMissingLateralArm', () => {
  it('finds none when every part has a lateral arm', () => {
    expect(findPartsMissingLateralArm(helicopter)).toEqual([]);
  });

  it('lists stations, then tanks, then equipment, each in profile order', () => {
    const profile: AircraftProfile = {
      ...c172s,
      stations: [
        { type: 'seat', id: 'pilot', arm: 64 },
        { type: 'cargo', id: 'baggage', arm: 105, lateralArm: 0 },
        { type: 'seatRow', id: 'rear', arm: 80, seats: 2 },
      ],
      fuelTanks: [{ id: 'main', arm: 96, capacity: 300, unusableFuel: 12 }],
      optionalEquipment: [
        { id: 'hoist', weight: 50, arm: 90, inBasicEmptyWeight: true },
      ],
    };
    expect(findPartsMissingLateralArm(profile)).toEqual([
      { list: 'stations', id: 'pilot' },
      { list: 'stations', id: 'rear' },
      { list: 'fuelTanks', id: 'main' },
      { list: 'optionalEquipment', id: 'hoist' },
    ]);
  });
});

describe('findEmptyWeight with lateral data', () => {
  it('gives the FAA Fig. 8-1 lateral moment, 309 lb-in', () => {
    const empty = findEmptyWeight(helicopter, []);
    expect(empty.lateralMoment).toBeCloseTo(309, 10);
    expect(empty.lateralArm).toBeCloseTo(0.2, 10);
  });

  it("adds an installed item's lateral moment", () => {
    const empty = findEmptyWeight(helicopter, ['dualControls']);
    expect(empty.weight).toBe(1555);
    expect(empty.lateralMoment).toBeCloseTo(209, 10);
    expect(empty.lateralArm).toBeCloseTo(209 / 1555, 10);
  });

  it("takes away a removed item's lateral moment", () => {
    const profile: AircraftProfile = {
      ...helicopter,
      optionalEquipment: [
        {
          id: 'dualControls',
          weight: 10,
          arm: 64,
          lateralArm: -10,
          inBasicEmptyWeight: true,
        },
      ],
    };
    const empty = findEmptyWeight(profile, []);
    expect(empty.weight).toBe(1535);
    expect(empty.lateralMoment).toBeCloseTo(409, 10);
  });

  it('gives no lateral fields without lateral data', () => {
    const empty = findEmptyWeight(c172s, []);
    expect(empty).not.toHaveProperty('lateralMoment');
    expect(empty).not.toHaveProperty('lateralArm');
  });

  it('throws for a part with no lateral arm', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      fuelTanks: [{ id: 'main', arm: 96, capacity: 300, unusableFuel: 12 }],
    };
    expect(() => findEmptyWeight(profile, [])).toThrow(
      'The profile has lateral data, but "main" in fuelTanks has no lateral arm',
    );
  });
});

describe('findBasicOperatingWeight with lateral data', () => {
  it('adds a fixed weight at its lateral arm', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      stations: [
        {
          type: 'cargo',
          id: 'survivalKit',
          arm: 105,
          lateralArm: 12,
          fixedWeight: 20,
        },
      ],
    };
    const basic = findBasicOperatingWeight(profile, []);
    expect(basic.weight).toBe(1565);
    expect(basic.lateralMoment).toBeCloseTo(549, 10);
    expect(basic.lateralArm).toBeCloseTo(549 / 1565, 10);
  });
});

describe('findMaxLandingWeightOnLine', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10), for some SR22s: a maximum landing weight "along the line
  // between 141.4 inches at 3210 lbs and 142.7 inches at 3400 lbs".
  const line = [
    { arm: 141.4, weight: 3210 },
    { arm: 142.7, weight: 3400 },
  ];

  it('gives each point its weight', () => {
    expect(findMaxLandingWeightOnLine(line, 141.4)).toBe(3210);
    expect(findMaxLandingWeightOnLine(line, 142.7)).toBe(3400);
  });

  it('runs straight between the points', () => {
    // Halfway, 142.05 in, is 95 lb up the 190 lb rise.
    expect(findMaxLandingWeightOnLine(line, 142.05)).toBeCloseTo(3305, 9);
    expect(findMaxLandingWeightOnLine(line, 142)).toBeCloseTo(
      3210 + (190 * 0.6) / 1.3,
      9,
    );
  });

  it('holds the end weights forward and aft of the line', () => {
    expect(findMaxLandingWeightOnLine(line, 140)).toBe(3210);
    expect(findMaxLandingWeightOnLine(line, 150)).toBe(3400);
  });

  it('reads the points in any order', () => {
    expect(findMaxLandingWeightOnLine([...line].reverse(), 142)).toBe(
      findMaxLandingWeightOnLine(line, 142),
    );
  });
});

describe('isCgRangeOptional', () => {
  // FAA-H-8083-1B p. 1-6: no CG range on a weight-shift-control aircraft, a
  // powered parachute or a balloon; 14 CFR 61.5(b)(4): a balloon is a
  // lighter-than-air class.
  it.each([
    [{ aircraftCategory: 'weightShiftControl' }, true],
    [{ aircraftCategory: 'poweredParachute' }, true],
    [
      { aircraftCategory: 'lighterThanAir', lighterThanAirClass: 'balloon' },
      true,
    ],
    [
      { aircraftCategory: 'lighterThanAir', lighterThanAirClass: 'airship' },
      false,
    ],
    [{ aircraftCategory: 'lighterThanAir' }, false],
    [{ aircraftCategory: 'airplane' }, false],
    [{ aircraftCategory: 'rotorcraft' }, false],
    [{ aircraftCategory: 'glider' }, false],
    [{ aircraftCategory: 'poweredLift' }, false],
    [{ aircraftCategory: 'airplane', lighterThanAirClass: 'balloon' }, false],
    [{}, false],
  ] as const)('is %o: %s', (aircraft, expected) => {
    expect(isCgRangeOptional(aircraft)).toBe(expected);
  });
});
