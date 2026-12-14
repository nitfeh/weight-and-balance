import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
  type LoadingPhaseName,
  findLoadingAtFuelUsed,
  findLoadingPhases,
} from '@/weight-and-balance.js';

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

  describe('with a burn sequence', () => {
    // Hand-worked on twoTanks: zero fuel 1,700 lb and 67,400 lb-in. 6 lb is
    // used by takeoff and 96 lb by landing.
    const auxFirst: AircraftProfile = {
      ...twoTanks,
      burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
    };

    it('burns the aux tank first, then the main tank', () => {
      // Takeoff: main 120 x 48 + aux 54 x 60 = 9,000. Landing: main 84 x 48.
      const phases = findLoadingPhases(auxFirst, twoTankLoading);
      expect(phases.ramp).toEqual(
        findLoadingPhases(twoTanks, twoTankLoading).ramp,
      );
      expect(phases.takeoff).toEqual({
        weight: 1874,
        moment: 76400,
        arm: 76400 / 1874,
      });
      expect(phases.landing).toEqual({
        weight: 1784,
        moment: 71432,
        arm: 71432 / 1784,
      });
      expect(phases.takeoff.arm.toFixed(4)).toBe('40.7684');
      expect(phases.landing.arm.toFixed(4)).toBe('40.0404');
    });

    it('moves the landing CG forward of the proportional burn', () => {
      const proportional = findLoadingPhases(twoTanks, twoTankLoading);
      expect(proportional.landing.moment).toBe(71768);
      expect(proportional.landing.arm.toFixed(4)).toBe('40.2287');
      expect(
        findLoadingPhases(auxFirst, twoTankLoading).landing.arm,
      ).toBeLessThan(proportional.landing.arm);
    });

    it('burns tanks in one step as the proportional burn does', () => {
      const both: AircraftProfile = {
        ...twoTanks,
        burnSequence: [{ tankIds: ['main', 'aux'] }],
      };
      expect(findLoadingPhases(both, twoTankLoading)).toEqual(
        findLoadingPhases(twoTanks, twoTankLoading),
      );
    });

    it('takes the loading’s sequence over the profile’s', () => {
      // Takeoff on the main tank: main 114 x 48 + aux 60 x 60 = 9,072.
      const phases = findLoadingPhases(auxFirst, {
        ...twoTankLoading,
        burnSequence: [
          { tankIds: ['main'], weight: 10 },
          { tankIds: ['aux'] },
          { tankIds: ['main'] },
        ],
      });
      expect(phases.takeoff).toEqual({
        weight: 1874,
        moment: 76472,
        arm: 76472 / 1874,
      });
      expect(phases.takeoff.arm.toFixed(4)).toBe('40.8068');
      expect(phases.landing.moment).toBe(71432);
    });

    it('reads a moment table the sequence burns empty', () => {
      // Ours: aux as a table from 30 lb at +50 to 60 lb at +60. 54 lb reads
      // 1,500 + 24 x 2,100 / 30 = 3,180; empty has no moment.
      const tabled: AircraftProfile = {
        ...auxFirst,
        fuelTanks: [
          { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
          {
            id: 'aux',
            capacity: 60,
            unusableFuel: 0,
            momentTable: [
              { weight: 30, moment: 1500 },
              { weight: 60, moment: 3600 },
            ],
          },
        ],
      };
      const phases = findLoadingPhases(tabled, twoTankLoading);
      expect(phases.ramp.moment).toBe(76760);
      expect(phases.takeoff.moment).toBe(76340);
      expect(phases.takeoff.arm.toFixed(4)).toBe('40.7364');
      expect(phases.landing.moment).toBe(71432);
      expect(() =>
        findLoadingPhases(
          { ...tabled, burnSequence: undefined },
          twoTankLoading,
        ),
      ).toThrow(
        'Fuel used: remainingFuelBelowMomentTable in tank "aux" at landing',
      );
    });

    it.each([
      [
        [{ tankIds: ['aux'], weight: 70 }, { tankIds: ['main'] }],
        'Fuel used: burnStepOverFuel in burn sequence step 0 at landing',
      ],
      [
        [{ tankIds: ['main'], weight: 10 }, { tankIds: ['aux'] }],
        'Fuel used: fuelUsedBeyondBurnSequence at landing',
      ],
      [
        [{ tankIds: ['aux'] }, { tankIds: ['mian'] }],
        'Fuel used: unknownTank "mian" in burn sequence step 1',
      ],
      [[{ tankIds: ['aux'] }], 'Fuel used: tankNotInBurnSequence "main"'],
    ])(
      'throws a RangeError for a sequence that can’t supply the fuel used',
      (burnSequence, message) => {
        const loading: Loading = { ...twoTankLoading, burnSequence };
        expect(() => findLoadingPhases(twoTanks, loading)).toThrow(RangeError);
        expect(() => findLoadingPhases(twoTanks, loading)).toThrow(message);
      },
    );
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

  // Hand-worked: twoTanks with the aux tank on a table from 20 lb (+50) to
  // 60 lb (+60), 65 lb-in per lb between. Fuel used comes out in proportion:
  // 116 and 58 lb left at takeoff, 56 and 28 lb at landing.
  it('reads every tank’s moment at the fuel it has left', () => {
    const tabled: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
        {
          id: 'aux',
          capacity: 60,
          unusableFuel: 0,
          momentTable: [
            { weight: 60, moment: 3600 },
            { weight: 20, moment: 1000 },
          ],
        },
      ],
    };
    const phases = findLoadingPhases(tabled, twoTankLoading);
    expect(phases.ramp.moment).toBe(67400 + 120 * 48 + 3600);
    expect(phases.takeoff.moment).toBe(67400 + 116 * 48 + 1000 + 38 * 65);
    expect(phases.landing.moment).toBe(67400 + 56 * 48 + 1000 + 8 * 65);
    expect(phases.takeoff.moment).not.toBe(
      findLoadingPhases(twoTanks, twoTankLoading).takeoff.moment,
    );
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

describe('findLoadingPhases with a moment table', () => {
  // FAA-H-8083-1B, Fig. 6-9 (p. 6-5) entered as a moment table: usable fuel
  // and its moment, printed divided by 100. FAA p. 6-3 says to interpolate
  // between the weights a table includes. The figure's loading is Fig. 6-6's.
  const fig69: AircraftProfile = {
    ...twin,
    fuelTanks: [
      {
        id: 'main',
        capacity: 600,
        unusableFuel: 0,
        momentTable: [
          { weight: 60, moment: 7000 },
          { weight: 120, moment: 14000 },
          { weight: 180, moment: 21100 },
          { weight: 240, moment: 28100 },
          { weight: 300, moment: 35100 },
          { weight: 360, moment: 42100 },
          { weight: 420, moment: 49100 },
          { weight: 480, moment: 56200 },
          { weight: 540, moment: 63200 },
          { weight: 600, moment: 70200 },
        ],
      },
    ],
  };

  // 456 lb at takeoff reads 49,100 + 36 x 7,100 / 60 = 53,360, and 246 lb at
  // landing 28,100 + 6 x 7,000 / 60 = 28,800. The figure prints the moment
  // indexes 4,324, 4,296 and 4,050.
  it('reproduces FAA Fig. 6-6 from the table', () => {
    const phases = findLoadingPhases(fig69, fig66);
    expect(phases.ramp.weight).toBe(3805);
    expect(phases.takeoff.weight).toBe(3781);
    expect(phases.landing.weight).toBe(3571);
    expect(phases.ramp.moment).toBeCloseTo(376210 + 56200, 8);
    expect(phases.takeoff.moment).toBeCloseTo(376210 + 53360, 8);
    expect(phases.landing.moment).toBeCloseTo(376210 + 28800, 8);
    expect(Math.round(phases.ramp.moment / 100)).toBe(4324);
    expect(Math.round(phases.takeoff.moment / 100)).toBe(4296);
    expect(Math.round(phases.landing.moment / 100)).toBe(4050);
  });

  // FAA-H-8083-1B, Figs. 9-4 and 9-5 (pp. 9-3, 9-4). Basic operating weight
  // is 105,500 lb at an index of 92,837 (p. 9-3 prints 98,837.0; Fig. 9-4's
  // column adds up with 92,837). Passengers are 170 lb each at the compartment
  // centroids, +582 and +1,028; cargo is at +680 and +1,166. Fuel moments are
  // Fig. 9-5's, printed divided by 1,000. The tanks' 26,500 lb row prints
  // 24,244 where 26,500 x 914.1 = 24,224, and is left out. The maximum
  // weights, seat counts, no unusable fuel and the envelope are ours.
  const wingTable = [
    { weight: 8500, moment: 8_433_000 },
    { weight: 9000, moment: 8_937_000 },
    { weight: 9500, moment: 9_442_000 },
    { weight: 10000, moment: 9_947_000 },
    { weight: 10500, moment: 10_451_000 },
    { weight: 11000, moment: 10_957_000 },
    { weight: 11500, moment: 11_463_000 },
    { weight: 12000, moment: 11_970_000 },
  ];
  const fig95: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 105500,
    basicEmptyArm: 92_837_000 / 105500,
    maxRampWeight: 200000,
    maxTakeoffWeight: 200000,
    maxLandingWeight: 200000,
    stations: [
      { type: 'seatRow', id: 'forward', arm: 582, seats: 29 },
      { type: 'seatRow', id: 'aft', arm: 1028, seats: 133 },
      { type: 'cargo', id: 'forwardHold', arm: 680 },
      { type: 'cargo', id: 'aftHold', arm: 1166 },
    ],
    fuelTanks: [
      { id: 'tank1', capacity: 12000, unusableFuel: 0, momentTable: wingTable },
      {
        id: 'tank2',
        capacity: 30000,
        unusableFuel: 0,
        momentTable: [
          { weight: 18500, moment: 16_929_000 },
          { weight: 22000, moment: 20_121_000 },
          { weight: 26000, moment: 23_767_000 },
          { weight: 27000, moment: 24_678_000 },
          { weight: 28000, moment: 25_589_000 },
          { weight: 30000, moment: 27_408_000 },
        ],
      },
      { id: 'tank3', capacity: 12000, unusableFuel: 0, momentTable: wingTable },
    ],
    cgEnvelopes: [
      {
        category: 'transport',
        forwardLimits: [{ weight: 200000, arm: 880 }],
        aftLimits: [{ weight: 200000, arm: 940 }],
      },
    ],
  };
  const passengers = (stationId: string, count: number) =>
    Array.from({ length: count }, () => ({
      stationId,
      kind: 'person' as const,
      weight: 170,
    }));
  const fig94: Loading = {
    installedEquipmentIds: [],
    loads: [
      ...passengers('forward', 18),
      ...passengers('aft', 95),
      { stationId: 'forwardHold', kind: 'object', weight: 1500 },
      { stationId: 'aftHold', kind: 'object', weight: 2500 },
    ],
    fuelLoads: [
      { tankId: 'tank1', weight: 10500, basis: 'usable' },
      { tankId: 'tank3', weight: 10500, basis: 'usable' },
      { tankId: 'tank2', weight: 28000, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };

  it('reproduces FAA Fig. 9-4 with Fig. 9-5’s fuel tables', () => {
    const { ramp } = findLoadingPhases(fig95, fig94);
    expect(ramp.weight).toBe(177710);
    expect(ramp.moment).toBeCloseTo(161_646_120, 5);
    expect(Math.round(ramp.moment / 1000)).toBe(161646);
  });

  it('throws when the fuel left falls below a table', () => {
    expect(() =>
      findLoadingPhases(fig95, {
        ...fig94,
        fuelLoads: [{ tankId: 'tank2', weight: 28000, basis: 'usable' }],
        fuelBurned: 10000,
      }),
    ).toThrow(
      new RangeError(
        'Fuel used: remainingFuelBelowMomentTable in tank "tank2" at landing',
      ),
    );
  });

  it('throws for fuel loaded outside a table', () => {
    expect(() =>
      findLoadingPhases(fig95, {
        ...fig94,
        fuelLoads: [{ tankId: 'tank1', weight: 8000, basis: 'usable' }],
      }),
    ).toThrow(
      new RangeError('Fuel load 0 in tank "tank1": outsideMomentTable'),
    );
  });
});

describe('findLoadingAtFuelUsed', () => {
  const auxFirst: Loading = {
    ...twoTankLoading,
    burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
  };

  it('matches the ramp, takeoff and landing phases exactly', () => {
    // 1,880 − 0.1 − 80.1 and 1,880 − (0.1 + 80.1) differ as floats.
    const loading: Loading = {
      ...twoTankLoading,
      startAndTaxiFuel: 0.1,
      fuelBurned: 80.1,
    };
    const phases = findLoadingPhases(twoTanks, loading);
    expect(findLoadingAtFuelUsed(twoTanks, loading, 0)).toEqual(phases.ramp);
    expect(findLoadingAtFuelUsed(twoTanks, loading, 0.1)).toEqual(
      phases.takeoff,
    );
    expect(findLoadingAtFuelUsed(twoTanks, loading, 0.1 + 80.1)).toEqual(
      phases.landing,
    );
  });

  it('takes fuel from every tank at +52 with no burn sequence', () => {
    expect(findLoadingAtFuelUsed(twoTanks, twoTankLoading, 45)).toEqual({
      weight: 1835,
      moment: 74420,
      arm: 74420 / 1835,
    });
  });

  // Aux has 15 lb left: 900 lb-in at +60.
  it('follows the burn sequence', () => {
    expect(findLoadingAtFuelUsed(twoTanks, auxFirst, 45)).toEqual({
      weight: 1835,
      moment: 74060,
      arm: 74060 / 1835,
    });
  });

  // Aux on a table at +50 up to 30 lb: 15 lb reads 750 lb-in.
  it('reads a tank’s moment table', () => {
    const tableAux: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
        {
          id: 'aux',
          capacity: 60,
          unusableFuel: 0,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 30, moment: 1500 },
            { weight: 60, moment: 3600 },
          ],
        },
      ],
    };
    expect(findLoadingAtFuelUsed(tableAux, auxFirst, 45)).toEqual({
      weight: 1835,
      moment: 73910,
      arm: 73910 / 1835,
    });
  });

  it('throws for fuel used outside ramp to landing', () => {
    for (const fuelUsed of [-1, 96.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        findLoadingAtFuelUsed(twoTanks, twoTankLoading, fuelUsed),
      ).toThrow(RangeError);
    }
  });

  it('throws for the problems findLoadingPhases throws for', () => {
    const loading: Loading = {
      ...twoTankLoading,
      loads: [{ stationId: 'copilot', kind: 'person', weight: 170 }],
    };
    expect(() => findLoadingAtFuelUsed(twoTanks, loading, 0)).toThrow(
      'Load 0 at station "copilot": unknownStation',
    );
  });
});

