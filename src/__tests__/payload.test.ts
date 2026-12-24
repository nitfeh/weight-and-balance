import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CargoHookLimit,
  type FuelPlan,
  type Load,
  type Loading,
  type MaxLandingWeightLine,
  type MaximumPayloadOptions,
  type RemainingPayloadLimit,
  type Violation,
  findLoadingFuel,
  findLoadingFuelPlan,
  findLoadingPhases,
  findMaxLandingWeightOnLine,
  findMaximumPayload,
  findRemainingPayload,
  findViolations,
} from '@/weight-and-balance.js';

const weightCodes = new Set<Violation['code']>([
  'overMaxWeight',
  'overMaxExternalLoadGrossWeight',
  'aboveEnvelope',
  'aboveLateralEnvelope',
]);

/** The weight violations of a loading in one category, CG and station limits left out. */
const findWeightViolations = (
  profile: AircraftProfile,
  loading: Loading,
  category: string,
) =>
  findViolations(
    profile,
    findLoadingPhases(profile, loading),
    loading.loads,
  ).filter(
    (violation) =>
      weightCodes.has(violation.code) &&
      (!('category' in violation) || violation.category === category),
  );

// FAA-H-8083-1B, p. 9-10: BOW 100,500 lb, maximum zero fuel weight 138,000,
// maximum landing weight 142,000, maximum takeoff weight 184,200. The example
// gives only BOW, so it is all basic empty weight here. Ours: the 185,000 lb
// ramp limit, the arms (everything at +580), the cargo station, the 70,000 lb
// tank and the envelope, which tops out at maximum takeoff weight.
const faa910: AircraftProfile = {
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
      forwardLimits: [
        { weight: 100000, arm: 560 },
        { weight: 184200, arm: 560 },
      ],
      aftLimits: [
        { weight: 100000, arm: 600 },
        { weight: 184200, arm: 600 },
      ],
    },
  ],
};

const planFor = (fuelPlan: FuelPlan): MaximumPayloadOptions => ({
  installedEquipmentIds: [],
  fuelPlan,
  category: 'transport',
});

/** The loading of a payload as one cargo load, with the plan's fuel. */
const loadingWith = (
  profile: AircraftProfile,
  stationId: string,
  payload: number,
  fuelPlan: FuelPlan,
): Loading => ({
  installedEquipmentIds: [],
  loads: [{ stationId, kind: 'object', weight: payload }],
  ...findLoadingFuel(profile, fuelPlan),
});

const limitsOf = (
  limits: readonly {
    limit: string;
    phase: string;
    payload: number;
    isLimiting: boolean;
  }[],
) =>
  limits.map(({ limit, phase, payload, isLimiting }) => [
    limit,
    phase,
    payload,
    isLimiting,
  ]);

const roomsOf = (limits: readonly (RemainingPayloadLimit | CargoHookLimit)[]) =>
  limits.map((limit) => [
    limit.limit,
    'phase' in limit ? limit.phase : limit.stationId,
    limit.remaining,
    limit.isLimiting,
  ]);

