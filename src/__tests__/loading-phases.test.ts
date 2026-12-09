import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
  findLoadingPhases,
} from '../weight-and-balance.js';

// FAA-H-8083-1B, Fig. 6-6 (p. 6-4). Arms come from the index tables: front
// seats +105 and row 2 +142 (Fig. 6-7), baggage +167 (Fig. 6-8), usable fuel
// +117 (Fig. 6-9). The figure gives basic empty weight only as 2,625 lb at a
// moment index of 2,864, so the arm is 286,400 / 2,625. Maximum weights are
// from Fig. 6-6 and Fig. 6-10. The ramp limit and the tank's capacity (the
// top row of Fig. 6-9, 600 lb) are ours. So is the envelope: Fig. 6-10 is a
// moment chart with no limits in the text.
const twin: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 2625,
  basicEmptyArm: 286400 / 2625,
  maxRampWeight: 3900,
  maxTakeoffWeight: 3900,
  maxLandingWeight: 3900,
  maxZeroFuelWeight: 3500,
  stations: [
    { type: 'seatRow', id: 'front', arm: 105, seats: 2 },
    { type: 'seatRow', id: 'row2', arm: 142, seats: 2 },
    { type: 'cargo', id: 'baggage', arm: 167, maxWeight: 200 },
  ],
  fuelTanks: [{ id: 'main', arm: 117, capacity: 600, unusableFuel: 0 }],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 3900, arm: 100 }],
      aftLimits: [{ weight: 3900, arm: 120 }],
    },
  ],
};

// 80 gal of usable fuel at 6 lb/gal; 24 lb for start, taxi and takeoff; 35 gal
// to the destination.
const fig66: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'front', kind: 'person', weight: 320 },
    { stationId: 'row2', kind: 'person', weight: 290 },
    { stationId: 'baggage', kind: 'object', weight: 90 },
  ],
  fuelLoads: [{ tankId: 'main', weight: 480, basis: 'usable' }],
  startAndTaxiFuel: 24,
  fuelBurned: 210,
};