// FAA-H-8083-1B, Figs. 8-1 and 8-4 (pp. 8-2 to 8-4): a helicopter with lateral
// arms from butt line zero, positive right. 50 gal of fuel, 48 gal usable, at
// 6 lb/gal. Fig. 8-1 gives one CG range; its limits are used as they are.
const helicopter: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1545,
  basicEmptyArm: 101.4,
  basicEmptyLateralArm: 0.2,
  maxRampWeight: 2250,
  maxTakeoffWeight: 2250,
  maxLandingWeight: 2250,
  stations: [
    { type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 },
    { type: 'seat', id: 'passenger', arm: 64, lateralArm: -13.5 },
    { type: 'cargo', id: 'baggage', arm: 105, lateralArm: 0, maxWeight: 100 },
  ],
  fuelTanks: [
    { id: 'main', arm: 96, lateralArm: -8.4, capacity: 300, unusableFuel: 12 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 1600, arm: 92 },
        { weight: 2250, arm: 92 },
      ],
      aftLimits: [
        { weight: 1600, arm: 98 },
        { weight: 2250, arm: 95 },
      ],
    },
  ],
};

// Fig. 8-4, with the 26 gal of the first leg (p. 8-3) burned.
const fig84: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'pilot', kind: 'person', weight: 200 },
    { stationId: 'passenger', kind: 'person', weight: 170 },
  ],
  fuelLoads: [{ tankId: 'main', weight: 288, basis: 'usable' }],
  startAndTaxiFuel: 0,
  fuelBurned: 156,
};