describe('findMaximumPayload', () => {
  // "Fuel tank load" is the fuel aboard at takeoff and "Estimated fuel burn en
  // route" the trip fuel: 14,000 lb is left at landing.
  const faaPlan: FuelPlan = {
    startAndTaxiFuel: 0,
    takeoffFuel: 54000,
    tripFuel: 40000,
  };

  it('finds the 27,500 lb of FAA Figs. 9-30 to 9-32, limited by maximum landing weight', () => {
    const result = findMaximumPayload(faa910, planFor(faaPlan));

    expect(result.payload).toBe(27500);
    // Fig. 9-31's zero fuel weight and Fig. 9-30's takeoff weight.
    expect(result.phaseWeights).toEqual({
      zeroFuel: 128000,
      ramp: 182000,
      takeoff: 182000,
      landing: 142000,
    });
    expect(result.limits).toEqual([
      {
        limit: 'maxZeroFuelWeight',
        phase: 'zeroFuel',
        maxWeight: 138000,
        payload: 37500,
        isLimiting: false,
      },
      {
        limit: 'maxRampWeight',
        phase: 'ramp',
        maxWeight: 185000,
        payload: 30500,
        isLimiting: false,
      },
      {
        limit: 'maxTakeoffWeight',
        phase: 'takeoff',
        maxWeight: 184200,
        payload: 29700,
        isLimiting: false,
      },
      {
        limit: 'envelopeMaxWeight',
        phase: 'takeoff',
        envelopeIndex: 0,
        maxWeight: 184200,
        payload: 29700,
        isLimiting: false,
      },
      {
        limit: 'maxLandingWeight',
        phase: 'landing',
        maxWeight: 142000,
        payload: 27500,
        isLimiting: true,
      },
      {
        limit: 'envelopeMaxWeight',
        phase: 'landing',
        envelopeIndex: 0,
        maxWeight: 184200,
        payload: 69700,
        isLimiting: false,
      },
    ]);
  });

  it('gives each envelope top the place of its envelope', () => {
    const { limits } = findMaximumPayload(faa910, planFor(faaPlan));

    expect(
      limits.flatMap((limit) =>
        limit.limit === 'envelopeMaxWeight'
          ? [[limit.phase, faa910.cgEnvelopes[limit.envelopeIndex]?.category]]
          : [],
      ),
    ).toEqual([
      ['takeoff', 'transport'],
      ['landing', 'transport'],
    ]);
  });

  // Ours: the handbook's "If it is not, the maximum limit must be used" (p. 9-10).
  it('uses maximum zero fuel weight when the trip allows more', () => {
    const result = findMaximumPayload(
      faa910,
      planFor({ startAndTaxiFuel: 0, takeoffFuel: 30000, tripFuel: 28000 }),
    );

    expect(result.payload).toBe(37500);
    expect(result.phaseWeights).toEqual({
      zeroFuel: 138000,
      ramp: 168000,
      takeoff: 168000,
      landing: 140000,
    });
    expect(limitsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 37500, true],
      ['maxRampWeight', 'ramp', 54500, false],
      ['maxTakeoffWeight', 'takeoff', 53700, false],
      ['envelopeMaxWeight', 'takeoff', 53700, false],
      ['maxLandingWeight', 'landing', 39500, false],
      ['envelopeMaxWeight', 'landing', 81700, false],
    ]);
  });

  // Ours: with 1,000 lb of taxi fuel, the handbook's two lines give 23,700 lb,
  // whose ramp weight is 200 lb over the ramp limit.
  it('counts the ramp limit with start and taxi fuel', () => {
    const plan = {
      startAndTaxiFuel: 1000,
      takeoffFuel: 60000,
      tripFuel: 50000,
    };
    const result = findMaximumPayload(faa910, {
      installedEquipmentIds: [],
      fuelPlan: plan,
      category: 'transport',
    });

    expect(result.payload).toBe(23500);
    expect(result.phaseWeights).toEqual({
      zeroFuel: 124000,
      ramp: 185000,
      takeoff: 184000,
      landing: 134000,
    });
    expect(limitsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 37500, false],
      ['maxRampWeight', 'ramp', 23500, true],
      ['maxTakeoffWeight', 'takeoff', 23700, false],
      ['envelopeMaxWeight', 'takeoff', 23700, false],
      ['maxLandingWeight', 'landing', 31500, false],
      ['envelopeMaxWeight', 'landing', 73700, false],
    ]);
    expect(
      findWeightViolations(
        faa910,
        loadingWith(faa910, 'cargo', 23700, plan),
        'transport',
      ),
    ).toEqual([
      {
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'ramp',
        limit: 185000,
        actual: 185200,
        excess: 200,
      },
    ]);
  });

  // Ours: without a maximum zero fuel weight there is no zero-fuel limit, and
  // three limits allow the same payload.
  it('marks every limit that allows the least, with no zero-fuel limit', () => {
    const { maxZeroFuelWeight: _, ...noZeroFuel } = faa910;
    const result = findMaximumPayload(
      noZeroFuel,
      planFor({ startAndTaxiFuel: 0, takeoffFuel: 42200, tripFuel: 42200 }),
    );

    expect(result.payload).toBe(41500);
    expect(result.phaseWeights).toEqual({
      zeroFuel: 142000,
      ramp: 184200,
      takeoff: 184200,
      landing: 142000,
    });
    expect(limitsOf(result.limits)).toEqual([
      ['maxRampWeight', 'ramp', 42300, false],
      ['maxTakeoffWeight', 'takeoff', 41500, true],
      ['envelopeMaxWeight', 'takeoff', 41500, true],
      ['maxLandingWeight', 'landing', 41500, true],
      ['envelopeMaxWeight', 'landing', 83700, false],
    ]);
  });

  // Ours: 50,000 lb left at landing puts the landing 8,500 lb over with no
  // payload. The weights are those with no payload.
  it('gives a negative payload and the weights with none aboard when the fuel is too heavy', () => {
    const result = findMaximumPayload(
      faa910,
      planFor({ startAndTaxiFuel: 0, takeoffFuel: 70000, tripFuel: 20000 }),
    );

    expect(result.payload).toBe(-8500);
    expect(result.phaseWeights).toEqual({
      zeroFuel: 100500,
      ramp: 170500,
      takeoff: 170500,
      landing: 150500,
    });
    expect(limitsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 37500, false],
      ['maxRampWeight', 'ramp', 14500, false],
      ['maxTakeoffWeight', 'takeoff', 13700, false],
      ['envelopeMaxWeight', 'takeoff', 13700, false],
      ['maxLandingWeight', 'landing', -8500, true],
      ['envelopeMaxWeight', 'landing', 33700, false],
    ]);
  });

  it.each([
    [{ startAndTaxiFuel: 0, takeoffFuel: 54000, tripFuel: 40000 }, 27500],
    [{ startAndTaxiFuel: 0, takeoffFuel: 30000, tripFuel: 28000 }, 37500],
    [{ startAndTaxiFuel: 1000, takeoffFuel: 60000, tripFuel: 50000 }, 23500],
  ])(
    'loads %o with its payload within every weight limit, and 1 lb more over one',
    (plan, payload) => {
      expect(
        findWeightViolations(
          faa910,
          loadingWith(faa910, 'cargo', payload, plan),
          'transport',
        ),
      ).toEqual([]);
      expect(
        findWeightViolations(
          faa910,
          loadingWith(faa910, 'cargo', payload + 1, plan),
          'transport',
        ),
      ).toHaveLength(1);
    },
  );

  describe("a category's envelope top", () => {
    // FAA-H-8083-1B, Fig. 5-1 (p. 5-2), as in the violations test, with a
    // utility envelope of ours that tops out at 2,500 lb.
    const fig51: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1874,
      basicEmptyArm: 36.1,
      maxRampWeight: 3100,
      maxTakeoffWeight: 3100,
      maxLandingWeight: 2950,
      stations: [
        { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
        { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
      ],
      fuelTanks: [
        { id: 'left', arm: 46.6, capacity: 276, unusableFuel: 12 },
        { id: 'right', arm: 46.6, capacity: 276, unusableFuel: 12 },
      ],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2250, arm: 33.0 },
            { weight: 3100, arm: 40.9 },
          ],
          aftLimits: [
            { weight: 2250, arm: 46.0 },
            { weight: 3100, arm: 46.0 },
          ],
        },
        {
          category: 'utility',
          forwardLimits: [
            { weight: 2250, arm: 33.0 },
            { weight: 2500, arm: 35.0 },
          ],
          aftLimits: [
            { weight: 2250, arm: 46.0 },
            { weight: 2500, arm: 46.0 },
          ],
        },
      ],
    };
    const plan = { startAndTaxiFuel: 10, takeoffFuel: 300, tripFuel: 200 };

    it('limits a utility flight to its envelope top at takeoff', () => {
      const result = findMaximumPayload(fig51, {
        installedEquipmentIds: [],
        fuelPlan: plan,
        category: 'utility',
      });

      expect(result.payload).toBe(326);
      expect(result.phaseWeights).toEqual({
        zeroFuel: 2200,
        ramp: 2510,
        takeoff: 2500,
        landing: 2300,
      });
      expect(result.limits).toEqual([
        {
          limit: 'maxRampWeight',
          phase: 'ramp',
          maxWeight: 3100,
          payload: 916,
          isLimiting: false,
        },
        {
          limit: 'maxTakeoffWeight',
          phase: 'takeoff',
          maxWeight: 3100,
          payload: 926,
          isLimiting: false,
        },
        {
          limit: 'envelopeMaxWeight',
          phase: 'takeoff',
          envelopeIndex: 1,
          maxWeight: 2500,
          payload: 326,
          isLimiting: true,
        },
        {
          limit: 'maxLandingWeight',
          phase: 'landing',
          maxWeight: 2950,
          payload: 976,
          isLimiting: false,
        },
        {
          limit: 'envelopeMaxWeight',
          phase: 'landing',
          envelopeIndex: 1,
          maxWeight: 2500,
          payload: 526,
          isLimiting: false,
        },
      ]);
      expect(
        findWeightViolations(
          fig51,
          loadingWith(fig51, 'front', 326, plan),
          'utility',
        ),
      ).toEqual([]);
      expect(
        findWeightViolations(
          fig51,
          loadingWith(fig51, 'front', 327, plan),
          'utility',
        ).map(({ code }) => code),
      ).toEqual(['aboveEnvelope']);
    });

    it('leaves the utility envelope out of a normal flight', () => {
      const result = findMaximumPayload(fig51, {
        installedEquipmentIds: [],
        fuelPlan: plan,
        category: 'normal',
      });

      expect(result.payload).toBe(916);
      expect(result.phaseWeights).toEqual({
        zeroFuel: 2790,
        ramp: 3100,
        takeoff: 3090,
        landing: 2890,
      });
      expect(limitsOf(result.limits)).toEqual([
        ['maxRampWeight', 'ramp', 916, true],
        ['maxTakeoffWeight', 'takeoff', 926, false],
        ['envelopeMaxWeight', 'takeoff', 926, false],
        ['maxLandingWeight', 'landing', 976, false],
        ['envelopeMaxWeight', 'landing', 1126, false],
      ]);
    });
  });

  describe('weights that are not whole numbers', () => {
    // Ours, in kg: everything at +5.8 m, the limits far from binding but the
    // landing's.
    const metric: AircraftProfile = {
      weightUnit: 'kg',
      lengthUnit: 'm',
      basicEmptyWeight: 43660.3,
      basicEmptyArm: 5.8,
      maxRampWeight: 80500,
      maxTakeoffWeight: 80000,
      maxLandingWeight: 63421.6,
      stations: [{ type: 'cargo', id: 'cargo', arm: 5.8 }],
      fuelTanks: [{ id: 'main', arm: 5.8, capacity: 12000, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 80000, arm: 5.6 }],
          aftLimits: [{ weight: 80000, arm: 6 }],
        },
      ],
    };
    const plan = {
      startAndTaxiFuel: 176.7,
      takeoffFuel: 9814.8,
      tripFuel: 6866.2,
    };

    it('gives the difference of the limits, not rounded', () => {
      const { payload, limits } = findMaximumPayload(metric, {
        installedEquipmentIds: [],
        fuelPlan: plan,
        category: 'normal',
      });

      expect(payload).toBeCloseTo(16812.7, 9);
      expect(limits.filter(({ isLimiting }) => isLimiting)).toHaveLength(1);
      expect(limits.find(({ isLimiting }) => isLimiting)?.limit).toBe(
        'maxLandingWeight',
      );

      const shown = Math.floor(payload * 10) / 10;
      expect(shown).toBe(16812.6);
      expect(
        findWeightViolations(
          metric,
          loadingWith(metric, 'cargo', shown, plan),
          'normal',
        ),
      ).toEqual([]);
      expect(
        findWeightViolations(
          metric,
          loadingWith(metric, 'cargo', shown + 0.2, plan),
          'normal',
        ),
      ).toMatchObject([{ code: 'overMaxWeight', phase: 'landing' }]);
    });
  });

  it('subtracts installed equipment and fixed station weights with the basic operating weight', () => {
    const withCrew: AircraftProfile = {
      ...faa910,
      basicEmptyWeight: 99000,
      stations: [
        ...faa910.stations,
        { type: 'seat', id: 'crew', arm: 300, fixedWeight: 1000 },
      ],
      optionalEquipment: [
        { id: 'galley', weight: 500, arm: 400, inBasicEmptyWeight: false },
      ],
    };

    expect(
      findMaximumPayload(withCrew, {
        installedEquipmentIds: ['galley'],
        fuelPlan: { startAndTaxiFuel: 0, takeoffFuel: 54000, tripFuel: 40000 },
        category: 'transport',
      }).payload,
    ).toBe(27500);
  });

  // Ours: 60 lb of oil loaded at an aircraft item, as on a profile whose
  // empty weight leaves the oil out. It is in the zero fuel weight but not in
  // the payload.
  describe('oil loaded at an aircraft item', () => {
    const withOil: AircraftProfile = {
      ...faa910,
      stations: [
        ...faa910.stations,
        { type: 'aircraftItem', id: 'oil', arm: 580, contents: 'oil' },
        { type: 'aircraftItem', id: 'kit', arm: 580 },
      ],
    };
    const oil: Load = { stationId: 'oil', kind: 'object', weight: 60 };
    const withOilLoading = (cargo: number): Loading => {
      const loading = loadingWith(withOil, 'cargo', cargo, faaPlan);
      return { ...loading, loads: [...loading.loads, oil] };
    };

    it('counts it with the operating weight, so the payload and the room agree', () => {
      const result = findMaximumPayload(withOil, {
        ...planFor(faaPlan),
        aircraftItemLoads: [oil],
      });

      expect(result.payload).toBe(27440);
      expect(result.phaseWeights).toEqual({
        zeroFuel: 128000,
        ramp: 182000,
        takeoff: 182000,
        landing: 142000,
      });
      expect(
        findRemainingPayload(withOil, withOilLoading(27440), {
          category: 'transport',
        }),
      ).toMatchObject({ payload: 27440, remainingPayload: 0 });
      expect(
        findWeightViolations(withOil, withOilLoading(27440), 'transport'),
      ).toEqual([]);
      expect(
        findWeightViolations(withOil, withOilLoading(27441), 'transport'),
      ).toMatchObject([{ code: 'overMaxWeight', phase: 'landing', excess: 1 }]);
    });

    it.each([
      ['at a cargo station', 'cargo', /not at an aircraft item holding oil/],
      [
        'at an item holding no oil',
        'kit',
        /not at an aircraft item holding oil/,
      ],
      ['at an unknown station', 'ghost', /unknownStation/],
    ])('throws a RangeError for a load %s', (_, stationId, message) => {
      expect(() =>
        findMaximumPayload(withOil, {
          ...planFor(faaPlan),
          aircraftItemLoads: [{ stationId, kind: 'object', weight: 60 }],
        }),
      ).toThrow(message);
    });

    it('throws a RangeError for a load at an item whose oil is a fixed weight', () => {
      const fixedOil: AircraftProfile = {
        ...faa910,
        stations: [
          ...faa910.stations,
          {
            type: 'aircraftItem',
            id: 'oil',
            arm: 580,
            contents: 'oil',
            fixedWeight: 60,
          },
        ],
      };

      expect(() =>
        findMaximumPayload(fixedOil, {
          ...planFor(faaPlan),
          aircraftItemLoads: [oil],
        }),
      ).toThrow(/fixedWeightStation/);
    });
  });

  it('throws a RangeError for a category with no envelope', () => {
    expect(() =>
      findMaximumPayload(faa910, { ...planFor(faaPlan), category: 'normal' }),
    ).toThrow(/No envelope in category "normal"/);
  });

  it('throws a RangeError for an unknown equipment id', () => {
    expect(() =>
      findMaximumPayload(faa910, {
        ...planFor(faaPlan),
        installedEquipmentIds: ['ghost'],
      }),
    ).toThrow(RangeError);
  });

  it('throws a RangeError for trip fuel over the takeoff fuel', () => {
    expect(() =>
      findMaximumPayload(
        faa910,
        planFor({ startAndTaxiFuel: 0, takeoffFuel: 100, tripFuel: 200 }),
      ),
    ).toThrow(/tripFuelOverTakeoffFuel/);
  });

  it('throws a RangeError for more fuel than the tanks hold', () => {
    expect(() =>
      findMaximumPayload(
        faa910,
        planFor({ startAndTaxiFuel: 1000, takeoffFuel: 69500, tripFuel: 100 }),
      ),
    ).toThrow(/rampFuelOverUsableCapacity/);
  });

  // Ours: a loading's plan carries 1,000 lb of ballast fuel, aboard at every
  // phase, so each limit allows 1,000 lb less payload.
  it("counts a loading plan's ballast fuel at every phase", () => {
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: 55000, basis: 'usable' }],
      startAndTaxiFuel: 1000,
      fuelBurned: 40000,
      ballastFuel: [{ tankId: 'main', weight: 1000 }],
    };
    const plan = findLoadingFuelPlan(faa910, loading);
    expect(plan.ballastFuel).toBe(1000);
    const result = findMaximumPayload(faa910, {
      installedEquipmentIds: [],
      fuelPlan: plan,
      category: 'transport',
    });

    expect(result.payload).toBe(26500);
    expect(result.phaseWeights).toEqual({
      zeroFuel: 128000,
      ramp: 183000,
      takeoff: 182000,
      landing: 142000,
    });
    expect(limitsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 36500, false],
      ['maxRampWeight', 'ramp', 28500, false],
      ['maxTakeoffWeight', 'takeoff', 28700, false],
      ['envelopeMaxWeight', 'takeoff', 28700, false],
      ['maxLandingWeight', 'landing', 26500, true],
      ['envelopeMaxWeight', 'landing', 68700, false],
    ]);
    const withPayload = (weight: number): Loading => ({
      ...loading,
      loads: [{ stationId: 'cargo', kind: 'object', weight }],
    });
    expect(
      findWeightViolations(faa910, withPayload(26500), 'transport'),
    ).toEqual([]);
    expect(
      findWeightViolations(faa910, withPayload(26501), 'transport'),
    ).toMatchObject([{ code: 'overMaxWeight', phase: 'landing', excess: 1 }]);
  });

  // Ours: 65,000 lb of ramp fuel and 6,000 lb of ballast fuel are 1,000 lb
  // more than the 70,000 lb tank holds; 5,000 lb of ballast fuel fills it.
  // Ours: ramp fuel of 20,000 lb less 1,000 lb of start and taxi fuel is not
  // the 54,000 lb of takeoff fuel, which would understate the ramp weight.
  it('throws for a loading plan whose amounts disagree', () => {
    expect(() =>
      findMaximumPayload(faa910, {
        installedEquipmentIds: [],
        fuelPlan: {
          rampFuel: 20000,
          startAndTaxiFuel: 1000,
          takeoffFuel: 54000,
          tripFuel: 40000,
          reserveFuel: 14000,
        },
        category: 'transport',
      }),
    ).toThrow(/amountsDisagree/);
  });

  it("throws when a loading plan's ramp fuel and ballast fuel overfill the tanks", () => {
    const withBallastFuel = (ballastFuel: number): MaximumPayloadOptions => ({
      installedEquipmentIds: [],
      fuelPlan: {
        rampFuel: 65000,
        startAndTaxiFuel: 1000,
        takeoffFuel: 64000,
        tripFuel: 40000,
        reserveFuel: 24000,
        ballastFuel,
      },
      category: 'transport',
    });
    expect(() => findMaximumPayload(faa910, withBallastFuel(6000))).toThrow(
      /rampFuelOverUsableCapacity/,
    );
    expect(
      findMaximumPayload(faa910, withBallastFuel(5000)).phaseWeights.ramp,
    ).toBeLessThanOrEqual(185000);
  });
});

