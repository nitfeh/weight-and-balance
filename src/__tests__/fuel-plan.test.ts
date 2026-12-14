import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type FuelPlan,
  type Loading,
  findFuelForTime,
  findFuelPlanProblems,
  findLoadingFuel,
  findLoadingFuelPlan,
  findLoadingPhases,
  resolveFuelPlan,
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

// FAA p. 6-3: 16 gal/h for 2 h 10 min, rounded to the 35 gal Fig. 6-6 burns,
// and "Reserve fuel = 45 minutes = 12 gallons", at 6 lb/gal. Fig. 6-6 gives
// 24 lb for start, taxi and takeoff.
const faaPlan: FuelPlan = {
  startAndTaxiFuel: 24,
  tripFuel: 210,
  reserveFuel: 72,
};

// Ours: 6 lb to takeoff, 90 lb en route and 54 lb left, so 150 lb at the ramp.
const twoTankPlan: FuelPlan = {
  startAndTaxiFuel: 6,
  tripFuel: 90,
  reserveFuel: 54,
};

describe('findFuelForTime', () => {
  it('works FAA p. 6-3: 16 gal/h for 2 h 10 min and for 45 min', () => {
    expect(findFuelForTime(16, 130)).toBe(2080 / 60);
    expect(findFuelForTime(16, 45)).toBe(12);
  });

  it('gives no fuel for no time', () => {
    expect(findFuelForTime(16, 0)).toBe(0);
  });

  it.each([
    ['a negative fuel flow', -1, 10],
    ['negative minutes', 16, -10],
    ['a fuel flow of NaN', Number.NaN, 10],
    ['infinite minutes', 16, Number.POSITIVE_INFINITY],
  ])('throws a RangeError for %s', (_, fuelFlow, minutes) => {
    expect(() => findFuelForTime(fuelFlow, minutes)).toThrow(RangeError);
  });
});

describe('resolveFuelPlan', () => {
  it('finds the takeoff fuel FAA p. 6-3 requires: 47 gal', () => {
    expect(resolveFuelPlan(faaPlan)).toEqual({
      rampFuel: 306,
      startAndTaxiFuel: 24,
      takeoffFuel: 282,
      tripFuel: 210,
      reserveFuel: 72,
    });
  });

  it('finds the reserve fuel from takeoff and trip fuel (FAA Fig. 6-6)', () => {
    expect(
      resolveFuelPlan({
        startAndTaxiFuel: 24,
        takeoffFuel: 456,
        tripFuel: 210,
      }),
    ).toEqual({
      rampFuel: 480,
      startAndTaxiFuel: 24,
      takeoffFuel: 456,
      tripFuel: 210,
      reserveFuel: 246,
    });
  });

  it('finds the trip fuel from takeoff and reserve fuel', () => {
    expect(
      resolveFuelPlan({
        startAndTaxiFuel: 24,
        takeoffFuel: 456,
        reserveFuel: 246,
      }),
    ).toEqual({
      rampFuel: 480,
      startAndTaxiFuel: 24,
      takeoffFuel: 456,
      tripFuel: 210,
      reserveFuel: 246,
    });
  });

  it('accepts no reserve fuel', () => {
    expect(
      resolveFuelPlan({
        startAndTaxiFuel: 24,
        takeoffFuel: 210,
        tripFuel: 210,
      }),
    ).toMatchObject({ rampFuel: 234, reserveFuel: 0 });
  });

  it('throws a RangeError for trip fuel over the takeoff fuel', () => {
    expect(() =>
      resolveFuelPlan({
        startAndTaxiFuel: 24,
        takeoffFuel: 200,
        tripFuel: 210,
      }),
    ).toThrow(/tripFuelOverTakeoffFuel/);
  });

  it('throws a RangeError for reserve fuel over the takeoff fuel', () => {
    expect(() =>
      resolveFuelPlan({
        startAndTaxiFuel: 24,
        takeoffFuel: 60,
        reserveFuel: 72,
      }),
    ).toThrow(/reserveFuelOverTakeoffFuel/);
  });
});

describe('findLoadingFuelPlan', () => {
  it('reads the plan FAA Fig. 6-6 flies: 41 gal left at landing', () => {
    expect(findLoadingFuelPlan(twin, fig66)).toEqual({
      rampFuel: 480,
      startAndTaxiFuel: 24,
      takeoffFuel: 456,
      tripFuel: 210,
      reserveFuel: 246,
    });
  });

  it('subtracts unusable fuel from a total', () => {
    expect(findLoadingFuelPlan(twoTanks, twoTankLoading)).toEqual({
      rampFuel: 180,
      startAndTaxiFuel: 6,
      takeoffFuel: 174,
      tripFuel: 90,
      reserveFuel: 84,
    });
  });

  it('throws a RangeError for a fuel load problem', () => {
    expect(() =>
      findLoadingFuelPlan(twin, {
        ...fig66,
        fuelLoads: [{ tankId: 'ghost', weight: 480, basis: 'usable' }],
      }),
    ).toThrow(RangeError);
  });

  it('throws a RangeError for start and taxi fuel over the usable fuel', () => {
    expect(() =>
      findLoadingFuelPlan(twin, { ...fig66, startAndTaxiFuel: 481 }),
    ).toThrow(/startAndTaxiFuelOverUsableFuel/);
  });

  it('throws a RangeError for fuel burned over the fuel left', () => {
    expect(() =>
      findLoadingFuelPlan(twin, { ...fig66, fuelBurned: 457 }),
    ).toThrow(/fuelBurnedOverRemainingFuel/);
  });
});