describe('lateral moments and CG', () => {
  it('works FAA Fig. 8-4: 2,203 lb, 207,991 lb-in, lateral offset moment -1,705', () => {
    const { zeroFuel, ramp, takeoff, landing } = findLoadingPhases(
      helicopter,
      fig84,
    );

    expect(ramp.weight).toBe(2203);
    expect(ramp.moment).toBeCloseTo(207991, 8);
    expect(ramp.arm).toBeCloseTo(207991 / 2203, 10);
    expect(ramp.lateralMoment).toBeCloseTo(-1705.2, 8);
    expect(ramp.lateralArm).toBeCloseTo(-1705.2 / 2203, 10);
    expect(takeoff).toEqual(ramp);
    // As printed: CG 94.4, lateral offset moment -1,705.
    expect(ramp.arm).toBeCloseTo(94.4, 1);
    expect(ramp.lateralMoment).toBeCloseTo(-1705, 0);

    expect(zeroFuel.weight).toBe(1915);
    expect(zeroFuel.lateralMoment).toBeCloseTo(714, 8);
    expect(zeroFuel.lateralArm).toBeCloseTo(714 / 1915, 10);

    expect(landing.weight).toBe(2047);
    expect(landing.moment).toBeCloseTo(193015, 8);
    expect(landing.arm).toBeCloseTo(193015 / 2047, 10);
    expect(landing.lateralMoment).toBeCloseTo(-394.8, 8);
    expect(landing.lateralArm).toBeCloseTo(-394.8 / 2047, 10);
  });

  // Figs. 8-5 and 8-6 print the moments of 156 lb of fuel (14,976 and -1,310)
  // where 132 lb remain, so these come from the weights, not the totals.
  it('works the second leg of FAA Fig. 8-5 from its weights', () => {
    const secondLeg: Loading = {
      ...fig84,
      loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
      fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
      fuelBurned: 0,
    };
    const { ramp } = findLoadingPhases(helicopter, secondLeg);

    expect(ramp.weight).toBe(1877);
    expect(ramp.moment).toBeCloseTo(182135, 8);
    expect(ramp.arm).toBeCloseTo(182135 / 1877, 10);
    expect(ramp.lateralMoment).toBeCloseTo(1900.2, 8);
    expect(ramp.lateralArm).toBeCloseTo(1900.2 / 1877, 10);
  });

  it('works the 150 lb passenger of FAA Fig. 8-6 from its weights', () => {
    const withPassenger: Loading = {
      ...fig84,
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 200 },
        { stationId: 'passenger', kind: 'person', weight: 150 },
      ],
      fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
      fuelBurned: 0,
    };
    const { ramp } = findLoadingPhases(helicopter, withPassenger);

    expect(ramp.weight).toBe(2027);
    expect(ramp.moment).toBeCloseTo(191735, 8);
    expect(ramp.arm).toBeCloseTo(191735 / 2027, 10);
    expect(ramp.lateralMoment).toBeCloseTo(-124.8, 8);
    expect(ramp.lateralArm).toBeCloseTo(-124.8 / 2027, 10);
  });

  // MD 500 RFM, CSP-HE/HS-1, 369HE. Basic weight 1,138 lb at 125,965 lb-in
  // (Example I, p. 6-13) and lateral -0.5 (Example III, p. 6-17). Pilot and
  // forward passenger at station 73.5 (Table 6-2), lateral -13.0 and +18.1
  // (Table 6-3). Cargo at 50,800 / 500 = 101.6 (Example II, p. 6-15). Fuel CG
  // varies with quantity (Fig. 6-7): 340 lb at 32,912 lb-in (its example) and
  // 400 lb at 39,100 lb-in (Example II), on the centreline (Example III).
  // Capacity 435 lb, 422 lb usable (Fig. 6-7 notes); maximum 2,550 lb (p. 2-4).
  const md500: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1138,
    basicEmptyArm: 125965 / 1138,
    basicEmptyLateralArm: -0.5,
    maxRampWeight: 2550,
    maxTakeoffWeight: 2550,
    maxLandingWeight: 2550,
    stations: [
      { type: 'seat', id: 'pilot', arm: 73.5, lateralArm: -13 },
      { type: 'seat', id: 'passengerFwdRh', arm: 73.5, lateralArm: 18.1 },
      { type: 'cargo', id: 'cargo', arm: 101.6, lateralArm: 2 },
    ],
    fuelTanks: [
      {
        id: 'main',
        lateralArm: 0,
        capacity: 435,
        unusableFuel: 13,
        momentTable: [
          { weight: 0, moment: 0 },
          { weight: 340, moment: 32912 },
          { weight: 400, moment: 39100 },
        ],
      },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 2550, arm: 99 }],
        aftLimits: [{ weight: 2550, arm: 104 }],
      },
    ],
  };

  it('works MD 500 Example III: +0.58 in at zero fuel, +0.48 in at gross weight', () => {
    const { zeroFuel, ramp } = findLoadingPhases(md500, {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 170 },
        { stationId: 'passengerFwdRh', kind: 'person', weight: 170 },
        { stationId: 'cargo', kind: 'object', weight: 400 },
      ],
      fuelLoads: [{ tankId: 'main', weight: 400, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    expect(zeroFuel.weight).toBe(1878);
    expect(zeroFuel.lateralMoment).toBeCloseTo(1098, 8);
    expect(zeroFuel.lateralArm).toBeCloseTo(1098 / 1878, 10);
    expect(ramp.weight).toBe(2278);
    expect(ramp.moment).toBeCloseTo(191595 + 39100, 8);
    expect(ramp.lateralMoment).toBeCloseTo(1098, 8);
    expect(ramp.lateralArm).toBeCloseTo(1098 / 2278, 10);
    // As printed: +0.58 in and +0.48 in.
    expect(zeroFuel.lateralArm).toBeCloseTo(0.58, 2);
    expect(ramp.lateralArm).toBeCloseTo(0.48, 2);
  });

  it('gives the weight on a cargo hook only on a profile with one', () => {
    // MD 500 RFM, CSP-HE/HS-1, Table 9-3 (p. 9-10): hook at 99.3 in.
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 170 },
        { stationId: 'hook', kind: 'object', weight: 600 },
      ],
      fuelLoads: [{ tankId: 'main', weight: 400, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 100,
    };
    const withHook: AircraftProfile = {
      ...md500,
      stations: [
        ...md500.stations,
        {
          type: 'cargoHook',
          id: 'hook',
          arm: 99.3,
          lateralArm: 0,
          maxWeight: 1800,
        },
      ],
    };

    const { zeroFuel, landing } = findLoadingPhases(withHook, loading);
    expect(zeroFuel.weight).toBe(1138 + 170 + 600);
    expect(zeroFuel.moment).toBeCloseTo(125965 + 12495 + 59580, 8);
    expect(zeroFuel.externalLoadWeight).toBe(600);
    expect(landing.externalLoadWeight).toBe(600);
    expect(
      findLoadingAtFuelUsed(withHook, loading, 50).externalLoadWeight,
    ).toBe(600);

    const withoutHook = findLoadingPhases(md500, {
      ...loading,
      loads: loading.loads.slice(0, 1),
    });
    expect(withoutHook.zeroFuel).not.toHaveProperty('externalLoadWeight');
  });

  it('moves the lateral CG right as a left tank burns first', () => {
    const twoSides: AircraftProfile = {
      ...helicopter,
      fuelTanks: [
        {
          id: 'left',
          arm: 96,
          lateralArm: -10,
          capacity: 100,
          unusableFuel: 0,
        },
        {
          id: 'right',
          arm: 96,
          lateralArm: 10,
          capacity: 100,
          unusableFuel: 0,
        },
      ],
      burnSequence: [{ tankIds: ['left'] }, { tankIds: ['right'] }],
    };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [{ stationId: 'baggage', kind: 'object', weight: 0 }],
      fuelLoads: [
        { tankId: 'left', weight: 100, basis: 'usable' },
        { tankId: 'right', weight: 100, basis: 'usable' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 150,
    };

    const lateralMoments = [0, 50, 100, 150].map(
      (fuelUsed) =>
        findLoadingAtFuelUsed(twoSides, loading, fuelUsed).lateralMoment,
    );
    // 309 empty; 100 lb at -10 and 100 at +10, then the left tank burns.
    expect(lateralMoments).toEqual([309, 809, 1309, 809]);
    expect(findLoadingPhases(twoSides, loading).landing.lateralMoment).toBe(
      809,
    );
  });

  it('gives no lateral fields on a profile without lateral data', () => {
    const phases = findLoadingPhases(twin, fig66);
    for (const phase of Object.values(phases)) {
      expect(phase).not.toHaveProperty('lateralMoment');
      expect(phase).not.toHaveProperty('lateralArm');
    }
  });

  it('throws for a part with no lateral arm on a profile with lateral data', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      stations: [
        { type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 },
        { type: 'seat', id: 'passenger', arm: 64 },
      ],
    };
    expect(() => findLoadingPhases(profile, fig84)).toThrow(
      'The profile has lateral data, but "passenger" in stations has no lateral arm',
    );
    expect(() => findLoadingAtFuelUsed(profile, fig84, 0)).toThrow(RangeError);
  });
});