describe('findRemainingPayload', () => {
  const faaLoading = (cargo: number): Loading => ({
    installedEquipmentIds: [],
    loads: [{ stationId: 'cargo', kind: 'object', weight: cargo }],
    fuelLoads: [{ tankId: 'main', weight: 54000, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 40000,
  });

  it("has no room left with the FAA example's 27,500 lb aboard", () => {
    const result = findRemainingPayload(faa910, faaLoading(27500), {
      category: 'transport',
    });

    expect(result).toEqual({
      payload: 27500,
      remainingPayload: 0,
      limits: [
        {
          limit: 'maxZeroFuelWeight',
          phase: 'zeroFuel',
          maxWeight: 138000,
          remaining: 10000,
          isLimiting: false,
        },
        {
          limit: 'maxRampWeight',
          phase: 'ramp',
          maxWeight: 185000,
          remaining: 3000,
          isLimiting: false,
        },
        {
          limit: 'maxTakeoffWeight',
          phase: 'takeoff',
          maxWeight: 184200,
          remaining: 2200,
          isLimiting: false,
        },
        {
          limit: 'envelopeMaxWeight',
          phase: 'takeoff',
          envelopeIndex: 0,
          maxWeight: 184200,
          remaining: 2200,
          isLimiting: false,
        },
        {
          limit: 'maxLandingWeight',
          phase: 'landing',
          maxWeight: 142000,
          remaining: 0,
          isLimiting: true,
        },
        {
          limit: 'envelopeMaxWeight',
          phase: 'landing',
          envelopeIndex: 0,
          maxWeight: 184200,
          remaining: 42200,
          isLimiting: false,
        },
      ],
    });
    expect(
      findWeightViolations(faa910, faaLoading(27500), 'transport'),
    ).toEqual([]);
  });

  // Ours: 1,000 lb of ballast fuel is in the zero fuel weight, not payload.
  it('counts ballast fuel against the room, not as payload', () => {
    const loading: Loading = {
      ...faaLoading(27000),
      ballastFuel: [{ tankId: 'main', weight: 1000 }],
    };
    const result = findRemainingPayload(faa910, loading, {
      category: 'transport',
    });

    expect(result.payload).toBe(27000);
    expect(result.remainingPayload).toBe(-500);
    expect(roomsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 9500, false],
      ['maxRampWeight', 'ramp', 2500, false],
      ['maxTakeoffWeight', 'takeoff', 1700, false],
      ['envelopeMaxWeight', 'takeoff', 1700, false],
      ['maxLandingWeight', 'landing', -500, true],
      ['envelopeMaxWeight', 'landing', 41700, false],
    ]);
    expect(findWeightViolations(faa910, loading, 'transport')).toMatchObject([
      { code: 'overMaxWeight', phase: 'landing', excess: 500 },
    ]);
  });

  it('leaves oil and unusable fuel out of the payload', () => {
    const withItems: AircraftProfile = {
      ...faa910,
      stations: [
        ...faa910.stations,
        { type: 'aircraftItem', id: 'oil', arm: 580, contents: 'oil' },
        { type: 'aircraftItem', id: 'kit', arm: 580 },
      ],
    };
    const loading: Loading = {
      ...faaLoading(27000),
      loads: [
        ...faaLoading(27000).loads,
        { stationId: 'oil', kind: 'object', weight: 60 },
        { stationId: 'kit', kind: 'object', weight: 40 },
      ],
    };
    const result = findRemainingPayload(withItems, loading, {
      category: 'transport',
    });

    expect(result.payload).toBe(27040);
    expect(result.remainingPayload).toBe(400);
  });

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3) on Fig. 5-1's airplane: "properly loaded
  // for takeoff, but 77 pounds overweight for landing" (p. 5-2).
  describe('FAA Fig. 5-3', () => {
    const fig51: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1874,
      basicEmptyArm: 36.1,
      maxRampWeight: 3100,
      maxTakeoffWeight: 3100,
      maxLandingWeight: 2950,
      stations: [
        { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
        { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
        { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
        { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
      ],
      fuelTanks: [
        { id: 'left', arm: 46.6, capacity: 276, unusableFuel: 12 },
        { id: 'right', arm: 46.6, capacity: 276, unusableFuel: 12 },
      ],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2250, arm: 33.0 },
            { weight: 3100, arm: 40.9 },
          ],
          aftLimits: [
            { weight: 2250, arm: 46.0 },
            { weight: 3100, arm: 46.0 },
          ],
        },
      ],
    };
    const fig53 = (loads: readonly Load[] = []): Loading => ({
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 120 },
        { stationId: 'front', kind: 'person', weight: 180 },
        { stationId: 'rear', kind: 'person', weight: 175 },
        { stationId: 'baggage-a', kind: 'object', weight: 100 },
        { stationId: 'baggage-b', kind: 'object', weight: 50 },
        ...loads,
      ],
      fuelLoads: [
        { tankId: 'left', weight: 264, basis: 'usable' },
        { tankId: 'right', weight: 264, basis: 'usable' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    it('finds the loading 77 lb over for landing', () => {
      const result = findRemainingPayload(fig51, fig53(), {
        category: 'normal',
      });

      expect(result.payload).toBe(625);
      expect(result.remainingPayload).toBe(-77);
      expect(result.externalLoad).toBeUndefined();
      expect(roomsOf(result.limits)).toEqual([
        ['maxRampWeight', 'ramp', 73, false],
        ['maxTakeoffWeight', 'takeoff', 73, false],
        ['envelopeMaxWeight', 'takeoff', 73, false],
        ['maxLandingWeight', 'landing', -77, true],
        ['envelopeMaxWeight', 'landing', 73, false],
      ]);
    });

    it('is negative exactly when a weight check fails, in a seeded sweep', () => {
      let seed = 20261214;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      let over = 0;
      for (let index = 0; index < 300; index += 1) {
        const loading: Loading = {
          ...fig53([
            {
              stationId: 'rear',
              kind: 'person',
              weight: Math.round(random() * 3000) / 10,
            },
          ]),
          fuelLoads: [
            { tankId: 'left', weight: 50 + random() * 214, basis: 'usable' },
            { tankId: 'right', weight: 50 + random() * 214, basis: 'usable' },
          ],
          fuelBurned: random() * 100,
        };
        const { remainingPayload } = findRemainingPayload(fig51, loading, {
          category: 'normal',
        });

        expect(remainingPayload >= 0).toBe(
          findWeightViolations(fig51, loading, 'normal').length === 0,
        );
        over += remainingPayload < 0 ? 1 : 0;
      }
      expect(over).toBeGreaterThan(50);
      expect(over).toBeLessThan(250);
    });
  });

  // Ours, in kg: the metric profile of the planning test with 16,000 kg aboard.
  it('leaves room as a difference, not rounded', () => {
    const metric: AircraftProfile = {
      weightUnit: 'kg',
      lengthUnit: 'm',
      basicEmptyWeight: 43660.3,
      basicEmptyArm: 5.8,
      maxRampWeight: 80500,
      maxTakeoffWeight: 80000,
      maxLandingWeight: 63421.6,
      stations: [{ type: 'cargo', id: 'cargo', arm: 5.8 }],
      fuelTanks: [{ id: 'main', arm: 5.8, capacity: 12000, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 80000, arm: 5.6 }],
          aftLimits: [{ weight: 80000, arm: 6 }],
        },
      ],
    };
    const loading = (extra: number): Loading => ({
      installedEquipmentIds: [],
      loads: [
        { stationId: 'cargo', kind: 'object', weight: 16000 },
        { stationId: 'cargo', kind: 'object', weight: extra },
      ],
      fuelLoads: [{ tankId: 'main', weight: 9991.5, basis: 'usable' }],
      startAndTaxiFuel: 176.7,
      fuelBurned: 6866.2,
    });
    const { remainingPayload } = findRemainingPayload(metric, loading(0), {
      category: 'normal',
    });
    const shown = Math.floor(remainingPayload * 10) / 10;

    expect(remainingPayload).toBeCloseTo(812.7, 9);
    expect(shown).toBe(812.6);
    expect(findWeightViolations(metric, loading(shown), 'normal')).toEqual([]);
    expect(
      findWeightViolations(metric, loading(shown + 0.2), 'normal'),
    ).toHaveLength(1);
  });

  describe('a cargo hook', () => {
    // MD 500 RFM, CSP-HE/HS-1, as in the external-load test: 2,550 lb on the
    // landing gear, 3,000 lb rotorcraft-load combination, a hook rated 1,800
    // lb at 99.3 in (sec. 9-5, p. 9-6; Table 9-3, p. 9-10). Ours: the utility
    // envelopes to 2,200 lb, as in the external-load test.
    const md500: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1138,
      basicEmptyArm: 125965 / 1138,
      basicEmptyLateralArm: -0.5,
      maxRampWeight: 2550,
      maxTakeoffWeight: 2550,
      maxLandingWeight: 2550,
      maxExternalLoadGrossWeight: 3000,
      stations: [
        { type: 'seat', id: 'pilot', arm: 73.5, lateralArm: -13 },
        { type: 'seat', id: 'passengerFwdRh', arm: 73.5, lateralArm: 18.1 },
        { type: 'cargo', id: 'cargo', arm: 101.6, lateralArm: 2 },
        {
          type: 'cargoHook',
          id: 'hook',
          arm: 99.3,
          lateralArm: 0,
          maxWeight: 1800,
        },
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
        {
          category: 'utility',
          forwardLimits: [{ weight: 2200, arm: 100 }],
          aftLimits: [{ weight: 2200, arm: 103 }],
        },
      ],
      lateralEnvelopes: [
        {
          category: 'normal',
          leftLimits: [{ weight: 2550, lateralArm: -3 }],
          rightLimits: [{ weight: 2550, lateralArm: 3 }],
        },
        {
          category: 'utility',
          bands: [
            {
              maxWeight: 2200,
              leftLimits: [{ arm: 104, lateralArm: -2.5 }],
              rightLimits: [{ arm: 104, lateralArm: 2.5 }],
            },
          ],
        },
      ],
    };
    const withHook = (hookWeight: number, cargo = 400): Loading => ({
      installedEquipmentIds: [],
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 170 },
        { stationId: 'passengerFwdRh', kind: 'person', weight: 170 },
        { stationId: 'cargo', kind: 'object', weight: cargo },
        { stationId: 'hook', kind: 'object', weight: hookWeight },
      ],
      fuelLoads: [{ tankId: 'main', weight: 400, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    it('limits the room inside by the gross maximum with 600 lb on the hook', () => {
      const result = findRemainingPayload(md500, withHook(600), {
        category: 'normal',
      });

      expect(result.payload).toBe(1340);
      expect(result.remainingPayload).toBe(122);
      expect(roomsOf(result.limits)).toEqual([
        ['maxRampWeight', 'ramp', 272, false],
        ['maxTakeoffWeight', 'takeoff', 272, false],
        ['maxExternalLoadGrossWeight', 'takeoff', 122, true],
        ['maxLandingWeight', 'landing', 272, false],
        ['maxExternalLoadGrossWeight', 'landing', 122, true],
      ]);
      expect(result.externalLoad?.remaining).toBe(122);
      expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
        ['maxExternalLoadGrossWeight', 'takeoff', 122, true],
        ['maxExternalLoadGrossWeight', 'landing', 122, true],
        ['cargoHookMaxWeight', 'hook', 1200, false],
      ]);
    });

    it('leaves 722 lb for the hook with nothing on it, reaching 3,000 lb in all', () => {
      const result = findRemainingPayload(md500, withHook(0), {
        category: 'normal',
      });

      expect(result.payload).toBe(740);
      expect(result.remainingPayload).toBe(272);
      expect(roomsOf(result.limits)).toEqual([
        ['maxRampWeight', 'ramp', 272, true],
        ['maxTakeoffWeight', 'takeoff', 272, true],
        ['envelopeMaxWeight', 'takeoff', 272, true],
        ['lateralEnvelopeMaxWeight', 'takeoff', 272, true],
        ['maxLandingWeight', 'landing', 272, true],
        ['envelopeMaxWeight', 'landing', 272, true],
        ['lateralEnvelopeMaxWeight', 'landing', 272, true],
      ]);
      expect(result.externalLoad).toEqual({
        remaining: 722,
        limits: [
          {
            limit: 'maxExternalLoadGrossWeight',
            phase: 'takeoff',
            maxWeight: 3000,
            remaining: 722,
            isLimiting: true,
          },
          {
            limit: 'maxExternalLoadGrossWeight',
            phase: 'landing',
            maxWeight: 3000,
            remaining: 722,
            isLimiting: true,
          },
          {
            limit: 'cargoHookMaxWeight',
            stationId: 'hook',
            maxWeight: 1800,
            remaining: 1800,
            isLimiting: false,
          },
        ],
      });
      expect(findWeightViolations(md500, withHook(722), 'normal')).toEqual([]);
      expect(findWeightViolations(md500, withHook(723), 'normal')).toHaveLength(
        2,
      );
    });

    it("counts the whole weight with the hook load against an aerodrome's maximum weight", () => {
      // 2,878 lb in all with 600 lb on the hook, 378 lb over 2,500 lb.
      const loading = { ...withHook(600), aerodromeMaxLandingWeight: 2500 };
      const result = findRemainingPayload(md500, loading, {
        category: 'normal',
      });

      expect(result.remainingPayload).toBe(-378);
      expect(roomsOf(result.limits)).toEqual([
        ['maxRampWeight', 'ramp', 272, false],
        ['maxTakeoffWeight', 'takeoff', 272, false],
        ['maxExternalLoadGrossWeight', 'takeoff', 122, false],
        ['maxLandingWeight', 'landing', 272, false],
        ['aerodromeMaxWeight', 'landing', -378, true],
        ['maxExternalLoadGrossWeight', 'landing', 122, false],
      ]);
      expect(result.externalLoad?.remaining).toBe(-378);
      expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
        ['maxExternalLoadGrossWeight', 'takeoff', 122, false],
        ['aerodromeMaxWeight', 'landing', -378, true],
        ['maxExternalLoadGrossWeight', 'landing', 122, false],
        ['cargoHookMaxWeight', 'hook', 1200, false],
      ]);
      expect(
        findViolations(
          md500,
          findLoadingPhases(md500, loading),
          loading.loads,
        ).filter(({ code }) => code === 'overAerodromeMaxWeight'),
      ).toEqual([
        {
          code: 'overAerodromeMaxWeight',
          severity: 'error',
          phase: 'landing',
          limit: 2500,
          actual: 2878,
          excess: 378,
        },
      ]);
    });

    it("stops at the hook's rating", () => {
      const lowRating: AircraftProfile = {
        ...md500,
        stations: md500.stations.map((station) =>
          station.type === 'cargoHook'
            ? { ...station, maxWeight: 600 }
            : station,
        ),
      };
      const result = findRemainingPayload(lowRating, withHook(0), {
        category: 'normal',
      });

      expect(result.externalLoad?.remaining).toBe(600);
      expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
        ['maxExternalLoadGrossWeight', 'takeoff', 722, false],
        ['maxExternalLoadGrossWeight', 'landing', 722, false],
        ['cargoHookMaxWeight', 'hook', 600, true],
      ]);
    });

    describe('two hooks', () => {
      // Ours: a second hook at the same arm; ratings of 300 and 200 lb.
      const twoHooks: AircraftProfile = {
        ...md500,
        stations: [
          ...md500.stations.map((station) =>
            station.type === 'cargoHook'
              ? { ...station, maxWeight: 300 }
              : station,
          ),
          {
            type: 'cargoHook',
            id: 'hook2',
            arm: 99.3,
            lateralArm: 0,
            maxWeight: 200,
          },
        ],
      };

      it('adds what the ratings still allow', () => {
        const result = findRemainingPayload(twoHooks, withHook(50), {
          category: 'normal',
        });

        expect(result.externalLoad?.remaining).toBe(450);
        expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
          ['maxExternalLoadGrossWeight', 'takeoff', 672, false],
          ['maxExternalLoadGrossWeight', 'landing', 672, false],
          ['cargoHookMaxWeight', 'hook', 250, true],
          ['cargoHookMaxWeight', 'hook2', 200, true],
        ]);
      });

      it('gives how far a hook is over its rating', () => {
        const result = findRemainingPayload(twoHooks, withHook(350), {
          category: 'normal',
        });

        expect(result.externalLoad?.remaining).toBe(-50);
        expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
          ['maxExternalLoadGrossWeight', 'takeoff', 372, false],
          ['maxExternalLoadGrossWeight', 'landing', 372, false],
          ['cargoHookMaxWeight', 'hook', -50, true],
          ['cargoHookMaxWeight', 'hook2', 200, false],
        ]);
      });
    });

    // The utility envelopes top out below the 2,550 lb gear limit, so they
    // limit the whole weight with a hook load too.
    it("counts a lower category's envelope top against the hook", () => {
      const result = findRemainingPayload(md500, withHook(0, 0), {
        category: 'utility',
      });

      expect(result.remainingPayload).toBe(322);
      expect(roomsOf(result.limits)).toEqual([
        ['maxRampWeight', 'ramp', 672, false],
        ['maxTakeoffWeight', 'takeoff', 672, false],
        ['envelopeMaxWeight', 'takeoff', 322, true],
        ['lateralEnvelopeMaxWeight', 'takeoff', 322, true],
        ['maxLandingWeight', 'landing', 672, false],
        ['envelopeMaxWeight', 'landing', 322, true],
        ['lateralEnvelopeMaxWeight', 'landing', 322, true],
      ]);
      expect(result.externalLoad?.remaining).toBe(322);
      expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
        ['maxExternalLoadGrossWeight', 'takeoff', 1122, false],
        ['envelopeMaxWeight', 'takeoff', 322, true],
        ['lateralEnvelopeMaxWeight', 'takeoff', 322, true],
        ['maxExternalLoadGrossWeight', 'landing', 1122, false],
        ['envelopeMaxWeight', 'landing', 322, true],
        ['lateralEnvelopeMaxWeight', 'landing', 322, true],
        ['cargoHookMaxWeight', 'hook', 1800, false],
      ]);
      expect(findWeightViolations(md500, withHook(322, 0), 'utility')).toEqual(
        [],
      );
      expect(
        findWeightViolations(md500, withHook(323, 0), 'utility').map(
          ({ code }) => code,
        ),
      ).toEqual([
        'aboveEnvelope',
        'aboveLateralEnvelope',
        'aboveEnvelope',
        'aboveLateralEnvelope',
      ]);
    });

    // Ours: the MD 500 without its rotorcraft-load combination weight, so a
    // hook load counts against the 2,550 lb on the landing gear.
    describe('with no maximum external-load gross weight', () => {
      const { maxExternalLoadGrossWeight: _, ...onGear } = md500;

      it('leaves the hook the room on the landing gear', () => {
        const result = findRemainingPayload(onGear, withHook(0), {
          category: 'normal',
        });

        expect(result.remainingPayload).toBe(272);
        expect(result.externalLoad).toEqual({
          remaining: 272,
          limits: [
            {
              limit: 'cargoHookMaxWeight',
              stationId: 'hook',
              maxWeight: 1800,
              remaining: 1800,
              isLimiting: false,
            },
          ],
        });
        expect(findWeightViolations(onGear, withHook(272), 'normal')).toEqual(
          [],
        );
        expect(
          findWeightViolations(onGear, withHook(273), 'normal'),
        ).not.toEqual([]);
      });

      it("stops at the hook's rating", () => {
        const lowRating: AircraftProfile = {
          ...onGear,
          stations: onGear.stations.map((station) =>
            station.type === 'cargoHook'
              ? { ...station, maxWeight: 200 }
              : station,
          ),
        };
        const result = findRemainingPayload(lowRating, withHook(0), {
          category: 'normal',
        });

        expect(result.remainingPayload).toBe(272);
        expect(result.externalLoad?.remaining).toBe(200);
        expect(roomsOf(result.externalLoad?.limits ?? [])).toEqual([
          ['cargoHookMaxWeight', 'hook', 200, true],
        ]);
      });
    });

    it('throws a RangeError for a category with no envelope', () => {
      expect(() =>
        findRemainingPayload(md500, withHook(0), { category: 'acrobatic' }),
      ).toThrow(/No envelope in category "acrobatic"/);
    });
  });
});