describe('findLoadingFuel', () => {
  describe('FAA p. 6-3 in Fig. 6-6', () => {
    const loading = { ...fig66, ...findLoadingFuel(twin, faaPlan) };

    it('loads the ramp fuel and sets the fuel used', () => {
      expect(findLoadingFuel(twin, faaPlan)).toEqual({
        fuelLoads: [{ tankId: 'main', weight: 306, basis: 'usable' }],
        startAndTaxiFuel: 24,
        fuelBurned: 210,
      });
    });

    it('lands with the reserve fuel', () => {
      const phases = findLoadingPhases(twin, loading);

      expect(phases.ramp).toMatchObject({ weight: 3631, moment: 412012 });
      expect(phases.takeoff).toMatchObject({ weight: 3607, moment: 409204 });
      expect(phases.landing).toMatchObject({
        weight: 3397,
        moment: 376210 + 72 * 117,
      });
    });

    it('reads back as the same plan', () => {
      expect(findLoadingFuelPlan(twin, loading)).toEqual(
        resolveFuelPlan(faaPlan),
      );
    });
  });

  it('shares fuel in proportion to usable capacity with no fill order', () => {
    expect(findLoadingFuel(twoTanks, twoTankPlan)).toEqual({
      fuelLoads: [
        { tankId: 'main', weight: 100, basis: 'usable' },
        { tankId: 'aux', weight: 50, basis: 'usable' },
      ],
      startAndTaxiFuel: 6,
      fuelBurned: 90,
    });
  });

  it('fills the main tank before the aux tank', () => {
    expect(
      findLoadingFuel(twoTanks, twoTankPlan, [['main'], ['aux']]).fuelLoads,
    ).toEqual([
      { tankId: 'main', weight: 120, basis: 'usable' },
      { tankId: 'aux', weight: 30, basis: 'usable' },
    ]);
  });

  it('fills the aux tank before the main tank', () => {
    expect(
      findLoadingFuel(twoTanks, twoTankPlan, [['aux'], ['main']]).fuelLoads,
    ).toEqual([
      { tankId: 'aux', weight: 60, basis: 'usable' },
      { tankId: 'main', weight: 90, basis: 'usable' },
    ]);
  });

  it('keeps an empty tank in the fill order', () => {
    expect(
      findLoadingFuel(
        twoTanks,
        { startAndTaxiFuel: 6, tripFuel: 50, reserveFuel: 30 },
        [['main'], ['aux']],
      ).fuelLoads,
    ).toEqual([
      { tankId: 'main', weight: 86, basis: 'usable' },
      { tankId: 'aux', weight: 0, basis: 'usable' },
    ]);
  });

  it('leaves out a tank not in the fill order', () => {
    expect(
      findLoadingFuel(
        twoTanks,
        { startAndTaxiFuel: 6, tripFuel: 50, reserveFuel: 30 },
        [['main']],
      ).fuelLoads,
    ).toEqual([{ tankId: 'main', weight: 86, basis: 'usable' }]);
  });

  it("gives a group's last tank what the others leave", () => {
    const { fuelLoads } = findLoadingFuel(twoTanks, {
      startAndTaxiFuel: 0,
      tripFuel: 0.1,
      reserveFuel: 0.2,
    });
    const [main, aux] = fuelLoads;

    expect(main?.weight).toBe((0.30000000000000004 * 120) / 180);
    expect((main?.weight ?? 0) + (aux?.weight ?? 0)).toBe(0.1 + 0.2);
  });

  it('throws a RangeError for more fuel than the fill order holds', () => {
    expect(() => findLoadingFuel(twoTanks, twoTankPlan, [['main']])).toThrow(
      /rampFuelOverFillOrder/,
    );
  });

  it('throws a RangeError for an unknown tank in the fill order', () => {
    expect(() =>
      findLoadingFuel(twoTanks, twoTankPlan, [['main', 'ghost'], ['aux']]),
    ).toThrow(/unknownTank/);
  });

  it('throws a RangeError for a plan with trip fuel over the takeoff fuel', () => {
    expect(() =>
      findLoadingFuel(twoTanks, {
        startAndTaxiFuel: 6,
        takeoffFuel: 80,
        tripFuel: 90,
      }),
    ).toThrow(/tripFuelOverTakeoffFuel/);
  });
});

