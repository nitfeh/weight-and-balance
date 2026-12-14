import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Load,
  checkFloorLoads,
  convertArea,
  findFloorLoad,
} from '@/weight-and-balance.js';

// Ours, with FAA-H-8083-1B Fig. 9-51's sections A and B (600 lb at F.S. 225.0
// and 255.0, concentrated cargo loads at most 100 lb per square foot). The
// floor areas and the rest of the profile are ours.
const hold: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  areaUnit: 'ft2',
  basicEmptyWeight: 9005,
  basicEmptyArm: 288,
  maxRampWeight: 16600,
  maxTakeoffWeight: 16600,
  maxLandingWeight: 16000,
  maxZeroFuelWeight: 14000,
  stations: [
    { type: 'seat', id: 'pilot', arm: 130, maxWeight: 300 },
    {
      type: 'cargo',
      id: 'sectionA',
      arm: 225,
      maxWeight: 600,
      maxFloorLoad: 100,
      floorArea: 12,
    },
    {
      type: 'cargo',
      id: 'sectionB',
      arm: 255,
      maxWeight: 600,
      maxFloorLoad: 100,
      floorArea: 12,
    },
    { type: 'cargo', id: 'sectionC', arm: 285, maxFloorLoad: 100 },
    { type: 'cargo', id: 'sectionK', arm: 533, maxWeight: 565 },
  ],
  fuelTanks: [{ id: 'main', arm: 300, capacity: 2312, unusableFuel: 10 }],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 7000, arm: 270 },
        { weight: 16600, arm: 270 },
      ],
      aftLimits: [
        { weight: 7000, arm: 300 },
        { weight: 16600, arm: 300 },
      ],
    },
  ],
};

const loads: Load[] = [
  { stationId: 'sectionA', kind: 'object', weight: 450, contactArea: 4.5 },
  { stationId: 'sectionA', kind: 'object', weight: 100 },
  { stationId: 'sectionB', kind: 'object', weight: 300, contactArea: 2.5 },
];

describe('findFloorLoad', () => {
  it('works the handbook pallet whose floor limit is wanted', () => {
    // FAA-H-8083-1B p. 9-9 and Figs. 9-28 and 9-29: 48.5 by 33.5 in, 44 lb
    // pallet, 27 lb tiedown devices, 786.5 lb cargo; 857.5 lb on 11.28 square
    // feet is 76.0 lb per square foot. The figure divides by the rounded area.
    const area = convertArea(48.5 * 33.5, 'in2', 'ft2');
    expect(area).toBeCloseTo(11.28, 2);

    const floorLoad = findFloorLoad(44 + 27 + 786.5, area);
    expect(floorLoad).toBe(75.9993845206955);
    expect(floorLoad).toBeCloseTo(76.0, 1);
    expect(floorLoad <= 76).toBe(true);
    expect(findFloorLoad(857.5, 11.28)).toBeCloseTo(76.0195, 4);
  });

  it('works the handbook pallet with the most weight a floor allows', () => {
    // FAA-H-8083-1B p. 9-9: a 36 by 48 in pallet is 12 square feet, and at
    // 169 lb per square foot carries 169 × 12 = 2,028 lb, of which 2,028 − (47 + 33)
    // = 1,948 lb is load.
    const area = convertArea(36 * 48, 'in2', 'ft2');
    expect(area).toBe(12);
    expect(findFloorLoad(2028, area)).toBe(169);
    expect(2028 - (47 + 33)).toBe(1948);
  });

  it('is zero for no weight', () => {
    expect(findFloorLoad(0, 3)).toBe(0);
  });

  it.each([
    ['a negative weight', -1, 1],
    ['an infinite weight', Number.POSITIVE_INFINITY, 1],
    ['a weight of NaN', Number.NaN, 1],
    ['a zero area', 10, 0],
    ['a negative area', 10, -2],
    ['an infinite area', 10, Number.POSITIVE_INFINITY],
    ['an area of NaN', 10, Number.NaN],
  ])('throws for %s', (_, weight, area) => {
    expect(() => findFloorLoad(weight, area)).toThrow(RangeError);
  });
});

