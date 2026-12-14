import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Station,
  aircraftProfileSchema,
} from '@/weight-and-balance.js';

// The envelope is ours: one limit point on each line only fills the profile.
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

const seat: Station = { type: 'seat', id: 'pilot', arm: 37, maxWeight: 300 };
const cargo: Station = { type: 'cargo', id: 'baggage', arm: 95 };

describe('aircraftProfileSchema', () => {
  it('accepts a complete profile', () => {
    expect(aircraftProfileSchema.parse(c172s)).toEqual(c172s);
  });

  it('accepts a profile with an empty-weight CG range', () => {
    // TCDS A-675, Rev. 7, p. 1: Model 50-C with standard fuel tank only.
    const profile: AircraftProfile = {
      ...c172s,
      emptyWeightCgRange: { forwardArm: 14.3, aftArm: 20.5 },
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('rejects an empty-weight CG range with its arms reversed', () => {
    const profile = {
      ...c172s,
      emptyWeightCgRange: { forwardArm: 20.5, aftArm: 14.3 },
    };
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('accepts a profile with stations', () => {
    const profile = { ...c172s, stations: [seat, cargo] };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts an area unit and a cargo area with a floor limit', () => {
    const profile: AircraftProfile = {
      ...c172s,
      areaUnit: 'ft2',
      stations: [{ ...cargo, maxFloorLoad: 100, floorArea: 6 }],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a floor limit with no area unit, which is a profile problem', () => {
    const profile: AircraftProfile = {
      ...c172s,
      stations: [{ ...cargo, maxFloorLoad: 100 }],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('rejects an unknown area unit', () => {
    const profile = { ...c172s, areaUnit: 'sqft' };
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('accepts a profile with a combined limit', () => {
    // FAA-H-8083-1B, Fig. 5-1: areas A and B share a 160 lb maximum.
    const profile: AircraftProfile = {
      ...c172s,
      stations: [
        { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
        { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
      ],
      combinedLimits: [
        {
          id: 'baggage',
          stationIds: ['baggage-a', 'baggage-b'],
          maxWeight: 160,
        },
      ],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a profile with a fixed weight on a station', () => {
    const profile: AircraftProfile = {
      ...c172s,
      stations: [seat, { ...cargo, fixedWeight: 25 }],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a profile with optional equipment', () => {
    const profile: AircraftProfile = {
      ...c172s,
      optionalEquipment: [
        { id: 'elt', weight: 3.2, arm: 135, inBasicEmptyWeight: true },
      ],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a profile with fuel tanks', () => {
    // FAA-H-8083-1B, Fig. 6-1 (p. 6-2): two wing tanks at +61.0.
    const profile: AircraftProfile = {
      ...c172s,
      fuelTanks: [
        { id: 'left', arm: 61, capacity: 630, unusableFuel: 12 },
        { id: 'right', arm: 61, capacity: 630, unusableFuel: 12 },
      ],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a profile with an envelope for each category', () => {
    const profile: AircraftProfile = {
      ...c172s,
      cgEnvelopes: [
        ...c172s.cgEnvelopes,
        {
          category: 'utility',
          forwardLimits: [{ weight: 2200, arm: 35 }],
          aftLimits: [{ weight: 2200, arm: 40.5 }],
        },
      ],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it.each([['full'], ['undrainable']])(
    'accepts %s oil in empty weight',
    (oilInEmptyWeight) => {
      const profile = { ...c172s, oilInEmptyWeight };
      expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
    },
  );

  it('accepts a profile with a mean aerodynamic chord', () => {
    // FAA-H-8083-1B, Fig. 7-6 (p. 7-6): datum to LEMAC 25.98, MAC 58.00.
    const profile: AircraftProfile = {
      ...c172s,
      meanAerodynamicChord: { leadingEdgeArm: 25.98, length: 58 },
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it.each([
    // Cessna R182 POH (1978), p. 2-7: +3052 lb-in.
    ['a positive', 3052],
    ['a negative', -3052],
    ['a zero', 0],
  ])('accepts %s gear retraction moment change', (_, change) => {
    const profile: AircraftProfile = {
      ...c172s,
      gearRetractionMomentChange: change,
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it.each([
    ['a string', '3052'],
    ['NaN', Number.NaN],
    ['an infinite', Number.POSITIVE_INFINITY],
  ])('rejects %s gear retraction moment change', (_, change) => {
    const profile = { ...c172s, gearRetractionMomentChange: change };
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('accepts a profile with an aircraft category', () => {
    const profile: AircraftProfile = { ...c172s, aircraftCategory: 'airplane' };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  // FAA-H-8083-1B p. 1-6: a weight-shift-control aircraft has no CG range.
  it('accepts no envelope, which is a profile problem on most aircraft', () => {
    const profile: AircraftProfile = {
      ...c172s,
      aircraftCategory: 'weightShiftControl',
      cgEnvelopes: [],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  // 14 CFR 61.5(b)(4): the lighter-than-air classes.
  it.each(['airship', 'balloon'] as const)(
    'accepts the lighter-than-air class %s',
    (lighterThanAirClass) => {
      const profile: AircraftProfile = {
        ...c172s,
        aircraftCategory: 'lighterThanAir',
        lighterThanAirClass,
      };
      expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
    },
  );

  it('accepts repeated ids and empty lists, which are profile problems', () => {
    const profile = { ...c172s, stations: [seat, { ...seat, arm: 73 }] };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a profile with no combined limits', () => {
    expect(aircraftProfileSchema.safeParse(c172s).success).toBe(true);
  });

  it('accepts a negative arm', () => {
    const profile = { ...c172s, basicEmptyArm: -14 };
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(true);
  });

  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2): +0.2 lateral offset.
  it.each([
    ['right', 0.2],
    ['left', -0.2],
  ])('accepts a basic empty lateral arm to the %s', (_, lateralArm) => {
    const profile = { ...c172s, basicEmptyLateralArm: lateralArm };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  // MD 500 RFM, CSP-HE/HS-1, p. 9-6: 3,000 lb rotorcraft-load combination.
  it('accepts a maximum external-load gross weight', () => {
    const profile = { ...c172s, maxExternalLoadGrossWeight: 3000 };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  // Robinson R22 POH p. 2-3: "Minimum gross weight 920 lb (417 kg)".
  it('accepts a minimum weight', () => {
    const profile = { ...c172s, minWeight: 920 };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it.each([
    ['a zero weight', { basicEmptyWeight: 0 }],
    ['a zero minimum weight', { minWeight: 0 }],
    ['a zero external-load gross weight', { maxExternalLoadGrossWeight: 0 }],
    [
      'an external-load gross weight of NaN',
      { maxExternalLoadGrossWeight: Number.NaN },
    ],
    ['a negative weight', { maxTakeoffWeight: -2550 }],
    ['a zero-fuel limit of NaN', { maxZeroFuelWeight: Number.NaN }],
    ['an infinite arm', { basicEmptyArm: Number.POSITIVE_INFINITY }],
    ['a lateral arm of NaN', { basicEmptyLateralArm: Number.NaN }],
    ['an unknown unit', { weightUnit: 'stone' }],
    ['unknown oil in empty weight', { oilInEmptyWeight: 'drained' }],
    ['an unknown aircraft category', { aircraftCategory: 'normal' }],
    ['a misspelled key', { maxZeroFuelWieght: 2400 }],
    ['an invalid station', { stations: [{ ...seat, arm: Number.NaN }] }],
    [
      'an invalid combined limit',
      { combinedLimits: [{ id: 'baggage', stationIds: [], maxWeight: 160 }] },
    ],
    [
      'invalid optional equipment',
      { optionalEquipment: [{ id: 'elt', weight: 0, arm: 135 }] },
    ],
    [
      'an invalid fuel tank',
      { fuelTanks: [{ id: 'left', arm: 61, capacity: 12, unusableFuel: 12 }] },
    ],
    ['an unknown lighter-than-air class', { lighterThanAirClass: 'blimp' }],
    [
      'an invalid envelope',
      {
        cgEnvelopes: [{ category: 'normal', forwardLimits: [], aftLimits: [] }],
      },
    ],
  ])('rejects %s', (_, change) => {
    const profile = { ...c172s, ...change };
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('accepts a maximum landing weight line', () => {
    // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
    // (p. 2-10).
    const profile: AircraftProfile = {
      ...c172s,
      maxLandingWeightLine: [
        { arm: 141.4, weight: 3210 },
        { arm: 142.7, weight: 3400 },
      ],
    };
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('rejects a maximum landing weight line of one point', () => {
    const profile = {
      ...c172s,
      maxLandingWeightLine: [{ arm: 141.4, weight: 3210 }],
    };
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('rejects a profile missing a required limit', () => {
    const profile: Partial<AircraftProfile> = { ...c172s };
    delete profile.maxLandingWeight;
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('rejects a profile missing its stations', () => {
    const profile: Partial<AircraftProfile> = { ...c172s };
    delete profile.stations;
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('rejects a profile missing its fuel tanks', () => {
    const profile: Partial<AircraftProfile> = { ...c172s };
    delete profile.fuelTanks;
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });

  it('rejects a profile missing its envelopes', () => {
    const profile: Partial<AircraftProfile> = { ...c172s };
    delete profile.cgEnvelopes;
    expect(aircraftProfileSchema.safeParse(profile).success).toBe(false);
  });
});