describe('payload with destination alternates and aerodromes', () => {
  // FAA p. 9-10's plan, 14,000 lb of reserve fuel at landing. Ours: two
  // destination alternates, one 6,000 lb of fuel away and one 9,000 lb away
  // whose aerodrome allows 130,000 lb.
  const faaPlan: FuelPlan = {
    startAndTaxiFuel: 0,
    takeoffFuel: 54000,
    tripFuel: 40000,
  };
  const alternates = [
    { alternateFuel: 6000 },
    { alternateFuel: 9000, aerodromeMaxLandingWeight: 130000 },
  ];

  it("finds 24,500 lb, limited by the second alternate's aerodrome", () => {
    // 130,000 − (14,000 − 9,000) − 100,500 = 24,500 lb.
    const result = findMaximumPayload(faa910, {
      ...planFor(faaPlan),
      alternates,
    });

    expect(result.payload).toBe(24500);
    expect(result.phaseWeights).toEqual({
      zeroFuel: 125000,
      ramp: 179000,
      takeoff: 179000,
      landing: 139000,
    });
    expect(result.alternateLandingWeights).toEqual([133000, 130000]);
    expect(limitsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 37500, false],
      ['maxRampWeight', 'ramp', 30500, false],
      ['maxTakeoffWeight', 'takeoff', 29700, false],
      ['envelopeMaxWeight', 'takeoff', 29700, false],
      ['maxLandingWeight', 'landing', 27500, false],
      ['envelopeMaxWeight', 'landing', 69700, false],
      ['aerodromeMaxWeight', 'landing', 24500, true],
    ]);
    expect(result.limits.at(-1)).toMatchObject({ alternateIndex: 1 });
  });

  it('agrees with the loading checks at the payload and above it', () => {
    const loading = (payload: number): Loading => ({
      ...loadingWith(faa910, 'cargo', payload, faaPlan),
      alternates,
    });
    const violationsAt = (payload: number) =>
      findViolations(
        faa910,
        findLoadingPhases(faa910, loading(payload)),
        loading(payload).loads,
      );

    expect(violationsAt(24500)).toEqual([]);
    expect(violationsAt(27500)).toEqual([
      {
        code: 'overAerodromeMaxWeight',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 1,
        limit: 130000,
        actual: 133000,
        excess: 3000,
      },
    ]);
    const result = findRemainingPayload(faa910, loading(27500), {
      category: 'transport',
    });
    expect(result.remainingPayload).toBe(-3000);
    expect(result.limits.at(-1)).toEqual({
      limit: 'aerodromeMaxWeight',
      phase: 'landing',
      alternateIndex: 1,
      maxWeight: 130000,
      remaining: -3000,
      isLimiting: true,
    });
  });

  it("finds 25,500 lb at a destination allowing 140,000 lb, and checks the departure's", () => {
    const result = findMaximumPayload(faa910, {
      ...planFor(faaPlan),
      aerodromeMaxTakeoffWeight: 181000,
      aerodromeMaxLandingWeight: 140000,
    });

    expect(result.payload).toBe(25500);
    expect(result).not.toHaveProperty('alternateLandingWeights');
    expect(limitsOf(result.limits)).toEqual([
      ['maxZeroFuelWeight', 'zeroFuel', 37500, false],
      ['maxRampWeight', 'ramp', 30500, false],
      ['maxTakeoffWeight', 'takeoff', 29700, false],
      ['aerodromeMaxWeight', 'takeoff', 26500, false],
      ['envelopeMaxWeight', 'takeoff', 29700, false],
      ['maxLandingWeight', 'landing', 27500, false],
      ['aerodromeMaxWeight', 'landing', 25500, true],
      ['envelopeMaxWeight', 'landing', 69700, false],
    ]);
  });

  it('throws for alternate fuel more than the reserve fuel', () => {
    expect(() =>
      findMaximumPayload(faa910, {
        ...planFor(faaPlan),
        alternates: [{ alternateFuel: 15000 }],
      }),
    ).toThrow(new RangeError('Fuel plan: alternateFuelOverReserveFuel'));
  });

  it('accepts alternate fuel equal to the reserve fuel', () => {
    // The alternate lands with no fuel left: 128,000 lb at 27,500 lb aboard.
    const result = findMaximumPayload(faa910, {
      ...planFor(faaPlan),
      alternates: [{ alternateFuel: 14000 }],
    });
    expect(result.payload).toBe(27500);
    expect(result.alternateLandingWeights).toEqual([128000]);
  });
});

