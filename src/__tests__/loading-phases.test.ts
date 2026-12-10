import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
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
