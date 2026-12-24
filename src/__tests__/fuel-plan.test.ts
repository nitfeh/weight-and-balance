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

  // Hand-worked: 3.8 + 5.1 is 8.899999999999999, and that less 5.1 is
  // 3.799999999999999, short of the 3.8 to burn.
  it('loads enough to burn a zero-reserve plan whose amounts do not add back', () => {
    const plan = { startAndTaxiFuel: 5.1, takeoffFuel: 3.8, tripFuel: 3.8 };
    const fuel = findLoadingFuel(twin, plan);
    const loading = { ...fig66, ...fuel };

    expect(fuel.fuelLoads).toEqual([
      { tankId: 'main', weight: 8.9, basis: 'usable' },
    ]);
    expect(() => findLoadingPhases(twin, loading)).not.toThrow();
    expect(findFuelPlanProblems(twin, plan, { loading })).toEqual([]);
  });

  // Ours: three tanks of 17, 23 and 31 lb at +40, +41 and +42.
  it('loads enough for 600 random zero-reserve plans across three tanks', () => {
    const threeTanks: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        { id: 'a', arm: 40, capacity: 17, unusableFuel: 0 },
        { id: 'b', arm: 41, capacity: 23, unusableFuel: 0 },
        { id: 'c', arm: 42, capacity: 31, unusableFuel: 0 },
      ],
    };
    let seed = 20261214;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const tenths = (max: number) => Math.round(random() * max * 10) / 10;

    for (let index = 0; index < 600; index += 1) {
      const takeoffFuel = tenths(60);
      const plan = {
        startAndTaxiFuel: tenths(10),
        takeoffFuel,
        tripFuel: takeoffFuel,
      };
      const fuel = findLoadingFuel(threeTanks, plan);
      const loading: Loading = {
        installedEquipmentIds: [],
        loads: [],
        ...fuel,
      };

      expect(() => findLoadingPhases(threeTanks, loading)).not.toThrow();
      expect(findFuelPlanProblems(threeTanks, plan, { loading })).toEqual([]);
    }
  });

  // Ours: tanks of 10.1, 16.3 and 7.7 lb. 32.8 + 1.3 is 34.099999999999994,
  // just short of the 34.1 they hold, so the last tank's share comes out as
  // 7.700000000000003 before it is held to its usable fuel.
  it('never loads a tank past its usable fuel when a plan nearly fills them', () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        { id: 'a', arm: 40, capacity: 10.1, unusableFuel: 0 },
        { id: 'b', arm: 41, capacity: 16.3, unusableFuel: 0 },
        { id: 'c', arm: 42, capacity: 7.7, unusableFuel: 0 },
      ],
    };
    const plan = { startAndTaxiFuel: 1.3, takeoffFuel: 32.8, tripFuel: 16.4 };
    const fuel = findLoadingFuel(profile, plan);
    const loading: Loading = { installedEquipmentIds: [], loads: [], ...fuel };

    expect(fuel.fuelLoads.map(({ weight }) => weight)).toEqual([
      10.099999999999996, 16.299999999999997, 7.7,
    ]);
    expect(() => findLoadingPhases(profile, loading)).not.toThrow();
    expect(findFuelPlanProblems(profile, plan, { loading })).toEqual([]);
  });

  // Ours: tanks x, y and z of 83.7, 75.14 and 65.39 lb, x filled first. The
  // ramp fuel, 6.94 + 217.29 = 224.23, fills them all, yet y's share comes out
  // an ulp short and z is already full, so y takes the rest.
  it('tops up any tank in the group with room when the last is full', () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        { id: 'x', arm: 40, capacity: 83.7, unusableFuel: 0 },
        { id: 'y', arm: 41, capacity: 75.14, unusableFuel: 0 },
        { id: 'z', arm: 42, capacity: 65.39, unusableFuel: 0 },
      ],
    };
    const fillOrder = [['x'], ['y', 'z']];

    for (const tripFuel of [200, 217.29]) {
      const plan = { startAndTaxiFuel: 6.94, takeoffFuel: 217.29, tripFuel };
      const fuel = findLoadingFuel(profile, plan, fillOrder);
      const loading: Loading = {
        installedEquipmentIds: [],
        loads: [],
        ...fuel,
      };

      expect(fuel.fuelLoads.map(({ weight }) => weight)).toEqual([
        83.7, 75.14, 65.39,
      ]);
      expect(() => findLoadingPhases(profile, loading)).not.toThrow();
      expect(findFuelPlanProblems(profile, plan, { loading })).toEqual([]);
    }
  });

  // Ours: one to five tanks with capacities of one or two decimals, some with
  // unusable fuel; a tenth of the plans fill every tank, half have a fill
  // order of two groups, and each of the three ways to give a plan is used.
  it('loads 3,000 random plans within every tank and holding the ramp fuel', () => {
    let seed = 20261215;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let checked = 0;

    for (let index = 0; index < 3000; index += 1) {
      const scale = random() < 0.5 ? 10 : 100;
      const decimal = (max: number) =>
        Math.round(random() * max * scale) / scale;
      const fuelTanks = Array.from(
        { length: 1 + Math.floor(random() * 5) },
        (_, tankIndex) => {
          const capacity = 1 + decimal(500);
          return {
            id: `t${tankIndex}`,
            arm: 40 + tankIndex,
            capacity,
            unusableFuel: random() < 0.3 ? decimal(Math.min(5, capacity)) : 0,
          };
        },
      );
      const profile: AircraftProfile = { ...twoTanks, fuelTanks };
      const ids = fuelTanks.map(({ id }) => id);
      const cut = 1 + Math.floor(random() * (ids.length - 1));
      const fillOrder =
        ids.length > 1 && random() < 0.5
          ? [ids.slice(0, cut), ids.slice(cut)]
          : undefined;

      // Summed either way round, as a caller might.
      const isTankByTank = random() < 0.5;
      const usableCapacity = fuelTanks.reduce(
        (sum, { capacity, unusableFuel }) =>
          isTankByTank
            ? sum + (capacity - unusableFuel)
            : sum + capacity - unusableFuel,
        0,
      );
      const startAndTaxiFuel = decimal(10);
      const takeoffFuel =
        random() < 0.1
          ? usableCapacity - startAndTaxiFuel
          : decimal(Math.max(usableCapacity - startAndTaxiFuel, 0));
      const tripFuel = random() < 0.3 ? takeoffFuel : decimal(takeoffFuel);
      const shape = Math.floor(random() * 3);
      const plan: FuelPlan =
        shape === 0
          ? { startAndTaxiFuel, takeoffFuel, tripFuel }
          : shape === 1
            ? {
                startAndTaxiFuel,
                takeoffFuel,
                reserveFuel:
                  Math.round((takeoffFuel - tripFuel) * scale) / scale,
              }
            : { startAndTaxiFuel, tripFuel, reserveFuel: decimal(5) };
      const options = fillOrder === undefined ? {} : { fillOrder };
      if (findFuelPlanProblems(profile, plan, options).length > 0) {
        continue;
      }
      checked += 1;

      const fuel = findLoadingFuel(profile, plan, fillOrder);
      const loading: Loading = {
        installedEquipmentIds: [],
        loads: [],
        ...fuel,
      };

      for (const { tankId, weight } of fuel.fuelLoads) {
        const tank = fuelTanks.find(({ id }) => id === tankId);
        expect(weight).toBeLessThanOrEqual(
          (tank?.capacity ?? 0) - (tank?.unusableFuel ?? 0),
        );
      }
      expect(findFuelPlanProblems(profile, plan, { loading })).toEqual([]);
      expect(() => findLoadingPhases(profile, loading)).not.toThrow();
    }
    expect(checked).toBeGreaterThan(2500);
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

  // Ours: 20 lb of ramp fuel less 10 lb of start and taxi fuel is not the
  // 190 lb of takeoff fuel, and 190 lb less 100 lb of trip fuel is not 0.
  it("finds a loading plan's amounts that disagree, and nothing else", () => {
    const plan = {
      rampFuel: 20,
      startAndTaxiFuel: 10,
      takeoffFuel: 190,
      tripFuel: 100,
      reserveFuel: 0,
    };
    expect(
      findFuelPlanProblems(twoTanks, plan, { fillOrder: [['ghost']] }),
    ).toEqual([{ code: 'amountsDisagree', ...plan }]);
    expect(
      findFuelPlanProblems(twoTanks, { ...plan, rampFuel: 200 }),
    ).toMatchObject([{ code: 'amountsDisagree' }]);
    expect(
      findFuelPlanProblems(twoTanks, {
        rampFuel: 100,
        startAndTaxiFuel: 10,
        takeoffFuel: 90,
        tripFuel: 60,
        reserveFuel: 30,
      }),
    ).toEqual([]);
  });

  // Ours: 4.9 lb + 26.2 lb is 31.1 lb, but 31.1 lb - 4.9 lb is
  // 26.200000000000003 lb; resolveFuelPlan's sums still agree.
  it.each<[string, FuelPlan]>([
    ['trip fuel', { startAndTaxiFuel: 4.9, takeoffFuel: 26.2, tripFuel: 12.1 }],
    [
      'reserve fuel',
      { startAndTaxiFuel: 4.9, takeoffFuel: 26.2, reserveFuel: 14.1 },
    ],
    [
      'no takeoff fuel',
      { startAndTaxiFuel: 4.9, tripFuel: 12.1, reserveFuel: 14.1 },
    ],
  ])("finds no disagreement in resolveFuelPlan's plan with %s", (_, plan) => {
    const resolved = resolveFuelPlan(plan);
    expect(resolved.takeoffFuel).not.toBe(
      resolved.rampFuel - resolved.startAndTaxiFuel,
    );
    expect(findFuelPlanProblems(twoTanks, resolved)).toEqual([]);
  });

  it.each<[string, AircraftProfile, Loading]>([
    ['Fig. 6-6', twin, fig66],
    ['two tanks', twoTanks, twoTankLoading],
    [
      'odd amounts',
      twoTanks,
      {
        ...twoTankLoading,
        fuelLoads: [
          { tankId: 'main', weight: 101.37, basis: 'usable' },
          { tankId: 'aux', weight: 33.3, basis: 'usable' },
        ],
        startAndTaxiFuel: 7.1,
        fuelBurned: 100.5,
      },
    ],
  ])(
    "finds no disagreement in findLoadingFuelPlan's plan for %s",
    (_, profile, loading) => {
      expect(
        findFuelPlanProblems(profile, findLoadingFuelPlan(profile, loading)),
      ).toEqual([]);
    },
  );

  it("finds a loading plan's ramp fuel and ballast fuel over every tank's usable fuel", () => {
    const plan = (ballastFuel: number) => ({
      rampFuel: 150,
      startAndTaxiFuel: 6,
      takeoffFuel: 144,
      tripFuel: 90,
      reserveFuel: 54,
      ballastFuel,
    });
    expect(findFuelPlanProblems(twoTanks, plan(40))).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 150,
        usableCapacity: 140,
      },
    ]);
    expect(findFuelPlanProblems(twoTanks, plan(30))).toEqual([]);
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

  // Ours: usable fuel of 110 − 3.4, 224.6 − 1.2 and 146.8 − 4.4 lb. Summed
  // tank by tank, as their loads are, it is 472.4; a ramp fuel of
  // 3.9 + 468.50000000000006 is an ulp more and can't be loaded.
  it("sums the tanks' usable fuel as their fuel loads sum", () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        { id: 'a', arm: 40, capacity: 110, unusableFuel: 3.4 },
        { id: 'b', arm: 41, capacity: 224.6, unusableFuel: 1.2 },
        { id: 'c', arm: 42, capacity: 146.8, unusableFuel: 4.4 },
      ],
    };

    expect(
      findFuelPlanProblems(profile, {
        startAndTaxiFuel: 3.9,
        takeoffFuel: 468.50000000000006,
        reserveFuel: 55.3,
      }),
    ).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 472.40000000000003,
        usableCapacity: 472.4,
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