describe('payload with a maximum landing weight line', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10): the maximum landing weight runs from 3,210 lb at 141.4 in to
  // 3,400 lb at 142.7 in. From the SR20 excerpt (p. 2-9): seats at 143.5 and
  // 180 in, 130 lb of baggage at 208 in, fuel at 154.9 in. Ours: the empty
  // weight, the other maximums, the tank capacities, an aft tank at 175 in,
  // and an envelope that reaches 3,400 lb.
  const line: MaxLandingWeightLine = [
    { arm: 141.4, weight: 3210 },
    { arm: 142.7, weight: 3400 },
  ];
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2400,
    basicEmptyArm: 139,
    maxRampWeight: 3400,
    maxTakeoffWeight: 3400,
    maxLandingWeight: 3400,
    maxLandingWeightLine: line,
    stations: [
      { type: 'seatRow', id: 'front', arm: 143.5, seats: 2 },
      { type: 'seatRow', id: 'rear', arm: 180, seats: 2 },
      { type: 'cargo', id: 'baggage', arm: 208, maxWeight: 130 },
    ],
    fuelTanks: [
      { id: 'main', arm: 154.9, capacity: 552, unusableFuel: 12 },
      { id: 'aft', arm: 175, capacity: 60, unusableFuel: 0 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 2100, arm: 137.8 },
          { weight: 2700, arm: 138.5 },
          { weight: 3210, arm: 141.4 },
          { weight: 3400, arm: 142 },
        ],
        aftLimits: [
          { weight: 2100, arm: 148.1 },
          { weight: 3400, arm: 148.1 },
        ],
      },
    ],
  };
  const { maxLandingWeightLine: _, ...withoutLine } = profile;
  // Ours: two 215 lb people in front and 536 lb of fuel, 6 lb for start and
  // taxi and 60 lb en route. It lands at 3,300 lb at 141.85 in, under the
  // 3,400 lb maximum but over the line's 3,275.9 lb there.
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 215 },
      { stationId: 'front', kind: 'person', weight: 215 },
    ],
    fuelLoads: [{ tankId: 'main', weight: 536, basis: 'usable' }],
    startAndTaxiFuel: 6,
    fuelBurned: 60,
  };

  it('leaves the line out of the most payload a plan can carry', () => {
    const options: MaximumPayloadOptions = {
      installedEquipmentIds: [],
      fuelPlan: { startAndTaxiFuel: 6, takeoffFuel: 240, tripFuel: 60 },
      category: 'normal',
    };

    expect(findMaximumPayload(profile, options)).toEqual(
      findMaximumPayload(withoutLine, options),
    );
  });

  it('lists the room to the line at the landing, out of the remaining payload', () => {
    const phases = findLoadingPhases(profile, loading);
    const maxWeight = findMaxLandingWeightOnLine(line, phases.landing.arm);
    const remaining = findRemainingPayload(profile, loading, {
      category: 'normal',
    });
    const without = findRemainingPayload(withoutLine, loading, {
      category: 'normal',
    });

    expect(remaining.remainingPayload).toBe(34);
    expect(remaining.limits).toEqual([
      ...without.limits,
      {
        limit: 'maxLandingWeightLine',
        phase: 'landing',
        envelopeIndex: 0,
        maxWeight,
        remaining: maxWeight - 3300,
        isLimiting: false,
      },
    ]);
    expect(remaining.limits.at(-1)?.remaining).toBeLessThan(0);
  });

  it('lists the room to the line after each alternate aerodrome', () => {
    // Ours: the trip and taxi fuel from the main tank, then the aft tank's
    // 40 lb to the alternate, whose maximum landing weight is 3,300 lb.
    const toAlternate: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 220 },
        { stationId: 'front', kind: 'person', weight: 220 },
      ],
      fuelLoads: [
        { tankId: 'main', weight: 480, basis: 'usable' },
        { tankId: 'aft', weight: 40, basis: 'usable' },
      ],
      startAndTaxiFuel: 6,
      fuelBurned: 60,
      burnSequence: [
        { tankIds: ['main'], weight: 66 },
        { tankIds: ['aft'] },
        { tankIds: ['main'] },
      ],
      alternates: [{ alternateFuel: 40, aerodromeMaxLandingWeight: 3300 }],
    };
    const phases = findLoadingPhases(profile, toAlternate);
    const atAlternate = findMaxLandingWeightOnLine(
      line,
      phases.alternateLandings?.[0]?.arm ?? 0,
    );
    const { remainingPayload, limits } = findRemainingPayload(
      profile,
      toAlternate,
      { category: 'normal' },
    );

    expect(remainingPayload).toBe(40);
    expect(limits.slice(-2)).toEqual([
      {
        limit: 'aerodromeMaxWeight',
        phase: 'landing',
        alternateIndex: 0,
        maxWeight: 3300,
        remaining: 46,
        isLimiting: false,
      },
      {
        limit: 'maxLandingWeightLine',
        phase: 'landing',
        alternateIndex: 0,
        envelopeIndex: 0,
        maxWeight: atAlternate,
        remaining: atAlternate - 3254,
        isLimiting: false,
      },
    ]);
  });
});