describe('checkFloorLoads', () => {
  it('checks each floor-limited station and each load with a contact area', () => {
    expect(checkFloorLoads(hold, loads)).toEqual({
      stations: [
        {
          stationId: 'sectionA',
          weight: 550,
          floorArea: 12,
          floorLoad: 550 / 12,
          maxFloorLoad: 100,
          floorLoadMargin: 100 - 550 / 12,
          isWithinMaxFloorLoad: true,
          contactArea: 4.5,
          isContactAreaWithinFloorArea: true,
        },
        {
          stationId: 'sectionB',
          weight: 300,
          floorArea: 12,
          floorLoad: 25,
          maxFloorLoad: 100,
          floorLoadMargin: 75,
          isWithinMaxFloorLoad: true,
          contactArea: 2.5,
          isContactAreaWithinFloorArea: true,
        },
      ],
      loads: [
        {
          loadIndex: 0,
          stationId: 'sectionA',
          weight: 450,
          contactArea: 4.5,
          floorLoad: 100,
          maxFloorLoad: 100,
          floorLoadMargin: 0,
          isWithinMaxFloorLoad: true,
        },
        {
          loadIndex: 2,
          stationId: 'sectionB',
          weight: 300,
          contactArea: 2.5,
          floorLoad: 120,
          maxFloorLoad: 100,
          floorLoadMargin: -20,
          isWithinMaxFloorLoad: false,
        },
      ],
      withoutContactArea: [{ loadIndex: 1, stationId: 'sectionA' }],
    });
  });

  it('checks a station with a maximum floor load and no floor area load by load only', () => {
    const checks = checkFloorLoads(hold, [
      { stationId: 'sectionC', kind: 'object', weight: 200, contactArea: 2 },
      { stationId: 'sectionC', kind: 'object', weight: 30 },
    ]);
    expect(checks.stations.map(({ stationId }) => stationId)).toEqual([
      'sectionA',
      'sectionB',
    ]);
    expect(checks.loads).toEqual([
      {
        loadIndex: 0,
        stationId: 'sectionC',
        weight: 200,
        contactArea: 2,
        floorLoad: 100,
        maxFloorLoad: 100,
        floorLoadMargin: 0,
        isWithinMaxFloorLoad: true,
      },
    ]);
    expect(checks.withoutContactArea).toEqual([
      { loadIndex: 1, stationId: 'sectionC' },
    ]);
  });

  it('leaves out loads at unknown stations, at stations without a floor limit and at seats', () => {
    const checks = checkFloorLoads(hold, [
      { stationId: 'nowhere', kind: 'object', weight: 50, contactArea: 0.1 },
      { stationId: 'sectionK', kind: 'object', weight: 500, contactArea: 0.1 },
      { stationId: 'pilot', kind: 'object', weight: 40, contactArea: 0.1 },
      { stationId: 'pilot', kind: 'person', weight: 180 },
    ]);
    expect(checks.loads).toEqual([]);
    expect(checks.withoutContactArea).toEqual([]);
  });

  it('lists no load of zero weight as unchecked, and checks one with an area', () => {
    const checks = checkFloorLoads(hold, [
      { stationId: 'sectionB', kind: 'object', weight: 0 },
      { stationId: 'sectionB', kind: 'object', weight: 0, contactArea: 1 },
    ]);
    expect(checks.withoutContactArea).toEqual([]);
    expect(checks.loads.map(({ floorLoad }) => floorLoad)).toEqual([0]);
  });

  it('gives a load split across stations the same floor load in each part', () => {
    // A pallet across sections A and B, its weight and contact area divided
    // in proportion.
    const area = convertArea(48.5 * 33.5, 'in2', 'ft2');
    const whole = findFloorLoad(857.5, area);
    const checks = checkFloorLoads(hold, [
      {
        stationId: 'sectionA',
        kind: 'object',
        weight: 857.5 / 2,
        contactArea: area / 2,
      },
      {
        stationId: 'sectionB',
        kind: 'object',
        weight: 857.5 / 2,
        contactArea: area / 2,
      },
    ]);
    expect(checks.loads.map(({ floorLoad }) => floorLoad)).toEqual([
      whole,
      whole,
    ]);
  });

  it('counts a fixed weight in the average floor load', () => {
    const profile: AircraftProfile = {
      ...hold,
      stations: [
        {
          type: 'cargo',
          id: 'kit',
          arm: 300,
          fixedWeight: 90,
          maxFloorLoad: 60,
          floorArea: 1.5,
        },
      ],
    };
    expect(checkFloorLoads(profile, []).stations).toEqual([
      {
        stationId: 'kit',
        weight: 90,
        floorArea: 1.5,
        floorLoad: 60,
        maxFloorLoad: 60,
        floorLoadMargin: 0,
        isWithinMaxFloorLoad: true,
        contactArea: 0,
        isContactAreaWithinFloorArea: true,
      },
    ]);
  });

  it('checks a pod against its load density', () => {
    // MD 500 RFM, CSP-HE/HS-1, sec. 9-12 (p. 9-43): 250 lb in each pod, at
    // most 60 lb per square foot load density. The pod's floor area is ours.
    const profile: AircraftProfile = {
      ...hold,
      stations: [
        {
          type: 'cargo',
          id: 'pod',
          arm: 110,
          maxWeight: 250,
          maxFloorLoad: 60,
          floorArea: 4,
        },
      ],
    };
    const [station] = checkFloorLoads(profile, [
      { stationId: 'pod', kind: 'object', weight: 250 },
    ]).stations;
    expect(station?.floorLoad).toBe(62.5);
    expect(station?.isWithinMaxFloorLoad).toBe(false);
  });

  it('marks contact areas adding up to more than the floor area', () => {
    const [sectionA] = checkFloorLoads(hold, [
      { stationId: 'sectionA', kind: 'object', weight: 200, contactArea: 8 },
      { stationId: 'sectionA', kind: 'object', weight: 200, contactArea: 4.5 },
    ]).stations;
    expect(sectionA?.contactArea).toBe(12.5);
    expect(sectionA?.isContactAreaWithinFloorArea).toBe(false);
  });

  it('takes a floor load equal to its maximum as within', () => {
    const [check] = checkFloorLoads(hold, [
      { stationId: 'sectionA', kind: 'object', weight: 600, contactArea: 6 },
    ]).loads;
    expect(check?.isWithinMaxFloorLoad).toBe(true);
    const [over] = checkFloorLoads(hold, [
      { stationId: 'sectionA', kind: 'object', weight: 600.1, contactArea: 6 },
    ]).loads;
    expect(over?.isWithinMaxFloorLoad).toBe(false);
  });
});