// Ours: a variable-arm main tank (+20 to 100 lb, +30 to 200 lb, +40 for the
// last 100 lb) and a fixed-arm aux tank at +60, with fuel kept as ballast in
// both. Fuel comes out of both in proportion, 3 to 1.
const ballastTanks: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1000,
  basicEmptyArm: 50,
  maxRampWeight: 2000,
  maxTakeoffWeight: 2000,
  maxLandingWeight: 2000,
  stations: [],
  fuelTanks: [
    {
      id: 'main',
      capacity: 300,
      unusableFuel: 0,
      momentTable: [
        { weight: 0, moment: 0 },
        { weight: 100, moment: 2000 },
        { weight: 200, moment: 5000 },
        { weight: 300, moment: 9000 },
      ],
    },
    { id: 'aux', arm: 60, capacity: 100, unusableFuel: 0 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 2000, arm: 30 }],
      aftLimits: [{ weight: 2000, arm: 70 }],
    },
  ],
};

const withBallastFuel: Loading = {
  installedEquipmentIds: [],
  loads: [],
  fuelLoads: [
    { tankId: 'main', weight: 150, basis: 'usable' },
    { tankId: 'aux', weight: 50, basis: 'usable' },
  ],
  startAndTaxiFuel: 10,
  fuelBurned: 100,
  ballastFuel: [
    { tankId: 'main', weight: 80 },
    { tankId: 'aux', weight: 20 },
  ],
};