describe('findLoadingPhases', () => {
  describe('FAA Fig. 6-6', () => {
    const phases = findLoadingPhases(twin, fig66);

    it('finds the weight in every phase', () => {
      expect(phases.zeroFuel.weight).toBe(3325);
      expect(phases.ramp.weight).toBe(3805);
      expect(phases.takeoff.weight).toBe(3781);
      expect(phases.landing.weight).toBe(3571);
    });

    // The figure prints moment indexes from tables: 3,762, 4,324, 4,296 and
    // 4,050. The raw moments round to them.
    it('finds the moment in every phase', () => {
      expect(phases.zeroFuel.moment).toBeCloseTo(376210, 8);
      expect(phases.ramp.moment).toBeCloseTo(432370, 8);
      expect(phases.takeoff.moment).toBeCloseTo(429562, 8);
      expect(phases.landing.moment).toBeCloseTo(404992, 8);
      expect(Math.round(phases.zeroFuel.moment / 100)).toBe(3762);
      expect(Math.round(phases.ramp.moment / 100)).toBe(4324);
      expect(Math.round(phases.takeoff.moment / 100)).toBe(4296);
      expect(Math.round(phases.landing.moment / 100)).toBe(4050);
    });

    // The text gives the takeoff CG as 113.6 (p. 6-4).
    it('finds the CG arm in every phase', () => {
      const { zeroFuel, ramp, takeoff, landing } = phases;
      for (const phase of [zeroFuel, ramp, takeoff, landing]) {
        expect(phase.arm).toBe(phase.moment / phase.weight);
      }
      expect(phases.takeoff.arm.toFixed(1)).toBe('113.6');
    });
  });

  // Hand-worked: 1,500 lb at +40, a 200 lb pilot at +37, 120 lb of usable fuel
  // at +48 and 60 lb at +60. The fuel's arm is 9,360 / 180 = +52.
  const twoTanks: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1500,
    basicEmptyArm: 40,
    maxRampWeight: 2000,
    maxTakeoffWeight: 2000,
    maxLandingWeight: 2000,
    stations: [{ type: 'seat', id: 'pilot', arm: 37 }],
    fuelTanks: [
      { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
      { id: 'aux', arm: 60, capacity: 60, unusableFuel: 0 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 2000, arm: 35 }],
        aftLimits: [{ weight: 2000, arm: 50 }],
      },
    ],
  };
  const twoTankLoading: Loading = {
    installedEquipmentIds: [],
    loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
    fuelLoads: [
      { tankId: 'main', weight: 130, basis: 'total' },
      { tankId: 'aux', weight: 60, basis: 'usable' },
    ],
    startAndTaxiFuel: 6,
    fuelBurned: 90,
  };

  it('takes fuel used from every tank at the loaded fuel’s arm', () => {
    const phases = findLoadingPhases(twoTanks, twoTankLoading);
    expect(phases.zeroFuel).toEqual({
      weight: 1700,
      moment: 67400,
      arm: 67400 / 1700,
    });
    expect(phases.ramp).toEqual({
      weight: 1880,
      moment: 76760,
      arm: 76760 / 1880,
    });
    expect(phases.takeoff).toEqual({
      weight: 1874,
      moment: 76760 - 6 * 52,
      arm: (76760 - 6 * 52) / 1874,
    });
    expect(phases.landing).toEqual({
      weight: 1784,
      moment: 76760 - 96 * 52,
      arm: (76760 - 96 * 52) / 1784,
    });
  });

  it('gives a ramp CG of its own when start and taxi fuel is used', () => {
    const phases = findLoadingPhases(twoTanks, twoTankLoading);
    expect(phases.ramp.arm).not.toBe(phases.takeoff.arm);
  });

  it('keeps every phase at zero fuel when there is no fuel', () => {
    const phases = findLoadingPhases(twoTanks, {
      ...twoTankLoading,
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });
    expect(phases.ramp).toEqual(phases.zeroFuel);
    expect(phases.takeoff).toEqual(phases.zeroFuel);
    expect(phases.landing).toEqual(phases.zeroFuel);
  });

  it('includes fixed weights and installed equipment in every phase', () => {
    const equipped: AircraftProfile = {
      ...twoTanks,
      stations: [
        ...twoTanks.stations,
        { type: 'aircraftItem', id: 'oil', arm: -14, fixedWeight: 15 },
      ],
      optionalEquipment: [
        { id: 'pod', weight: 10, arm: 80, inBasicEmptyWeight: false },
      ],
    };
    const plain = findLoadingPhases(twoTanks, twoTankLoading);
    const phases = findLoadingPhases(equipped, {
      ...twoTankLoading,
      installedEquipmentIds: ['pod'],
    });
    for (const name of ['zeroFuel', 'ramp', 'takeoff', 'landing'] as const) {
      expect(phases[name].weight).toBe(plain[name].weight + 25);
      expect(phases[name].moment).toBeCloseTo(
        plain[name].moment - 15 * 14 + 10 * 80,
        10,
      );
    }
  });

  it('keeps a load of zero weight', () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      stations: [
        ...twoTanks.stations,
        { type: 'seat', id: 'passenger', arm: 37 },
      ],
    };
    const phases = findLoadingPhases(profile, {
      ...twoTankLoading,
      loads: [
        ...twoTankLoading.loads,
        { stationId: 'passenger', kind: 'person', weight: 0 },
      ],
    });
    expect(phases).toEqual(findLoadingPhases(twoTanks, twoTankLoading));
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
      stations: [{ type: 'seat', id: 'pilot', arm: 300 }],
      fuelTanks: [{ id: 'main', arm: 500, capacity: 60, unusableFuel: 2 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 650, arm: -400 }],
          aftLimits: [{ weight: 650, arm: 200 }],
        },
      ],
    };
    const phases = findLoadingPhases(metric, {
      installedEquipmentIds: [],
      loads: [{ stationId: 'pilot', kind: 'person', weight: 80 }],
      fuelLoads: [{ tankId: 'main', weight: 42, basis: 'total' }],
      startAndTaxiFuel: 2,
      fuelBurned: 20,
    });
    expect(phases.zeroFuel).toEqual({
      weight: 480,
      moment: -60000 + 24000,
      arm: -36000 / 480,
    });
    expect(phases.landing).toEqual({
      weight: 498,
      moment: -36000 + 18 * 500,
      arm: (-36000 + 18 * 500) / 498,
    });
  });

  it.each([
    [
      'a load problem',
      {
        ...twoTankLoading,
        loads: [{ stationId: 'cargo', kind: 'object' as const, weight: 10 }],
      },
      'Load 0 at station "cargo": unknownStation',
    ],
    [
      'a fuel load problem',
      {
        ...twoTankLoading,
        fuelLoads: [{ tankId: 'aux', weight: 61, basis: 'usable' as const }],
      },
      'Fuel load 0 in tank "aux": overCapacity',
    ],
    [
      'an unknown equipment id',
      { ...twoTankLoading, installedEquipmentIds: ['pod'] },
      '"pod"',
    ],
    [
      'start and taxi fuel above the usable fuel',
      { ...twoTankLoading, startAndTaxiFuel: 181 },
      'Fuel used: startAndTaxiFuelOverUsableFuel',
    ],
    [
      'fuel burned above what is left',
      { ...twoTankLoading, fuelBurned: 175 },
      'Fuel used: fuelBurnedOverRemainingFuel',
    ],
  ])('throws a RangeError for %s', (_, loading, message) => {
    expect(() => findLoadingPhases(twoTanks, loading)).toThrow(RangeError);
    expect(() => findLoadingPhases(twoTanks, loading)).toThrow(message);
  });
});