describe('findFuelPlanProblems with destination alternates', () => {
  it('finds an alternate whose fuel is more than the reserve fuel', () => {
    // FAA p. 6-3 leaves 72 lb at landing.
    expect(
      findFuelPlanProblems(twin, faaPlan, {
        alternates: [
          { alternateFuel: 72 },
          { alternateFuel: 72.5 },
          { alternateFuel: 30, aerodromeMaxLandingWeight: 3000 },
        ],
      }),
    ).toEqual([
      {
        code: 'alternateFuelOverReserveFuel',
        alternateIndex: 1,
        alternateFuel: 72.5,
        reserveFuel: 72,
      },
    ]);
  });

  it("reads the alternates from the options, never from the loading's", () => {
    expect(
      findFuelPlanProblems(twin, faaPlan, {
        loading: { ...fig66, alternates: [{ alternateFuel: 100 }] },
      }),
    ).toEqual([]);
  });

  it('checks the alternates only when the plan has no other problem', () => {
    expect(
      findFuelPlanProblems(
        twin,
        { startAndTaxiFuel: 24, tripFuel: 210, reserveFuel: 400 },
        { alternates: [{ alternateFuel: 500 }] },
      ),
    ).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 634,
        usableCapacity: 600,
      },
    ]);
  });

  it('checks the alternates when only the loading has a problem', () => {
    // FAA-H-8083-1B, p. 9-10: 54,000 lb of takeoff fuel and 40,000 lb burned
    // en route leave 14,000 lb. Ours: the tank, the arms and the envelope.
    const jet: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 100500,
      basicEmptyArm: 580,
      maxRampWeight: 185000,
      maxTakeoffWeight: 184200,
      maxLandingWeight: 142000,
      maxZeroFuelWeight: 138000,
      stations: [{ type: 'cargo', id: 'cargo', arm: 580 }],
      fuelTanks: [{ id: 'main', arm: 580, capacity: 70000, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'transport',
          forwardLimits: [{ weight: 184200, arm: 560 }],
          aftLimits: [{ weight: 184200, arm: 600 }],
        },
      ],
    };
    const plan = { startAndTaxiFuel: 0, takeoffFuel: 54000, tripFuel: 40000 };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: 50000, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 40000,
    };
    expect(
      findFuelPlanProblems(jet, plan, {
        loading,
        alternates: [{ alternateFuel: 15000 }],
      }),
    ).toEqual([
      { code: 'loadingFuelBelowPlan', loadingFuel: 50000, rampFuel: 54000 },
      {
        code: 'alternateFuelOverReserveFuel',
        alternateIndex: 0,
        alternateFuel: 15000,
        reserveFuel: 14000,
      },
    ]);
  });

  it("checks the alternates when the loading's ballast fuel takes the room", () => {
    // 195 lb of reserve fuel; the ballast fuel leaves the tanks 300 lb.
    const plan = { startAndTaxiFuel: 10, takeoffFuel: 295, tripFuel: 100 };
    expect(
      findFuelPlanProblems(ballastTanks, plan, {
        loading: withBallastFuel,
        alternates: [{ alternateFuel: 190 }, { alternateFuel: 200 }],
      }),
    ).toEqual([
      {
        code: 'rampFuelOverUsableCapacity',
        rampFuel: 305,
        usableCapacity: 300,
      },
      { code: 'loadingFuelBelowPlan', loadingFuel: 200, rampFuel: 305 },
      {
        code: 'alternateFuelOverReserveFuel',
        alternateIndex: 1,
        alternateFuel: 200,
        reserveFuel: 195,
      },
    ]);
  });

  // Ours: one tank, or three in one group, and plans in hundredths of a pound
  // whose alternate fuel is often the reserve fuel itself, where the fuel
  // left at landing can be a unit in the last place either side of it.
  it('agrees with the loading findLoadingFuel gives on 8,000 random plans', () => {
    const threeTanks: AircraftProfile = {
      ...twoTanks,
      maxRampWeight: 9000,
      maxTakeoffWeight: 9000,
      maxLandingWeight: 9000,
      fuelTanks: [
        { id: 'a', arm: 40, capacity: 417.3, unusableFuel: 0 },
        { id: 'b', arm: 41, capacity: 523.9, unusableFuel: 0 },
        { id: 'c', arm: 42, capacity: 2031.7, unusableFuel: 0 },
      ],
    };
    const oneTank: AircraftProfile = {
      ...threeTanks,
      fuelTanks: [{ id: 'main', arm: 40, capacity: 3000, unusableFuel: 0 }],
    };
    let seed = 20261214;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const hundredths = (max: number) => Math.round(random() * max * 100) / 100;

    let problems = 0;
    for (let index = 0; index < 8000; index += 1) {
      const profile = index % 2 === 0 ? oneTank : threeTanks;
      const plan = {
        startAndTaxiFuel: hundredths(300),
        tripFuel: hundredths(1500),
        reserveFuel: hundredths(600),
      };
      const alternateFuel =
        random() < 0.5
          ? resolveFuelPlan(plan).reserveFuel
          : hundredths(plan.reserveFuel * 2);
      const alternates = [{ alternateFuel }];
      const isPlanProblem =
        findFuelPlanProblems(profile, plan, { alternates }).length > 0;
      const loading: Loading = {
        installedEquipmentIds: [],
        loads: [],
        ...findLoadingFuel(profile, plan),
        alternates,
      };
      const isLoadingProblem = (() => {
        try {
          findLoadingPhases(profile, loading);
          return false;
        } catch (error) {
          expect(error).toEqual(
            new RangeError(
              'Fuel used: alternateFuelOverRemainingFuel in alternate 0',
            ),
          );
          return true;
        }
      })();
      expect(isPlanProblem).toBe(isLoadingProblem);
      problems += isPlanProblem ? 1 : 0;
    }
    expect(problems).toBeGreaterThan(1000);
  });
});