describe('findLoadingPhases with ballast fuel', () => {
  it('counts ballast fuel at zero fuel and in every phase, never burned', () => {
    // Zero fuel: 1,100 lb and 50,000 + 1,600 + 1,200 lb-in. The main tank's
    // fuel sits on its 80 lb of ballast: at the ramp 230 lb reads 6,200 lb-in,
    // 4,600 above the ballast's 1,600.
    const phases = findLoadingPhases(ballastTanks, withBallastFuel);
    expect(phases.zeroFuel).toEqual({ weight: 1100, moment: 52800, arm: 48 });
    expect(phases.ramp.weight).toBe(1300);
    expect(phases.ramp.moment).toBeCloseTo(60400, 9);
    expect(phases.takeoff.weight).toBe(1290);
    expect(phases.takeoff.moment).toBeCloseTo(59950, 9);
    expect(phases.landing.weight).toBe(1190);
    expect(phases.landing.moment).toBeCloseTo(55975, 9);
  });

  it('gives the same phases with no ballast fuel as without the list', () => {
    const { ballastFuel: _ballastFuel, ...without } = withBallastFuel;
    expect(
      findLoadingPhases(ballastTanks, { ...without, ballastFuel: [] }),
    ).toEqual(findLoadingPhases(ballastTanks, without));
  });

  it('finds the same at a fuel used as findLoadingPhases', () => {
    expect(findLoadingAtFuelUsed(ballastTanks, withBallastFuel, 110)).toEqual(
      findLoadingPhases(ballastTanks, withBallastFuel).landing,
    );
  });

  it('throws for a ballast fuel problem', () => {
    expect(() =>
      findLoadingPhases(ballastTanks, {
        ...withBallastFuel,
        ballastFuel: [{ tankId: 'aux', weight: 60 }],
      }),
    ).toThrow(/Ballast fuel 0 in tank "aux": overCapacity/);
  });
});