describe('payload with no CG range', () => {
  // UK HADS data sheet HM16 (Tanarg 912 / iXess 15), issue 7: 250 kg
  // typical empty weight ((5)(f)), 450 kg maximum ((7)(A)), seats of 55-120
  // kg front and up to 120 kg rear, 240 kg in all ((7)(B)), the cockpit
  // weight including seats and baggage (Annex D(c)), front bags of 5 kg each
  // side and a 14 kg luggage box (Annex D(f)), and 65 litres of fuel as 47 kg
  // ((5)(h)). Its empty weight holds no unusable fuel, so none is in it here.
  // The arms are ours: a weight-shift-control aircraft has no CG range
  // (FAA-H-8083-1B p. 1-6).
  const trike: AircraftProfile = {
    aircraftCategory: 'weightShiftControl',
    weightUnit: 'kg',
    lengthUnit: 'mm',
    basicEmptyWeight: 250,
    basicEmptyArm: 0,
    maxRampWeight: 450,
    maxTakeoffWeight: 450,
    maxLandingWeight: 450,
    stations: [
      { type: 'seat', id: 'front', arm: 0, maxWeight: 120, minWeight: 55 },
      { type: 'seat', id: 'rear', arm: 0, maxWeight: 120 },
      { type: 'cargo', id: 'frontBagLeft', arm: 0, maxWeight: 5 },
      { type: 'cargo', id: 'frontBagRight', arm: 0, maxWeight: 5 },
      { type: 'cargo', id: 'luggageBox', arm: 0, maxWeight: 14 },
    ],
    combinedLimits: [
      {
        id: 'cockpit',
        stationIds: [
          'front',
          'rear',
          'frontBagLeft',
          'frontBagRight',
          'luggageBox',
        ],
        maxWeight: 240,
      },
    ],
    fuelTanks: [{ id: 'main', arm: 0, capacity: 47, unusableFuel: 0 }],
    cgEnvelopes: [],
  };

  const person = (stationId: string, weight: number) =>
    ({ stationId, kind: 'person', weight }) as const;
  const object = (stationId: string, weight: number) =>
    ({ stationId, kind: 'object', weight }) as const;
  const loadingOf = (loads: Loading['loads'], fuel: number): Loading => ({
    installedEquipmentIds: [],
    loads,
    fuelLoads: [{ tankId: 'main', weight: fuel, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  });
  // HADS (5)(g): 172 kg of crew and 22 litres, 16 kg, of fuel.
  const crewAndHourOfFuel = loadingOf(
    [person('front', 86), person('rear', 86)],
    16,
  );
  // Ours: the same data on an airplane, which has a CG range.
  const airplane: AircraftProfile = { ...trike, aircraftCategory: 'airplane' };
  const noRange = new RangeError(
    'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
  );
  const weightLimits = (remaining: number) =>
    (
      [
        ['maxRampWeight', 'ramp'],
        ['maxTakeoffWeight', 'takeoff'],
        ['maxLandingWeight', 'landing'],
      ] as const
    ).map(([limit, phase]) => ({
      limit,
      phase,
      maxWeight: 450,
      remaining,
      isLimiting: true,
    }));

  it('finds the room left under the maximum weight', () => {
    expect(findRemainingPayload(trike, crewAndHourOfFuel)).toEqual({
      payload: 172,
      remainingPayload: 12,
      limits: weightLimits(12),
    });
    // HADS (5)(h): an 86 kg pilot and full fuel.
    expect(
      findRemainingPayload(trike, loadingOf([person('front', 86)], 47))
        .remainingPayload,
    ).toBe(67);
  });

  // HADS (5)(i) and its footnote: at 262 kg empty, 172 kg of crew leaves
  // 16 kg for fuel.
  it('leaves the fuel of HADS loading (g) at the most empty weight', () => {
    const heavy = { ...trike, basicEmptyWeight: 262 };
    expect(
      findRemainingPayload(
        heavy,
        loadingOf([person('front', 86), person('rear', 86)], 0),
      ).remainingPayload,
    ).toBe(16);
    expect(
      findMaximumPayload(heavy, {
        installedEquipmentIds: [],
        fuelPlan: { startAndTaxiFuel: 0, takeoffFuel: 16, reserveFuel: 16 },
      }),
    ).toEqual({
      payload: 172,
      phaseWeights: { zeroFuel: 434, ramp: 450, takeoff: 450, landing: 450 },
      limits: weightLimits(172).map(({ remaining, ...limit }) => ({
        ...limit,
        payload: remaining,
      })),
    });
  });

  // An Ultramagic H-65 hot air balloon with a C-2 basket (flight manual
  // FM04US): 151 kg empty and 638 kg maximum (§5.2), two persons with two
  // cylinders (Appendix D), and an M-30 cylinder 20 kg empty and 50 kg full
  // (p. 6.23). The 86 kg pilot is ours, and so are the zero arms: a balloon
  // has no CG range (FAA-H-8083-1B p. 1-6).
  const balloon: AircraftProfile = {
    aircraftCategory: 'lighterThanAir',
    lighterThanAirClass: 'balloon',
    weightUnit: 'kg',
    lengthUnit: 'mm',
    basicEmptyWeight: 151,
    basicEmptyArm: 0,
    maxRampWeight: 638,
    maxTakeoffWeight: 638,
    maxLandingWeight: 638,
    stations: [
      { type: 'seatRow', id: 'basket', arm: 0, seats: 2 },
      { type: 'cargo', id: 'cylinders', arm: 0 },
    ],
    fuelTanks: [
      { id: 'cylinder1', arm: 0, capacity: 30, unusableFuel: 0 },
      { id: 'cylinder2', arm: 0, capacity: 30, unusableFuel: 0 },
    ],
    cgEnvelopes: [],
  };

  // The manual's 427 kg of lift is a maximum for this takeoff. Its 276 kg
  // payload holds the cylinders, their propane and the pilot; what is left
  // is 276 - 40 - 60 - 86 = 90 kg.
  it("finds a balloon's room under its lift for the day", () => {
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [
        person('basket', 86),
        object('cylinders', 20),
        object('cylinders', 20),
      ],
      fuelLoads: [
        { tankId: 'cylinder1', weight: 30, basis: 'total' },
        { tankId: 'cylinder2', weight: 30, basis: 'total' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 45,
      aerodromeMaxTakeoffWeight: 427,
    };
    expect(findRemainingPayload(balloon, loading)).toEqual({
      payload: 126,
      remainingPayload: 90,
      limits: [
        {
          limit: 'maxRampWeight',
          phase: 'ramp',
          maxWeight: 638,
          remaining: 301,
          isLimiting: false,
        },
        {
          limit: 'maxTakeoffWeight',
          phase: 'takeoff',
          maxWeight: 638,
          remaining: 301,
          isLimiting: false,
        },
        {
          limit: 'aerodromeMaxWeight',
          phase: 'takeoff',
          maxWeight: 427,
          remaining: 90,
          isLimiting: true,
        },
        {
          limit: 'maxLandingWeight',
          phase: 'landing',
          maxWeight: 638,
          remaining: 346,
          isLimiting: false,
        },
      ],
    });
    // The manual's 276 kg less the 60 kg of propane at takeoff: the
    // cylinders count as payload here.
    expect(
      findMaximumPayload(balloon, {
        installedEquipmentIds: [],
        fuelPlan: { startAndTaxiFuel: 0, takeoffFuel: 60, tripFuel: 45 },
        aerodromeMaxTakeoffWeight: 427,
      }).payload,
    ).toBe(216);
  });

  it('throws for a category, and for none on an aircraft that has a CG range', () => {
    expect(() =>
      findRemainingPayload(trike, crewAndHourOfFuel, { category: 'normal' }),
    ).toThrow(new RangeError('No envelope in category "normal"'));
    expect(() => findRemainingPayload(airplane, crewAndHourOfFuel)).toThrow(
      noRange,
    );
    expect(() =>
      findMaximumPayload(airplane, {
        installedEquipmentIds: [],
        fuelPlan: { startAndTaxiFuel: 0, takeoffFuel: 16, reserveFuel: 16 },
      }),
    ).toThrow(noRange);
  });
});