describe('findFuelPlanProblems', () => {
  it('finds none for FAA p. 6-3 against Fig. 6-6', () => {
    expect(findFuelPlanProblems(twin, faaPlan, { loading: fig66 })).toEqual([]);
  });

  it('finds only the negative amount when there is one', () => {
    expect(
      findFuelPlanProblems(
        twoTanks,
        { startAndTaxiFuel: 6, takeoffFuel: 80, tripFuel: 90 },
        { fillOrder: [['ghost']], loading: twoTankLoading },
      ),
    ).toEqual([
      { code: 'tripFuelOverTakeoffFuel', tripFuel: 90, takeoffFuel: 80 },
    ]);
  });

  it('finds reserve fuel over the takeoff fuel', () => {
    expect(
      findFuelPlanProblems(twoTanks, {
        startAndTaxiFuel: 6,
        takeoffFuel: 50,
        reserveFuel: 54,
      }),
    ).toEqual([
      { code: 'reserveFuelOverTakeoffFuel', reserveFuel: 54, takeoffFuel: 50 },
    ]);
  });

  it("finds ramp fuel over every tank's usable fuel", () => {
    expect(
      findFuelPlanProblems(twoTanks, {
        startAndTaxiFuel: 6,
        tripFuel: 90,
        reserveFuel: 104,
      }),
    ).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 200,
        usableCapacity: 180,
      },
    ]);
  });

  it('finds unknown and repeated tanks in the fill order', () => {
    expect(
      findFuelPlanProblems(twoTanks, twoTankPlan, {
        fillOrder: [['main', 'ghost'], ['main']],
      }),
    ).toEqual([
      { code: 'unknownTank', groupIndex: 0, tankId: 'ghost' },
      { code: 'tankListedTwice', groupIndex: 1, tankId: 'main' },
      { code: 'rampFuelOverFillOrder', rampFuel: 150, fillOrderCapacity: 120 },
    ]);
  });

  it("checks the fill order's capacity only within every tank's", () => {
    expect(
      findFuelPlanProblems(
        twoTanks,
        { startAndTaxiFuel: 6, tripFuel: 90, reserveFuel: 104 },
        { fillOrder: [['main']] },
      ),
    ).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 200,
        usableCapacity: 180,
      },
    ]);
  });

  it('accepts ramp fuel equal to the usable capacity', () => {
    expect(
      findFuelPlanProblems(twoTanks, {
        startAndTaxiFuel: 6,
        tripFuel: 90,
        reserveFuel: 84,
      }),
    ).toEqual([]);
  });

  it('finds a loading short of the plan', () => {
    expect(
      findFuelPlanProblems(twin, faaPlan, {
        loading: {
          ...fig66,
          fuelLoads: [{ tankId: 'main', weight: 300, basis: 'usable' }],
        },
      }),
    ).toEqual([
      { code: 'loadingFuelBelowPlan', loadingFuel: 300, rampFuel: 306 },
    ]);
  });

  it('accepts a loading with exactly the ramp fuel', () => {
    expect(
      findFuelPlanProblems(twin, faaPlan, {
        loading: {
          ...fig66,
          fuelLoads: [{ tankId: 'main', weight: 306, basis: 'usable' }],
        },
      }),
    ).toEqual([]);
  });

  it('leaves a loading with fuel load problems to findFuelProblems', () => {
    expect(
      findFuelPlanProblems(twin, faaPlan, {
        loading: {
          ...fig66,
          fuelLoads: [{ tankId: 'main', weight: 700, basis: 'usable' }],
        },
      }),
    ).toEqual([]);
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

describe('fuel plans with ballast fuel', () => {
  it('gives the ballast fuel apart from the ramp fuel', () => {
    expect(findLoadingFuelPlan(ballastTanks, withBallastFuel)).toEqual({
      rampFuel: 200,
      startAndTaxiFuel: 10,
      takeoffFuel: 190,
      tripFuel: 100,
      reserveFuel: 90,
      ballastFuel: 100,
    });
  });

  it('throws for ballast fuel that cannot be in its tank', () => {
    expect(() =>
      findLoadingFuelPlan(ballastTanks, {
        ...withBallastFuel,
        ballastFuel: [{ tankId: 'centre', weight: 10 }],
      }),
    ).toThrow('Ballast fuel 0 in tank "centre": unknownTank');
    expect(() =>
      findLoadingFuelPlan(ballastTanks, {
        ...withBallastFuel,
        ballastFuel: [{ tankId: 'aux', weight: 60 }],
      }),
    ).toThrow('Ballast fuel 0 in tank "aux": overCapacity');
  });

  it("takes a loading's ballast fuel off the tanks' usable capacity", () => {
    const plan = { startAndTaxiFuel: 10, takeoffFuel: 295, tripFuel: 100 };
    expect(findFuelPlanProblems(ballastTanks, plan)).toEqual([]);
    expect(
      findFuelPlanProblems(ballastTanks, plan, { loading: withBallastFuel }),
    ).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 305,
        usableCapacity: 300,
      },
      { code: 'loadingFuelBelowPlan', loadingFuel: 200, rampFuel: 305 },
    ]);
  });
});