// Ours: 1,800 lb at +43 empty, a 200 lb pilot at +37, and 150 lb of usable
// fuel in each of a nose tank at +20 and a wing tank at +60, burned nose
// first. Zero fuel is 2,000 lb and 84,800 lb-in; the ramp 2,300 lb and
// 96,800 lb-in. 10 lb of start and taxi fuel and 80 lb burned en route come
// out of the nose tank, which holds 60 lb at landing: 2,210 lb and
// 95,000 lb-in.
const noseAndWing: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1800,
  basicEmptyArm: 43,
  maxRampWeight: 2600,
  maxTakeoffWeight: 2600,
  maxLandingWeight: 2600,
  stations: [
    { type: 'seat', id: 'pilot', arm: 37 },
    { type: 'cargo', id: 'noseBaggage', arm: 20, maxWeight: 100 },
  ],
  fuelTanks: [
    { id: 'nose', arm: 20, capacity: 150, unusableFuel: 0 },
    { id: 'wing', arm: 60, capacity: 150, unusableFuel: 0 },
  ],
  burnSequence: [{ tankIds: ['nose'] }, { tankIds: ['wing'] }],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 1500, arm: 40 },
        { weight: 2600, arm: 40 },
      ],
      aftLimits: [
        { weight: 1500, arm: 43.2 },
        { weight: 2600, arm: 43.2 },
      ],
    },
  ],
};

const noseAndWingLoading: Loading = {
  installedEquipmentIds: [],
  loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
  fuelLoads: [
    { tankId: 'nose', weight: 150, basis: 'usable' },
    { tankId: 'wing', weight: 150, basis: 'usable' },
  ],
  startAndTaxiFuel: 10,
  fuelBurned: 80,
};

describe('findLoadingPhases with destination alternates', () => {
  it("lands at each alternate with its alternate fuel burned past the destination's landing", () => {
    // 50 lb more from the nose tank: 2,160 lb and 94,000 lb-in. 15 lb more:
    // 2,195 lb and 94,700 lb-in.
    const phases = findLoadingPhases(noseAndWing, {
      ...noseAndWingLoading,
      alternates: [{ alternateFuel: 50 }, { alternateFuel: 15 }],
    });
    expect(phases.landing).toEqual({
      weight: 2210,
      moment: 95000,
      arm: 95000 / 2210,
    });
    expect(phases.alternateLandings).toEqual([
      { weight: 2160, moment: 94000, arm: 94000 / 2160 },
      { weight: 2195, moment: 94700, arm: 94700 / 2195 },
    ]);
    expect(phases.aerodromeMaxWeights).toBeUndefined();
  });

  it('leaves the phases as they are without alternates', () => {
    const without = findLoadingPhases(noseAndWing, noseAndWingLoading);
    expect(without).not.toHaveProperty('alternateLandings');
    expect(without).not.toHaveProperty('aerodromeMaxWeights');
    const { alternateLandings, ...withAlternates } = findLoadingPhases(
      noseAndWing,
      { ...noseAndWingLoading, alternates: [{ alternateFuel: 50 }] },
    );
    expect(alternateLandings).toHaveLength(1);
    expect(withAlternates).toEqual(without);
  });

  it('gives an empty list for an empty list of alternates', () => {
    expect(
      findLoadingPhases(noseAndWing, { ...noseAndWingLoading, alternates: [] })
        .alternateLandings,
    ).toEqual([]);
  });

  it("holds the aerodromes' maximum weights the loading gives", () => {
    const phases = findLoadingPhases(noseAndWing, {
      ...noseAndWingLoading,
      aerodromeMaxTakeoffWeight: 2280,
      aerodromeMaxLandingWeight: 2200,
      alternates: [
        { alternateFuel: 50 },
        { alternateFuel: 15, aerodromeMaxLandingWeight: 2150 },
      ],
    });
    expect(phases.aerodromeMaxWeights).toEqual({
      takeoff: 2280,
      landing: 2200,
      alternateLandings: [undefined, 2150],
    });
  });

  it('holds only the maximum weights given', () => {
    expect(
      findLoadingPhases(noseAndWing, {
        ...noseAndWingLoading,
        aerodromeMaxLandingWeight: 2200,
        alternates: [{ alternateFuel: 50 }],
      }).aerodromeMaxWeights,
    ).toEqual({ landing: 2200 });
  });

  it('accepts alternate fuel up to every bit of usable fuel left at landing', () => {
    expect(
      findLoadingPhases(noseAndWing, {
        ...noseAndWingLoading,
        alternates: [{ alternateFuel: 210 }],
      }).alternateLandings,
    ).toEqual([{ weight: 2000, moment: 84800, arm: 42.4 }]);
  });

  it('throws for alternate fuel more than is left at landing', () => {
    expect(() =>
      findLoadingPhases(noseAndWing, {
        ...noseAndWingLoading,
        alternates: [{ alternateFuel: 50 }, { alternateFuel: 210.5 }],
      }),
    ).toThrow(
      new RangeError(
        'Fuel used: alternateFuelOverRemainingFuel in alternate 1',
      ),
    );
  });

  it('names the alternate where the burn sequence runs out', () => {
    expect(() =>
      findLoadingPhases(noseAndWing, {
        ...noseAndWingLoading,
        // The sequence supplies 180 lb: 150 at alternate 0, 190 at alternate 1.
        burnSequence: [
          { tankIds: ['nose'] },
          { tankIds: ['wing'], weight: 30 },
        ],
        alternates: [{ alternateFuel: 60 }, { alternateFuel: 100 }],
      }),
    ).toThrow(
      new RangeError(
        'Fuel used: fuelUsedBeyondBurnSequence at landing at alternate 1',
      ),
    );
  });
});

describe('findLoadingAtFuelUsed with destination alternates', () => {
  const loading: Loading = {
    ...noseAndWingLoading,
    alternates: [{ alternateFuel: 50 }, { alternateFuel: 15 }],
  };

  it('runs on to the farthest alternate', () => {
    expect(findLoadingAtFuelUsed(noseAndWing, loading, 120)).toEqual({
      weight: 2180,
      moment: 94400,
      arm: 94400 / 2180,
    });
    expect(() => findLoadingAtFuelUsed(noseAndWing, loading, 140.5)).toThrow(
      new RangeError(
        "Fuel used 140.5 is outside 0 to 140, ramp to the last alternate's landing",
      ),
    );
  });

  it("matches each alternate's landing exactly", () => {
    let seed = 20261214;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let run = 0; run < 500; run += 1) {
      const startAndTaxiFuel = Math.round(random() * 200) / 10;
      const fuelBurned = Math.round(random() * 1500) / 10;
      const left = 300 - startAndTaxiFuel - fuelBurned;
      const alternateFuels = [random(), random()].map(
        (share) => Math.round(share * left * 10) / 10,
      );
      const alternated: Loading = {
        ...noseAndWingLoading,
        startAndTaxiFuel,
        fuelBurned,
        alternates: alternateFuels.map((alternateFuel) => ({ alternateFuel })),
      };
      const phases = findLoadingPhases(noseAndWing, alternated);
      alternateFuels.forEach((alternateFuel, index) => {
        expect(
          findLoadingAtFuelUsed(
            noseAndWing,
            alternated,
            startAndTaxiFuel + fuelBurned + alternateFuel,
          ),
        ).toEqual(phases.alternateLandings?.[index]);
      });
    }
  });
});

describe('LoadingPhaseName', () => {
  it('names the four phases and no others', () => {
    expectTypeOf<LoadingPhaseName>().toEqualTypeOf<
      'zeroFuel' | 'ramp' | 'takeoff' | 'landing'
    >();
  });
});
