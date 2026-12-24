import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type Loading,
  type MaxLandingWeightLine,
  type TemporaryBallastGoal,
  checkCgPath,
  checkFloorLoads,
  convertLateralMomentLimitsToArms,
  convertLoading,
  convertProfile,
  findAdverseLoadings,
  findBallastFuel,
  findCautions,
  findCgAfterWeightChange,
  findLoadingPhases,
  findPermanentBallast,
  findTemporaryBallast,
  findViolations,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 5-1 (p. 5-2): (+33.0) to (+46.0) at 2,250 lb or less,
// (+40.9) to (+46.0) at 3,100 lb.
const fig51: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 2250, arm: 33.0 },
    { weight: 3100, arm: 40.9 },
  ],
  aftLimits: [
    { weight: 2250, arm: 46.0 },
    { weight: 3100, arm: 46.0 },
  ],
};

// FAA-H-8083-1B, Fig. 7-6 (p. 7-6), as in the adverse-loading tests: the
// tanks' total capacity and the ramp limit are ours.
const fig76: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1876,
  basicEmptyArm: 36.14,
  maxRampWeight: 3100,
  maxTakeoffWeight: 3100,
  maxLandingWeight: 2950,
  stations: [
    { type: 'seatRow', id: 'front', arm: 34, seats: 2 },
    { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
    { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
    { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
  ],
  fuelTanks: [
    { id: 'left', arm: 48.2, capacity: 276, unusableFuel: 12 },
    { id: 'right', arm: 48.2, capacity: 276, unusableFuel: 12 },
  ],
  cgEnvelopes: [fig51],
  combinedLimits: [
    { id: 'baggage', stationIds: ['baggage-a', 'baggage-b'], maxWeight: 160 },
  ],
};

// FAA p. 7-8: an empty weight of 1,876 lb at +32.2, 0.8 in forward of the
// +33.0 forward limit, with the empty-weight CG range ours.
const fig713: AircraftProfile = {
  ...fig76,
  basicEmptyArm: 32.2,
  emptyWeightCgRange: { forwardArm: 33, aftArm: 36 },
};

const adverseLoading = { pilotStationId: 'front', metoHorsepower: 230 };

// Ours: two heavy front-seat occupants and full usable fuel, nose heavy at
// ramp (+38.0479 against +38.5207) and at takeoff (+38.0049 against +38.4092).
const noseHeavy: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'front', kind: 'person', weight: 220 },
    { stationId: 'front', kind: 'person', weight: 220 },
  ],
  fuelLoads: [
    { tankId: 'left', weight: 264, basis: 'usable' },
    { tankId: 'right', weight: 264, basis: 'usable' },
  ],
  startAndTaxiFuel: 12,
  fuelBurned: 300,
};

/** The goal as the engine checks it, written out on its own. */
function isWithinGoal(
  profile: AircraftProfile,
  loading: Loading,
  goal: TemporaryBallastGoal,
): boolean {
  try {
    const phases = findLoadingPhases(profile, loading);
    const counted = findViolations(profile, phases, loading.loads).filter(
      (violation) =>
        (goal === 'withinAllLimits' || violation.severity === 'error') &&
        (!('category' in violation) || violation.category === 'normal'),
    );
    return (
      counted.length === 0 &&
      checkCgPath(profile, loading, {
        toFuelExhausted: goal === 'withinAllLimits',
      })
        .filter(({ category }) => category === 'normal')
        .every(({ stretchesOutside, lateralStretchesOutside = [] }) =>
          [...stretchesOutside, ...lateralStretchesOutside].every(
            ({ toFuelUsed }) =>
              goal === 'withinFlightLimits' &&
              toFuelUsed <= loading.startAndTaxiFuel,
          ),
        )
    );
  } catch {
    return false;
  }
}

function withObject(
  loading: Loading,
  stationId: string,
  weight: number,
): Loading {
  return {
    ...loading,
    loads: [...loading.loads, { stationId, kind: 'object', weight }],
  };
}

/** Checks a minimum against the goal: it passes, a hair less fails, and no weight below it passes. */
function expectLeast(
  profile: AircraftProfile,
  loading: Loading,
  stationId: string,
  goal: TemporaryBallastGoal,
  weight: number,
): void {
  expect(
    isWithinGoal(profile, withObject(loading, stationId, weight), goal),
  ).toBe(true);
  if (weight === 0) {
    return;
  }
  expect(
    isWithinGoal(
      profile,
      withObject(loading, stationId, weight * (1 - 1e-9)),
      goal,
    ),
  ).toBe(false);
  for (let step = 0; step < 200; step += 1) {
    const below = (weight * step) / 200;
    expect(
      isWithinGoal(profile, withObject(loading, stationId, below), goal),
    ).toBe(false);
  }
}

describe('findPermanentBallast: FAA p. 7-8', () => {
  const result = findPermanentBallast(fig713, {
    installedEquipmentIds: [],
    arm: 228,
    category: 'normal',
    adverseLoading,
  });

  it('finds the 7.7 lb at station 228 that moves the empty-weight CG to +33.0', () => {
    // 1,876 × 0.8 ÷ 195 = 7.6964 lb, printed 7.7 lb.
    const range = result.emptyWeightCgRange;
    expect(range?.status).toBe('found');
    if (range?.status !== 'found') {
      return;
    }
    expect(range.minWeight).toBeCloseTo(1500.8 / 195, 12);
    expect(range.minWeight.toFixed(1)).toBe('7.7');
    expect(range.emptyWeight.weight).toBeCloseTo(1883.6964102564, 9);
    expect(range.emptyWeight.arm).toBeGreaterThanOrEqual(33);
    expect(range.emptyWeight.arm).toBeCloseTo(33, 12);
  });

  it('finds the most ballast before the empty-weight CG passes +36.0', () => {
    // 1,876 × 3.8 ÷ 192 = 37.1292 lb.
    const range = result.emptyWeightCgRange;
    expect(range?.status === 'found' && range.maxWeight).toBeCloseTo(
      (1876 * 3.8) / 192,
      10,
    );
  });

  it('gives the least weight its range check passes and no less', () => {
    const range = result.emptyWeightCgRange;
    if (range?.status !== 'found') {
      throw new Error('expected a range result');
    }
    const arm = (weight: number) =>
      findCgAfterWeightChange(1876, 32.2, weight, 228).arm;
    expect(arm(range.minWeight)).toBeGreaterThanOrEqual(33);
    expect(arm(range.minWeight * (1 - 1e-12))).toBeLessThan(33);
  });

  it('finds the same weight for the envelope, whose forward limit is +33.0 below 2,250 lb', () => {
    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (result.envelope.status !== 'adverseLoadingOutside') {
      return;
    }
    expect(result.envelope.weight).toBeCloseTo(1500.8 / 195, 12);
    expect(result.envelope.emptyWeight.arm).toBeCloseTo(33, 12);
  });

  it('runs the adverse-loading check on the ballasted empty weight (FAA p. 7-7)', () => {
    if (result.envelope.status !== 'adverseLoadingOutside') {
      throw new Error('expected an envelope result');
    }
    const [normal] = result.envelope.adverseLoadings.envelopes;
    expect(normal?.forward.check.status).toBe('within');
    expect(normal?.aft.check.status).toBe('within');
    expect(normal?.aft.weight).toBeCloseTo(3081.69641025641, 9);
    expect(normal?.aft.check.cgMargins?.aft).toBeCloseTo(2.1243018330896, 9);
  });

  it('calls the ballast outside for a legal loading the FAA rule leaves out', () => {
    // Ours: a front passenger and full fuel, 340 lb at +34 and 528 lb at
    // +48.2 on 1,883.70 lb at +33.0, make 2,751.70 lb at +36.04, 1.62 in
    // forward of the +37.66 limit at that weight.
    if (result.envelope.status !== 'adverseLoadingOutside') {
      throw new Error('expected an envelope result');
    }
    const [normal] = result.envelope.mostAdverseLoadings.envelopes;
    expect(result.envelope.mostAdverseLoadings.rule).toBe('everyCombination');
    expect(normal?.forward.loading.loads).toEqual([
      { stationId: 'front', kind: 'person', weight: 170 },
      { stationId: 'front', kind: 'person', weight: 170 },
    ]);
    expect(normal?.forward.weight).toBeCloseTo(2751.69641025641, 9);
    expect(normal?.forward.check.status).toBe('forwardOfLimit');
    expect(normal?.forward.check.cgMargins?.forward).toBeCloseTo(
      -1.6226645001150857,
      9,
    );
  });

  it('runs it on the basic empty weight with the ballast in it', () => {
    if (result.envelope.status !== 'adverseLoadingOutside') {
      throw new Error('expected an envelope result');
    }
    const weight = 1876 + result.envelope.weight;
    expect(result.envelope.adverseLoadings).toEqual(
      findAdverseLoadings(
        {
          ...fig713,
          basicEmptyWeight: weight,
          basicEmptyArm: (1876 * 32.2 + result.envelope.weight * 228) / weight,
        },
        adverseLoading,
      ),
    );
  });

  it('gives the empty weight without ballast', () => {
    expect(result.emptyWeight).toEqual({
      weight: 1876,
      moment: 1876 * 32.2,
      arm: 32.2,
    });
  });
});

describe('findPermanentBallast: other arms', () => {
  it('finds the range at +35 but no envelope, whose forward limit outruns the CG', () => {
    // 1,876 × 0.8 ÷ 2 = 750.4 lb takes the empty weight to 2,626.4 lb, where
    // the forward limit is +36.4986.
    const result = findPermanentBallast(fig713, {
      installedEquipmentIds: [],
      arm: 35,
      category: 'normal',
      adverseLoading,
    });
    expect(result.emptyWeightCgRange?.status).toBe('found');
    if (result.emptyWeightCgRange?.status === 'found') {
      expect(result.emptyWeightCgRange.minWeight).toBeCloseTo(750.4, 9);
      expect(result.emptyWeightCgRange.maxWeight).toBeUndefined();
    }
    expect(result.envelope).toEqual({ status: 'none' });
  });

  it('finds a range from 214.4 to 1,782.2 lb at +40, and the envelope at 214.4 lb with its forward adverse loading outside', () => {
    // The empty weight, 2,090.4 lb at +33.0, is on the forward limit; the
    // forward adverse loading, 2,545.4 lb at +33.82, is 1.93 in forward of
    // the +35.745 limit at its weight.
    const result = findPermanentBallast(fig713, {
      installedEquipmentIds: [],
      arm: 40,
      category: 'normal',
      adverseLoading,
    });
    const range = result.emptyWeightCgRange;
    expect(range?.status === 'found' && range.minWeight).toBeCloseTo(214.4, 9);
    expect(range?.status === 'found' && range.maxWeight).toBeCloseTo(1782.2, 9);
    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (result.envelope.status !== 'adverseLoadingOutside') {
      return;
    }
    expect(result.envelope.weight).toBeCloseTo(214.4, 9);
    const [normal] = result.envelope.adverseLoadings.envelopes;
    expect(normal?.forward.check.status).toBe('forwardOfLimit');
    expect(normal?.forward.weight).toBeCloseTo(2545.4, 9);
    expect(normal?.aft.check.status).toBe('within');
  });

  it('needs none when the empty-weight CG is already within', () => {
    const result = findPermanentBallast(
      { ...fig713, basicEmptyArm: 36 },
      {
        installedEquipmentIds: [],
        arm: 228,
        category: 'normal',
        adverseLoading,
      },
    );
    expect(result.emptyWeightCgRange).toMatchObject({
      status: 'found',
      minWeight: 0,
    });
    expect(result.envelope).toMatchObject({ status: 'found', weight: 0 });
  });

  it('finds none when the ballast sits forward of the CG it should move aft', () => {
    const result = findPermanentBallast(fig713, {
      installedEquipmentIds: [],
      arm: 20,
      category: 'normal',
      adverseLoading,
    });
    expect(result.emptyWeightCgRange).toEqual({ status: 'none' });
    expect(result.envelope).toEqual({ status: 'none' });
  });

  it('leaves the range out on a profile without one', () => {
    const result = findPermanentBallast(
      { ...fig76, basicEmptyArm: 32.2 },
      {
        installedEquipmentIds: [],
        arm: 228,
        category: 'normal',
        adverseLoading,
      },
    );
    expect(result.emptyWeightCgRange).toBeUndefined();
  });

  it('gives adverseLoadingOutside when the envelope ballast leaves an adverse loading outside', () => {
    // Ours: the aft limit moved to +43.8. 7.6964 lb at +228 brings the empty
    // weight to +33.0, but the aft adverse loading, 3,081.70 lb, is 0.0757 in
    // aft of +43.8, and more ballast at +228 only moves it further aft.
    const result = findPermanentBallast(
      {
        ...fig76,
        basicEmptyArm: 32.2,
        cgEnvelopes: [
          {
            ...fig51,
            aftLimits: [
              { weight: 2250, arm: 43.8 },
              { weight: 3100, arm: 43.8 },
            ],
          },
        ],
      },
      {
        installedEquipmentIds: [],
        arm: 228,
        category: 'normal',
        adverseLoading,
      },
    );
    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (result.envelope.status !== 'adverseLoadingOutside') {
      return;
    }
    expect(result.envelope.weight).toBeCloseTo(1500.8 / 195, 12);
    expect(result.envelope.emptyWeight.arm).toBeCloseTo(33, 12);
    const [normal] = result.envelope.adverseLoadings.envelopes;
    expect(normal?.forward.check.status).toBe('within');
    expect(normal?.aft.check.status).toBe('aftOfLimit');
    expect(normal?.aft.weight).toBeCloseTo(3081.69641025641, 9);
    expect(normal?.aft.check.cgMargins?.aft).toBeCloseTo(
      -0.07569816691039932,
      12,
    );
  });

  it('runs the adverse loadings with the optional equipment installed', () => {
    // Ours: a 20 lb radio at +60, not in basic empty weight, installed.
    const withRadio: AircraftProfile = {
      ...fig713,
      optionalEquipment: [
        { id: 'radio', weight: 20, arm: 60, inBasicEmptyWeight: false },
      ],
    };
    const result = findPermanentBallast(withRadio, {
      installedEquipmentIds: ['radio'],
      arm: 228,
      category: 'normal',
      adverseLoading,
    });
    if (!('adverseLoadings' in result.envelope)) {
      throw new Error('expected an envelope result');
    }
    const weight = 1896 + result.envelope.weight;
    expect(result.envelope.emptyWeight.weight).toBeCloseTo(weight, 12);
    const [normal] = result.envelope.adverseLoadings.envelopes;
    expect(normal?.forward.loading.installedEquipmentIds).toEqual(['radio']);
    expect(result.envelope.adverseLoadings).toEqual(
      findAdverseLoadings(
        {
          ...fig713,
          basicEmptyWeight: result.envelope.emptyWeight.weight,
          basicEmptyArm: result.envelope.emptyWeight.arm,
          optionalEquipment: [
            { id: 'radio', weight: 20, arm: 60, inBasicEmptyWeight: true },
          ],
        },
        adverseLoading,
      ),
    );
  });

  it('moves a lateral CG within the lateral envelope', () => {
    // Ours: 1,700 lb at +95 and 2.5 in right, ballast at +95 and 30 in left.
    // The right limit, straight in moment from -1,600 lb-in at 1,650 lb to
    // 3,600 lb-in at 2,060 lb, meets 4,250 - 30 b at b = 2,138,500 ÷ 17,500 =
    // 122.2 lb. The forward adverse loading, 2,162.2 lb at +90.13, is forward
    // of +92.
    const offCentre: AircraftProfile = {
      ...helicopter,
      basicEmptyWeight: 1700,
      basicEmptyArm: 95,
      basicEmptyLateralArm: 2.5,
    };
    const result = findPermanentBallast(offCentre, {
      installedEquipmentIds: [],
      arm: 95,
      lateralArm: -30,
      category: 'normal',
      adverseLoading: { pilotStationId: 'pilot', minimumFuel: 0 },
    });
    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (result.envelope.status === 'none') {
      return;
    }
    expect(result.envelope.weight).toBeCloseTo(122.2, 9);
    expect(result.envelope.emptyWeight.lateralArm).toBeCloseTo(
      (4250 - 30 * 122.2) / 1822.2,
      9,
    );
  });

  it('throws for an unknown category, and for no lateral arm on a profile with lateral data', () => {
    expect(() =>
      findPermanentBallast(fig713, {
        installedEquipmentIds: [],
        arm: 228,
        category: 'utility',
        adverseLoading,
      }),
    ).toThrow(RangeError);
    expect(() =>
      findPermanentBallast(helicopter, {
        installedEquipmentIds: [],
        arm: 64,
        category: 'normal',
        adverseLoading: { pilotStationId: 'pilot', minimumFuel: 0 },
      }),
    ).toThrow(RangeError);
  });
});

describe('findTemporaryBallast', () => {
  it.each([
    // Takeoff's forward limit; the ramp warning sets the second.
    ['baggage-b', 'withinFlightLimits', 22.422925093068443],
    ['baggage-b', 'withinAllLimits', 26.46901365301892],
    ['baggage-a', 'withinFlightLimits', 35.85055346644276],
    ['baggage-a', 'withinAllLimits', 42.48224491181054],
    ['rear', 'withinFlightLimits', 144.42607940382186],
    ['rear', 'withinAllLimits', 183.05837923563195],
  ] as const)(
    'finds the least ballast at %s for %s',
    (stationId, goal, expected) => {
      const result = findTemporaryBallast(
        fig76,
        noseHeavy,
        stationId,
        'normal',
        goal,
      );
      expect(result.status).toBe('found');
      if (result.status !== 'found') {
        return;
      }
      expect(result.weight).toBeCloseTo(expected, 9);
      expect(result.loading).toEqual(
        withObject(noseHeavy, stationId, result.weight),
      );
      expectLeast(fig76, noseHeavy, stationId, goal, result.weight);
    },
  );

  it('finds the same ballast in kilograms and millimetres', () => {
    const units = { weightUnit: 'kg', lengthUnit: 'mm' } as const;
    const result = findTemporaryBallast(
      convertProfile(fig76, units),
      convertLoading(
        fig76,
        noseHeavy,
        { weightUnit: 'lb', lengthUnit: 'in' },
        units,
      ),
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      22.422925093068443 * 0.45359237,
      9,
    );
  });

  it('needs more than the takeoff CG alone asks for', () => {
    // Fig. 7-13 at takeoff (2,832 lb at +38.0049, limit +38.4092, ballast at
    // +116) gives 14.756 lb, which leaves takeoff short of the limit the
    // heavier weight moves forward.
    const result = findTemporaryBallast(
      fig76,
      noseHeavy,
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'found' && result.weight).toBeGreaterThan(
      14.756226479177492,
    );
    expect(
      isWithinGoal(
        fig76,
        withObject(noseHeavy, 'baggage-b', 14.756226479177492),
        'withinFlightLimits',
      ),
    ).toBe(false);
  });

  it('returns the loading unchanged when it already meets the goal', () => {
    const light: Loading = { ...noseHeavy, loads: [] };
    const result = findTemporaryBallast(
      fig76,
      light,
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    // Up to baggage B's 60 lb maximum still meets it.
    expect(result).toEqual({
      status: 'found',
      weight: 0,
      maxWeight: 60,
      loading: light,
    });
    expect(result.status === 'found' && result.loading).toBe(light);
  });

  it('finds none past the station maximum, with the weight the CG alone needs', () => {
    // A curtailment of 2,000 lb-in on the forward limit asks for 62.04 lb at
    // baggage B, 2.04 lb over its 60 lb.
    const curtailed: AircraftProfile = {
      ...fig76,
      cgEnvelopes: [
        { ...fig51, curtailment: { forwardMoment: 2000, aftMoment: 0 } },
      ],
    };
    const result = findTemporaryBallast(
      curtailed,
      noseHeavy,
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('none');
    expect(result.status === 'none' && result.cgOnlyWeight).toBeCloseTo(
      62.03874224427318,
      9,
    );
  });

  it('finds none for two 250 lb occupants, whose ballast passes the 60 lb of baggage B', () => {
    const heavier: Loading = {
      ...noseHeavy,
      loads: [
        { stationId: 'front', kind: 'person', weight: 250 },
        { stationId: 'front', kind: 'person', weight: 250 },
      ],
    };
    const result = findTemporaryBallast(
      fig76,
      heavier,
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'none' && result.cgOnlyWeight).toBeCloseTo(
      60.946292149963355,
      9,
    );
  });

  it('solves limits straight in moment', () => {
    const momentProfile: AircraftProfile = {
      ...fig76,
      cgEnvelopes: [{ ...fig51, interpolation: 'moment' }],
    };
    const flight = findTemporaryBallast(
      momentProfile,
      noseHeavy,
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    const all = findTemporaryBallast(
      momentProfile,
      noseHeavy,
      'baggage-b',
      'normal',
      'withinAllLimits',
    );
    expect(flight.status === 'found' && flight.weight).toBeCloseTo(
      47.88137212331743,
      9,
    );
    expect(all.status === 'found' && all.weight).toBeCloseTo(
      50.895701259226996,
      9,
    );
  });

  it('finds none when takeoff needs more than landing allows', () => {
    // Ours: 2,000 lb at +40, a 40 to 42 envelope, a tail station at +100. 100
    // lb brings takeoff (2,300 lb, 86,000 lb-in) to +40, but more than 87.93
    // lb takes landing (2,050 lb, 81,000 lb-in) past +42.
    const tail: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2000,
      basicEmptyArm: 40,
      maxRampWeight: 3000,
      maxTakeoffWeight: 3000,
      maxLandingWeight: 3000,
      stations: [{ type: 'cargo', id: 'tail', arm: 100, maxWeight: 200 }],
      fuelTanks: [{ id: 'main', arm: 20, capacity: 310, unusableFuel: 10 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1000, arm: 40 },
            { weight: 3000, arm: 40 },
          ],
          aftLimits: [
            { weight: 1000, arm: 42 },
            { weight: 3000, arm: 42 },
          ],
        },
      ],
    };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: 300, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 250,
    };
    expect(
      findTemporaryBallast(
        tail,
        loading,
        'tail',
        'normal',
        'withinFlightLimits',
      ),
    ).toEqual({ status: 'none' });
  });

  it('blocks on another station over its maximum, which ballast elsewhere leaves as it is', () => {
    const overB = withObject(noseHeavy, 'baggage-b', 70);
    const result = findTemporaryBallast(
      fig76,
      overB,
      'rear',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('blocked');
    expect(
      result.status === 'blocked' && result.violations.map(({ code }) => code),
    ).toEqual(['overStationMaxWeight']);
  });

  it('blocks on a combined limit the station is not part of', () => {
    const overBaggage = withObject(
      withObject(noseHeavy, 'baggage-a', 100),
      'baggage-b',
      61,
    );
    const atRear = findTemporaryBallast(
      fig76,
      overBaggage,
      'rear',
      'normal',
      'withinFlightLimits',
    );
    expect(
      atRear.status === 'blocked' && atRear.violations.map(({ code }) => code),
    ).toEqual(['overStationMaxWeight', 'overCombinedMaxWeight']);
  });

  it('finds none, not blocked, when the ballast station is itself over its maximum', () => {
    const overB = withObject(noseHeavy, 'baggage-b', 70);
    expect(
      findTemporaryBallast(
        fig76,
        overB,
        'baggage-b',
        'normal',
        'withinFlightLimits',
      ).status,
    ).toBe('none');
  });

  it('throws for a station that cannot take ballast', () => {
    const withHook: AircraftProfile = {
      ...fig76,
      stations: [
        ...fig76.stations,
        { type: 'cargoHook', id: 'hook', arm: 50, maxWeight: 500 },
        { type: 'aircraftItem', id: 'oil', arm: -10 },
        { type: 'cargo', id: 'kit', arm: 90, fixedWeight: 10 },
      ],
    };
    for (const stationId of ['hook', 'oil', 'kit', 'nowhere', 'front']) {
      expect(() =>
        findTemporaryBallast(
          withHook,
          noseHeavy,
          stationId,
          'normal',
          'withinFlightLimits',
        ),
      ).toThrow(RangeError);
    }
  });

  it('throws for a category with no envelope', () => {
    expect(() =>
      findTemporaryBallast(
        fig76,
        noseHeavy,
        'rear',
        'utility',
        'withinFlightLimits',
      ),
    ).toThrow(RangeError);
  });

  it('clears takeoff with the gear retracted', () => {
    // Ours: retraction takes 1,000 lb-in off. Baggage A at +97 meets takeoff's
    // forward limit gear up where k w² + (2 k W + c - 97) w + (k W² + c W - M)
    // = 0, with k = 7.9 ÷ 850, c = 33 - 2,250 k, W = 2,832 and M = 106,629.84.
    const gearUp: AircraftProfile = {
      ...fig76,
      gearRetractionMomentChange: -1000,
    };
    const result = findTemporaryBallast(
      gearUp,
      noseHeavy,
      'baggage-a',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    const k = 7.9 / 850;
    const c = 33 - 2250 * k;
    const b = 2 * k * 2832 + c - 97;
    const constant = k * 2832 ** 2 + c * 2832 - 106629.84;
    expect(result.weight).toBeCloseTo(
      (-b - Math.sqrt(b * b - 4 * k * constant)) / (2 * k),
      9,
    );
    expect(result.weight).toBeCloseTo(67.79268979405877, 9);
    expectLeast(
      gearUp,
      noseHeavy,
      'baggage-a',
      'withinFlightLimits',
      result.weight,
    );
    const below = withObject(
      noseHeavy,
      'baggage-a',
      result.weight * (1 - 1e-9),
    );
    expect(
      findViolations(gearUp, findLoadingPhases(gearUp, below), below.loads),
    ).toEqual([
      expect.objectContaining({
        code: 'forwardOfLimit',
        phase: 'takeoff',
        isGearUp: true,
      }),
    ]);
  });

  it('solves one category, leaving another out of reach', () => {
    // Ours: a utility envelope from +45 to +47 that 60 lb at baggage B can't
    // reach.
    const twoCategories: AircraftProfile = {
      ...fig76,
      cgEnvelopes: [
        fig51,
        {
          category: 'utility',
          forwardLimits: [
            { weight: 2000, arm: 45 },
            { weight: 3100, arm: 45 },
          ],
          aftLimits: [
            { weight: 2000, arm: 47 },
            { weight: 3100, arm: 47 },
          ],
        },
      ],
    };
    const normal = findTemporaryBallast(
      twoCategories,
      noseHeavy,
      'baggage-b',
      'normal',
      'withinFlightLimits',
    );
    expect(normal.status === 'found' && normal.weight).toBeCloseTo(
      22.422925093068443,
      9,
    );
    expect(
      findTemporaryBallast(
        twoCategories,
        noseHeavy,
        'baggage-b',
        'utility',
        'withinFlightLimits',
      ).status,
    ).toBe('none');
  });

  it('takes a seat row with a free seat', () => {
    const onePerson: Loading = {
      ...noseHeavy,
      loads: [{ stationId: 'front', kind: 'person', weight: 220 }],
    };
    expect(
      findTemporaryBallast(
        fig76,
        onePerson,
        'front',
        'normal',
        'withinFlightLimits',
      ).status,
    ).toBe('found');
  });
});

// FAA-H-8083-1B, Figs. 8-1 and 8-3 (pp. 8-2 and 8-4), as in the violation
// tests: the lateral envelope's corners are read from the chart grid.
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
  lateralEnvelopes: [
    convertLateralMomentLimitsToArms({
      category: 'normal',
      leftLimits: [
        { weight: 1650, lateralMoment: -1800 },
        { weight: 1770, lateralMoment: -3100 },
        { weight: 2090, lateralMoment: -3100 },
        { weight: 2250, lateralMoment: -1800 },
      ],
      rightLimits: [
        { weight: 1650, lateralMoment: -1600 },
        { weight: 2060, lateralMoment: 3600 },
        { weight: 2250, lateralMoment: 3600 },
      ],
    }),
  ],
};

describe('findTemporaryBallast: FAA Figs. 8-5 and 8-6', () => {
  // Fig. 8-5: the pilot alone with 132 lb of fuel is too far right. Fig. 8-6
  // seats a 150 lb passenger on the left: "ballast or a passenger".
  const pilotAlone: Loading = {
    installedEquipmentIds: [],
    loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
    fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };

  it('finds ballast in the passenger seat that clears takeoff and landing', () => {
    const result = findTemporaryBallast(
      helicopter,
      pilotAlone,
      'passenger',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      24.58435681029005,
      9,
    );
    if (result.status === 'found') {
      expectLeast(
        helicopter,
        pilotAlone,
        'passenger',
        'withinFlightLimits',
        result.weight,
      );
    }
  });

  it('needs more for zero fuel as well, and Fig. 8-6’s 150 lb clears both', () => {
    const result = findTemporaryBallast(
      helicopter,
      pilotAlone,
      'passenger',
      'normal',
      'withinAllLimits',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      130.01304145319048,
      9,
    );
    expect(
      isWithinGoal(
        helicopter,
        withObject(pilotAlone, 'passenger', 150),
        'withinAllLimits',
      ),
    ).toBe(true);
  });
});

describe('findTemporaryBallast: an external load', () => {
  // Ours: the helicopter with a cargo hook at +95 and a 2,600 lb maximum
  // external-load gross weight, 300 lb on the hook.
  const withHook: AircraftProfile = {
    ...helicopter,
    stations: [
      ...helicopter.stations,
      { type: 'cargoHook', id: 'hook', arm: 95, lateralArm: 0, maxWeight: 800 },
    ],
    maxExternalLoadGrossWeight: 2600,
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'pilot', kind: 'person', weight: 200 },
      { stationId: 'hook', kind: 'object', weight: 300 },
    ],
    fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };

  it('checks takeoff above the envelope at its top, as the external load allows', () => {
    // Takeoff, 2,177 + b lb and 210,635 + 64 b lb-in, is above the 2,250 lb
    // top and checked at its +95 aft limit: b = 3,820 ÷ 31 = 123.2258 lb.
    const result = findTemporaryBallast(
      withHook,
      loading,
      'passenger',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      3820 / 31,
      9,
    );
    if (result.status === 'found') {
      expectLeast(
        withHook,
        loading,
        'passenger',
        'withinFlightLimits',
        result.weight,
      );
    }
  });
});

describe('findTemporaryBallast: random loadings', () => {
  let seed = 20261214;
  const random = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const goals: readonly TemporaryBallastGoal[] = [
    'withinFlightLimits',
    'withinAllLimits',
  ];

  it('gives a least weight that passes, a hair less that fails, and nothing below that passes', () => {
    let found = 0;
    for (let run = 0; run < 120; run += 1) {
      const frontCount = random() < 0.5 ? 1 : 2;
      const rearCount = Math.floor(random() * 3);
      const fuel = 40 + random() * 224;
      const startAndTaxiFuel = random() * 12;
      const loading: Loading = {
        installedEquipmentIds: [],
        loads: [
          ...Array.from({ length: frontCount }, () => ({
            stationId: 'front',
            kind: 'person' as const,
            weight: 120 + random() * 140,
          })),
          ...Array.from({ length: rearCount }, () => ({
            stationId: 'rear',
            kind: 'person' as const,
            weight: 100 + random() * 150,
          })),
          { stationId: 'baggage-a', kind: 'object', weight: random() * 60 },
        ],
        fuelLoads: [
          { tankId: 'left', weight: fuel, basis: 'usable' },
          { tankId: 'right', weight: fuel, basis: 'usable' },
        ],
        startAndTaxiFuel,
        fuelBurned: random() * (2 * fuel - startAndTaxiFuel),
      };
      const stations = ['baggage-a', 'baggage-b'];
      if (rearCount < 2) {
        stations.push('rear');
      }
      if (frontCount < 2) {
        stations.push('front');
      }
      const stationId =
        stations[Math.floor(random() * stations.length)] ?? 'baggage-b';
      const goal =
        goals[Math.floor(random() * goals.length)] ?? 'withinAllLimits';
      // Forward limits that bite: the envelope moved 3 in aft, read in arm,
      // in moment or curtailed.
      const variant = Math.floor(random() * 3);
      const profile: AircraftProfile = {
        ...fig76,
        cgEnvelopes: [
          {
            ...fig51,
            forwardLimits: fig51.forwardLimits.map(({ weight, arm }) => ({
              weight,
              arm: arm + 3,
            })),
            ...(variant === 1 && { interpolation: 'moment' as const }),
            ...(variant === 2 && {
              curtailment: { forwardMoment: 1500, aftMoment: 2500 },
            }),
          },
        ],
      };

      const result = findTemporaryBallast(
        profile,
        loading,
        stationId,
        'normal',
        goal,
      );
      if (result.status === 'found') {
        found += 1;
        expectLeast(profile, loading, stationId, goal, result.weight);
      } else if (result.status === 'none') {
        for (let step = 0; step <= 200; step += 1) {
          expect(
            isWithinGoal(
              profile,
              withObject(loading, stationId, step * 2),
              goal,
            ),
          ).toBe(false);
        }
      }
    }
    expect(found).toBeGreaterThan(40);
  });
});

// Ours: a jet whose fuel sits forward of an aft-heavy cabin. Wing tanks at
// +280, 2,000 lb each with 20 lb unusable; 12,500 lb zero fuel maximum.
const jet: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 10000,
  basicEmptyArm: 300,
  maxRampWeight: 16000,
  maxTakeoffWeight: 16000,
  maxLandingWeight: 14000,
  maxZeroFuelWeight: 12500,
  stations: [
    { type: 'seatRow', id: 'cabin', arm: 350, seats: 6 },
    { type: 'cargo', id: 'aft-baggage', arm: 420, maxWeight: 500 },
  ],
  fuelTanks: [
    { id: 'left', arm: 280, capacity: 2000, unusableFuel: 20 },
    { id: 'right', arm: 280, capacity: 2000, unusableFuel: 20 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 10000, arm: 280 },
        { weight: 12000, arm: 280 },
        { weight: 16000, arm: 285 },
      ],
      aftLimits: [
        { weight: 10000, arm: 305 },
        { weight: 12000, arm: 305 },
        { weight: 16000, arm: 310 },
      ],
    },
  ],
};

// Landing at 11,600 lb and 3,560,000 lb-in, +306.897, aft of +305; zero fuel
// further aft still.
const aftHeavy: Loading = {
  installedEquipmentIds: [],
  loads: [
    ...Array.from({ length: 4 }, () => ({
      stationId: 'cabin',
      kind: 'person' as const,
      weight: 200,
    })),
    { stationId: 'aft-baggage', kind: 'object', weight: 400 },
  ],
  fuelLoads: [
    { tankId: 'left', weight: 1400, basis: 'usable' },
    { tankId: 'right', weight: 1400, basis: 'usable' },
  ],
  startAndTaxiFuel: 100,
  fuelBurned: 2300,
};

const tableTanks: AircraftProfile = {
  ...jet,
  fuelTanks: jet.fuelTanks.map(({ id, capacity, unusableFuel }) => ({
    id,
    capacity,
    unusableFuel,
    momentTable: [
      { weight: 0, moment: 0 },
      { weight: 500, moment: 137500 },
      { weight: 1000, moment: 278000 },
      { weight: 1980, moment: 559260 },
    ],
  })),
};

describe('findBallastFuel', () => {
  it('finds the fuel that keeps the CG in limits down to flight fuel exhausted', () => {
    // Zero fuel, 11,200 lb and 3,448,000 lb-in, plus b at +280 meets the aft
    // limit, rising from +305 at 12,000 lb, at b = −15,200 + √265,600,000 =
    // 1,097.239 lb, more than the 697.239 lb landing alone needs.
    const result = findBallastFuel(jet, aftHeavy, ['left', 'right'], 'normal');
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.weight).toBeCloseTo(-15200 + Math.sqrt(265600000), 9);
    expect(result.loading.ballastFuel).toEqual([
      { tankId: 'left', weight: result.weight / 2 },
      { tankId: 'right', weight: result.weight / 2 },
    ]);
    const phases = findLoadingPhases(jet, result.loading);
    expect(phases.zeroFuel.weight).toBeCloseTo(11200 + result.weight, 9);
    expect(phases.zeroFuel.arm).toBeCloseTo(
      305 + (phases.zeroFuel.weight - 12000) / 800,
      9,
    );
    expect(
      findViolations(jet, phases, result.loading.loads).filter(
        ({ severity, code }) =>
          severity === 'error' || code !== 'overMaxWeight',
      ),
    ).toEqual([]);
  });

  it('finds less in tanks whose moment table puts the first fuel further forward', () => {
    // −17,200 + √330,400,000 = 976.908 lb: 488.454 lb a tank, at +275.
    const result = findBallastFuel(
      tableTanks,
      aftHeavy,
      ['left', 'right'],
      'normal',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      -17200 + Math.sqrt(330400000),
      9,
    );
  });

  it('gives a least weight that passes and no less', () => {
    const result = findBallastFuel(jet, aftHeavy, ['left', 'right'], 'normal');
    if (result.status !== 'found') {
      throw new Error('expected ballast fuel');
    }
    const at = (weight: number): Loading => ({
      ...aftHeavy,
      ballastFuel: [
        { tankId: 'left', weight: weight / 2 },
        { tankId: 'right', weight: weight / 2 },
      ],
    });
    const isWithin = (loading: Loading): boolean => {
      const phases = findLoadingPhases(jet, loading);
      return findViolations(jet, phases, loading.loads).every(
        ({ severity, ...violation }) =>
          severity === 'warning' &&
          !('phase' in violation && violation.phase === 'zeroFuel'),
      );
    };
    expect(isWithin(at(result.weight))).toBe(true);
    expect(isWithin(at(result.weight * (1 - 1e-9)))).toBe(false);
  });

  it('finds none when the tanks cannot hold it, with the weight the CG alone needs', () => {
    // 1,500 lb a tank leaves 960 lb of room, short of 1,097.239 lb.
    const fuller: Loading = {
      ...aftHeavy,
      fuelLoads: [
        { tankId: 'left', weight: 1500, basis: 'usable' },
        { tankId: 'right', weight: 1500, basis: 'usable' },
      ],
      fuelBurned: 2500,
    };
    expect(findBallastFuel(jet, fuller, ['left', 'right'], 'normal')).toEqual({
      status: 'none',
    });
  });

  it('returns the loading unchanged when no ballast fuel is needed', () => {
    const balanced: Loading = { ...aftHeavy, loads: [] };
    expect(findBallastFuel(jet, balanced, ['left', 'right'], 'normal')).toEqual(
      // The 1,160 lb the tanks still hold meets it as well.
      { status: 'found', weight: 0, maxWeight: 1160, loading: balanced },
    );
  });

  it('adds to ballast fuel the loading already lists', () => {
    const some: Loading = {
      ...aftHeavy,
      ballastFuel: [{ tankId: 'left', weight: 20 }],
    };
    const result = findBallastFuel(jet, some, ['left', 'right'], 'normal');
    expect(
      result.status === 'found' && result.loading.ballastFuel?.[0],
    ).toEqual({
      tankId: 'left',
      weight: 20 + (result.status === 'found' ? result.weight / 2 : Number.NaN),
    });
  });

  it('blocks on a station over its maximum', () => {
    const over = withObject(aftHeavy, 'aft-baggage', 200);
    const result = findBallastFuel(jet, over, ['left', 'right'], 'normal');
    expect(result.status).toBe('blocked');
  });

  it('keeps the CG in limits with the gear retracted at fuel exhausted', () => {
    // Ours: retraction adds 3,000 lb-in. Zero fuel gear up, 315,000 + 280 W
    // lb-in at W lb, meets the aft limit, 290 + W ÷ 800, at W = -4,000 +
    // √268,000,000: b = -15,200 + √268,000,000 = 1,170.706 lb, against
    // 1,097.239 lb gear down.
    const gearUp: AircraftProfile = {
      ...jet,
      gearRetractionMomentChange: 3000,
    };
    const roomier: Loading = {
      ...aftHeavy,
      fuelLoads: [
        { tankId: 'left', weight: 1300, basis: 'usable' },
        { tankId: 'right', weight: 1300, basis: 'usable' },
      ],
      fuelBurned: 2100,
    };
    const result = findBallastFuel(
      gearUp,
      roomier,
      ['left', 'right'],
      'normal',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      -15200 + Math.sqrt(268000000),
      9,
    );
    const gearUpArm = (weight: number): number => {
      const { zeroFuel } = findLoadingPhases(gearUp, {
        ...roomier,
        ballastFuel: [
          { tankId: 'left', weight: weight / 2 },
          { tankId: 'right', weight: weight / 2 },
        ],
      });
      return (
        (zeroFuel.moment + 3000) / zeroFuel.weight -
        (305 + (zeroFuel.weight - 12000) / 800)
      );
    };
    if (result.status === 'found') {
      expect(gearUpArm(result.weight)).toBeLessThanOrEqual(0);
      expect(gearUpArm(result.weight * (1 - 1e-9))).toBeGreaterThan(0);
    }
    // 1,400 lb a tank leaves 1,160 lb of room, short of 1,170.706 lb.
    expect(
      findBallastFuel(gearUp, aftHeavy, ['left', 'right'], 'normal'),
    ).toEqual({ status: 'none' });
    // Retraction moving the CG forward leaves the gear-down answer.
    expect(
      findBallastFuel(
        { ...jet, gearRetractionMomentChange: -3000 },
        roomier,
        ['left', 'right'],
        'normal',
      ),
    ).toMatchObject({ status: 'found' });
    const gearDown = findBallastFuel(jet, roomier, ['left', 'right'], 'normal');
    expect(gearDown.status === 'found' && gearDown.weight).toBeCloseTo(
      -15200 + Math.sqrt(265600000),
      9,
    );
  });

  it('stops at a moment table’s lowest row when the fuel needed is less', () => {
    // Ours: tables from 300 lb, and 200 lb of aft baggage. 300 lb a tank
    // would do with a row at 0; the least these tables take is their lowest
    // row, 600 lb for two tanks.
    const fromThreeHundred: AircraftProfile = {
      ...tableTanks,
      fuelTanks: tableTanks.fuelTanks.map((tank) => ({
        ...tank,
        momentTable: [
          { weight: 300, moment: 82500 },
          { weight: 500, moment: 137500 },
          { weight: 1000, moment: 278000 },
          { weight: 1980, moment: 559260 },
        ],
      })),
    };
    const lighter: Loading = {
      ...aftHeavy,
      loads: [
        ...aftHeavy.loads.slice(0, 4),
        { stationId: 'aft-baggage', kind: 'object', weight: 200 },
      ],
      fuelBurned: 2000,
    };
    const withZeroRow = findBallastFuel(
      tableTanks,
      lighter,
      ['left', 'right'],
      'normal',
    );
    expect(withZeroRow.status === 'found' && withZeroRow.weight).toBeCloseTo(
      300,
      9,
    );
    const result = findBallastFuel(
      fromThreeHundred,
      lighter,
      ['left', 'right'],
      'normal',
    );
    expect(result.status === 'found' && result.weight).toBe(600);
  });

  it('throws for no tank, an unknown tank or a tank given twice', () => {
    for (const tankIds of [[], ['centre'], ['left', 'left']]) {
      expect(() => findBallastFuel(jet, aftHeavy, tankIds, 'normal')).toThrow(
        RangeError,
      );
    }
  });
});

describe('findBallastFuel: down to fuel exhausted', () => {
  // Ours: 10,000 lb at +300 with 600 lb of cargo at +400, +290 to +310 at
  // every weight. A nose tank at +200 for the ballast fuel; a wing tank whose
  // moment table starts at 100 lb, with 1,500 lb; a tail tank at +420 with
  // 600 lb. The wing burns 400 lb, then to empty, then the tail.
  const threeTanks: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 10000,
    basicEmptyArm: 300,
    maxRampWeight: 16000,
    maxTakeoffWeight: 16000,
    maxLandingWeight: 16000,
    stations: [{ type: 'cargo', id: 'aft', arm: 400, maxWeight: 2000 }],
    fuelTanks: [
      { id: 'nose', arm: 200, capacity: 500, unusableFuel: 0 },
      {
        id: 'wing',
        capacity: 2000,
        unusableFuel: 0,
        momentTable: [
          { weight: 100, moment: 27000 },
          { weight: 2000, moment: 540000 },
        ],
      },
      { id: 'tail', arm: 420, capacity: 600, unusableFuel: 0 },
    ],
    burnSequence: [
      { tankIds: ['wing'], weight: 400 },
      { tankIds: ['wing'] },
      { tankIds: ['tail'] },
      { tankIds: ['nose'] },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 10000, arm: 290 },
          { weight: 16000, arm: 290 },
        ],
        aftLimits: [
          { weight: 10000, arm: 310 },
          { weight: 16000, arm: 310 },
        ],
      },
    ],
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [{ stationId: 'aft', kind: 'object', weight: 600 }],
    fuelLoads: [
      { tankId: 'wing', weight: 1500, basis: 'usable' },
      { tankId: 'tail', weight: 600, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 400,
  };
  /** The CG arm with the wing empty and the tail full, 1,500 lb burned. */
  const wingEmptyArm = (weight: number): number =>
    findLoadingPhases(threeTanks, {
      ...loading,
      fuelBurned: 1500,
      ballastFuel: [{ tankId: 'nose', weight }],
    }).landing.arm;

  it('checks the CG where the wing runs empty, past landing', () => {
    // Zero fuel to landing are within, but with the wing empty the CG is at
    // +311.79. 11,200 + b lb at 3,492,000 + 200 b lb-in meets +310 at b =
    // 20,000 ÷ 110 = 181.82 lb.
    expect(wingEmptyArm(0)).toBeCloseTo(311.7857142857143, 9);
    const result = findBallastFuel(threeTanks, loading, ['nose'], 'normal');
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      20000 / 110,
      9,
    );
    if (result.status === 'found') {
      expect(wingEmptyArm(result.weight)).toBeLessThanOrEqual(310);
      expect(wingEmptyArm(result.weight * (1 - 1e-9))).toBeGreaterThan(310);
    }
  });

  it('finds none when a step leaves a tank below its moment table', () => {
    // The second step burns 1,050 lb and leaves 50 lb in the wing, below its
    // table: the CG there can't be found.
    const leftBelow: AircraftProfile = {
      ...threeTanks,
      burnSequence: [
        { tankIds: ['wing'], weight: 400 },
        { tankIds: ['wing'], weight: 1050 },
        { tankIds: ['tail'] },
        { tankIds: ['nose', 'wing'] },
      ],
    };
    expect(findBallastFuel(leftBelow, loading, ['nose'], 'normal')).toEqual({
      status: 'none',
    });
  });
});

describe('ballast: destination alternates and aerodromes', () => {
  // Ours: 1,800 lb at +43 empty, a 200 lb pilot at +37, 100 lb of nose
  // baggage at +20, and 150 lb of usable fuel in each of a nose tank at +20
  // and a wing tank at +60, burned nose first, within +40 to +43.2 at every
  // weight. 10 lb of start and taxi fuel and 80 lb burned en route leave
  // 60 lb in the nose tank at landing: 2,210 lb and 95,000 lb-in, +42.986.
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
  const isWithinFlightLimits = (
    profile: AircraftProfile,
    loading: Loading,
  ): boolean =>
    findViolations(
      profile,
      findLoadingPhases(profile, loading),
      loading.loads,
    ).every(({ severity }) => severity === 'warning') &&
    checkCgPath(profile, loading).every(
      ({ stretchesOutside }) => stretchesOutside.length === 0,
    );
  const withBaggage = (loading: Loading, weight: number): Loading => ({
    ...loading,
    loads: [
      ...loading.loads,
      { stationId: 'noseBaggage', kind: 'object', weight },
    ],
  });

  it("finds temporary ballast for the CG at an alternate's landing", () => {
    // 50 lb more from the nose tank: 2,160 lb and 94,000 lb-in, +43.519.
    // 94,000 + 20 b ≤ 43.2 (2,160 + b) at b = 688 ÷ 23.2 = 29.655 lb.
    const loading: Loading = {
      ...noseAndWingLoading,
      alternates: [{ alternateFuel: 50 }],
    };
    const result = findTemporaryBallast(
      noseAndWing,
      loading,
      'noseBaggage',
      'normal',
      'withinFlightLimits',
    );
    if (result.status !== 'found') {
      throw new Error('expected temporary ballast');
    }
    expect(result.weight).toBeCloseTo(688 / 23.2, 9);
    expect(
      isWithinFlightLimits(noseAndWing, withBaggage(loading, result.weight)),
    ).toBe(true);
    expect(
      isWithinFlightLimits(
        noseAndWing,
        withBaggage(loading, result.weight * (1 - 1e-9)),
      ),
    ).toBe(false);
  });

  it("finds temporary ballast for the CG at an alternate's landing with the gear retracted", () => {
    // Ours: 200 lb-in of gear retraction moment change. 15 lb more from the
    // nose tank: 2,195 lb and 94,900 lb-in gear up, +43.235.
    // 94,900 + 20 b ≤ 43.2 (2,195 + b) at b = 76 ÷ 23.2 = 3.276 lb.
    const gearUp = { ...noseAndWing, gearRetractionMomentChange: 200 };
    expect(
      findTemporaryBallast(
        gearUp,
        noseAndWingLoading,
        'noseBaggage',
        'normal',
        'withinFlightLimits',
      ),
    ).toMatchObject({ status: 'found', weight: 0 });
    const loading: Loading = {
      ...noseAndWingLoading,
      alternates: [{ alternateFuel: 15 }],
    };
    const result = findTemporaryBallast(
      gearUp,
      loading,
      'noseBaggage',
      'normal',
      'withinFlightLimits',
    );
    if (result.status !== 'found') {
      throw new Error('expected temporary ballast');
    }
    expect(result.weight).toBeCloseTo(76 / 23.2, 9);
    expect(
      isWithinFlightLimits(gearUp, withBaggage(loading, result.weight)),
    ).toBe(true);
    expect(
      isWithinFlightLimits(
        gearUp,
        withBaggage(loading, result.weight * (1 - 1e-9)),
      ),
    ).toBe(false);
  });

  it("finds no temporary ballast over an alternate's aerodrome maximum weight", () => {
    // 2,180 lb at the alternate leaves 20 lb, short of 29.655 lb.
    const result = findTemporaryBallast(
      noseAndWing,
      {
        ...noseAndWingLoading,
        alternates: [{ alternateFuel: 50, aerodromeMaxLandingWeight: 2180 }],
      },
      'noseBaggage',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('none');
    expect(result.status === 'none' && result.cgOnlyWeight).toBeCloseTo(
      688 / 23.2,
      9,
    );
  });

  describe('findTemporaryBallast: a moment table gap past landing', () => {
    // Ours: 10,000 lb at +300 with 600 lb of cargo at +400 and a forward
    // cargo station at +200, within +290 to +310. A wing tank whose moment
    // table starts at 100 lb holds 1,500 lb, and a tail tank at +420 600 lb;
    // the wing burns first, 400 lb to landing. At the table's lowest row,
    // 1,400 lb used, the aircraft is 11,300 lb at 3,519,000 lb-in; with the
    // wing empty, 1,500 lb used, 11,200 lb at 3,492,000 lb-in. Ballast b at
    // +200 meets +310 there at b = 16,000 ÷ 110 = 145.45 lb and
    // b = 20,000 ÷ 110 = 181.82 lb.
    const wingAndTail: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 10000,
      basicEmptyArm: 300,
      maxRampWeight: 16000,
      maxTakeoffWeight: 16000,
      maxLandingWeight: 16000,
      stations: [
        { type: 'cargo', id: 'aft', arm: 400 },
        { type: 'cargo', id: 'fwd', arm: 200, maxWeight: 3000 },
      ],
      fuelTanks: [
        {
          id: 'wing',
          capacity: 2000,
          unusableFuel: 0,
          momentTable: [
            { weight: 100, moment: 27000 },
            { weight: 2000, moment: 540000 },
          ],
        },
        { id: 'tail', arm: 420, capacity: 600, unusableFuel: 0 },
      ],
      burnSequence: [{ tankIds: ['wing'] }, { tankIds: ['tail'] }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 10000, arm: 290 },
            { weight: 16000, arm: 290 },
          ],
          aftLimits: [
            { weight: 10000, arm: 310 },
            { weight: 16000, arm: 310 },
          ],
        },
      ],
    };
    const wingAndTailLoading = (alternateFuel: number): Loading => ({
      installedEquipmentIds: [],
      loads: [{ stationId: 'aft', kind: 'object', weight: 600 }],
      fuelLoads: [
        { tankId: 'wing', weight: 1500, basis: 'usable' },
        { tankId: 'tail', weight: 600, basis: 'usable' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 400,
      alternates: [{ alternateFuel }],
    });
    const withFwd = (loading: Loading, weight: number): Loading => ({
      ...loading,
      loads: [...loading.loads, { stationId: 'fwd', kind: 'object', weight }],
    });

    it.each([
      // The alternate lands at the table's lowest row.
      [1000, 16000 / 110],
      // The alternate lands with the wing empty and 450 lb in the tail.
      [1150, 20000 / 110],
    ])('finds it with alternate fuel of %d lb', (alternateFuel, needed) => {
      const loading = wingAndTailLoading(alternateFuel);
      const result = findTemporaryBallast(
        wingAndTail,
        loading,
        'fwd',
        'normal',
        'withinFlightLimits',
      );
      expect(result.status === 'found' && result.weight).toBeCloseTo(needed, 9);
      if (result.status === 'found') {
        expect(
          isWithinFlightLimits(wingAndTail, withFwd(loading, result.weight)),
        ).toBe(true);
        expect(
          isWithinFlightLimits(
            wingAndTail,
            withFwd(loading, result.weight * (1 - 1e-9)),
          ),
        ).toBe(false);
      }
    });
  });

  describe('findBallastFuel', () => {
    // 1,097.239 lb of ballast fuel, as aftHeavy alone needs.
    const needed = -15200 + Math.sqrt(265600000);

    it("finds none over an alternate's aerodrome maximum weight", () => {
      // The alternate lands at 11,400 lb; 11,900 lb leaves 500 lb of room.
      const result = findBallastFuel(
        jet,
        {
          ...aftHeavy,
          alternates: [
            { alternateFuel: 200, aerodromeMaxLandingWeight: 11900 },
          ],
        },
        ['left', 'right'],
        'normal',
      );
      expect(result.status).toBe('none');
      expect(result.status === 'none' && result.cgOnlyWeight).toBeCloseTo(
        needed,
        9,
      );
    });

    it("finds it within an alternate's aerodrome maximum weight", () => {
      const result = findBallastFuel(
        jet,
        {
          ...aftHeavy,
          alternates: [
            { alternateFuel: 200, aerodromeMaxLandingWeight: 12600 },
          ],
        },
        ['left', 'right'],
        'normal',
      );
      expect(result.status === 'found' && result.weight).toBeCloseTo(needed, 9);
    });

    it.each([
      ['takeoff', { aerodromeMaxTakeoffWeight: 14000 }],
      ['landing', { aerodromeMaxLandingWeight: 12000 }],
    ])("finds none over the %s aerodrome's maximum weight", (_, figure) => {
      expect(
        findBallastFuel(
          jet,
          { ...aftHeavy, ...figure },
          ['left', 'right'],
          'normal',
        ),
      ).toMatchObject({ status: 'none' });
    });
  });
});

describe('ballast: maximum landing weight line', () => {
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
  // Where the line runs straight, a weight W at moment M is on it when
  // 1.3 W^2 + 22,693 W - 190 M = 0. Returns the least ballast at an arm that
  // puts W0 and M0 on it.
  const findBallastOnLine = (
    weight: number,
    moment: number,
    arm: number,
  ): number => {
    const b = 2.6 * weight + 22693 - 190 * arm;
    const c = 1.3 * weight ** 2 + 22693 * weight - 190 * moment;
    return (-b - Math.sqrt(b ** 2 - 5.2 * c)) / 2.6;
  };

  it('finds the baggage that brings the landing within the line', () => {
    // Ours: two 215 lb people in front and 536 lb of fuel, 6 lb for start
    // and taxi and 60 lb en route. It lands at 3,300 lb, moment 468,108 in-lb,
    // over the line.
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
    const result = findTemporaryBallast(
      profile,
      loading,
      'baggage',
      'normal',
      'withinFlightLimits',
    );

    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.weight).toBeCloseTo(findBallastOnLine(3300, 468108, 208), 9);
    expect(result.weight).toBeCloseTo(12.56, 2);
    expect(
      findViolations(
        profile,
        findLoadingPhases(profile, result.loading),
        result.loading.loads,
      ),
    ).toEqual([]);
    expect(
      findTemporaryBallast(
        withoutLine,
        loading,
        'baggage',
        'normal',
        'withinFlightLimits',
      ),
    ).toMatchObject({ status: 'found', weight: 0 });
  });

  it('keeps the line to flight fuel exhausted, a landing at zero fuel weight', () => {
    // Ours: a 2,650 lb empty weight, two 215 lb people in front, one of
    // 150 lb behind, and the main tank's 100 lb burned before the aft tank's
    // 40 lb. The destination lands at 3,270 lb at 141.91 in, within the
    // line; with no fuel left it would land at 3,230 lb, moment 457,055 in-lb,
    // over it.
    const heavier: AircraftProfile = { ...profile, basicEmptyWeight: 2650 };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 215 },
        { stationId: 'front', kind: 'person', weight: 215 },
        { stationId: 'rear', kind: 'person', weight: 150 },
      ],
      fuelLoads: [
        { tankId: 'main', weight: 100, basis: 'usable' },
        { tankId: 'aft', weight: 40, basis: 'usable' },
      ],
      startAndTaxiFuel: 6,
      fuelBurned: 94,
      burnSequence: [{ tankIds: ['main'] }, { tankIds: ['aft'] }],
    };
    const phases = findLoadingPhases(heavier, loading);
    const result = findBallastFuel(heavier, loading, ['aft'], 'normal');

    expect(phases.landing.weight).toBe(3270);
    expect(phases.zeroFuel).toEqual({
      weight: 3230,
      moment: 457055,
      arm: 457055 / 3230,
    });
    expect(findViolations(heavier, phases, loading.loads)).toEqual([]);
    expect(result.status).toBe('found');
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      findBallastOnLine(3230, 457055, 175),
      9,
    );
    expect(
      findBallastFuel(
        { ...heavier, maxLandingWeightLine: undefined },
        loading,
        ['aft'],
        'normal',
      ),
    ).toMatchObject({ status: 'found', weight: 0 });
  });
});

// Ours, with FAA-H-8083-1B Fig. 9-51's sections A and B (600 lb, concentrated
// cargo loads at most 100 lb per square foot). Floor areas and the rest are ours.
const floorHold: AircraftProfile = {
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
    {
      type: 'cargo',
      id: 'aftHold',
      arm: 533,
      maxWeight: 565,
      maxFloorLoad: 100,
      floorArea: 2,
    },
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

const floorLoading: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'sectionA', kind: 'object', weight: 450, contactArea: 4.5 },
    { stationId: 'sectionA', kind: 'object', weight: 100 },
    { stationId: 'sectionB', kind: 'object', weight: 300, contactArea: 2.5 },
  ],
  fuelLoads: [{ tankId: 'main', basis: 'usable', weight: 1000 }],
  startAndTaxiFuel: 0,
  fuelBurned: 0,
};

const overFloorLoad = {
  code: 'overMaxFloorLoad',
  severity: 'error',
  stationId: 'sectionB',
  loadIndex: 2,
  limit: 100,
  actual: 120,
  excess: 20,
} as const;

describe('ballast with floor loads', () => {
  const forward: AircraftProfile = {
    ...floorHold,
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 7000, arm: 286 },
          { weight: 16600, arm: 286 },
        ],
        aftLimits: [
          { weight: 7000, arm: 300 },
          { weight: 16600, arm: 300 },
        ],
      },
    ],
  };
  const forwardLoading: Loading = {
    ...floorLoading,
    loads: [
      { stationId: 'sectionA', kind: 'object', weight: 450, contactArea: 4.5 },
      { stationId: 'sectionB', kind: 'object', weight: 300, contactArea: 3 },
    ],
  };

  it('is blocked by a load over its floor load', () => {
    expect(
      findTemporaryBallast(
        floorHold,
        floorLoading,
        'sectionA',
        'normal',
        'withinFlightLimits',
      ),
    ).toEqual({ status: 'blocked', violations: [overFloorLoad] });
    expect(
      findBallastFuel(floorHold, floorLoading, ['main'], 'normal'),
    ).toEqual({ status: 'blocked', violations: [overFloorLoad] });
  });

  it('is blocked by another station over its average floor load', () => {
    const loading: Loading = {
      ...forwardLoading,
      loads: [
        ...forwardLoading.loads,
        { stationId: 'aftHold', kind: 'object', weight: 250 },
      ],
    };
    const blocked = {
      status: 'blocked',
      violations: [
        {
          code: 'overMaxAverageFloorLoad',
          severity: 'error',
          stationId: 'aftHold',
          limit: 100,
          actual: 125,
          excess: 25,
        },
      ],
    };
    expect(
      findTemporaryBallast(
        forward,
        loading,
        'sectionB',
        'normal',
        'withinFlightLimits',
      ),
    ).toEqual(blocked);
    expect(findBallastFuel(forward, loading, ['main'], 'normal')).toEqual(
      blocked,
    );
  });

  it('leaves the ballast load unchecked on its own and counts it in the average', () => {
    const result = findTemporaryBallast(
      forward,
      forwardLoading,
      'aftHold',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.weight).toBeCloseTo(19.1902834, 6);
    const checks = checkFloorLoads(forward, result.loading.loads);
    expect(checks.withoutContactArea).toEqual([
      { loadIndex: 2, stationId: 'aftHold' },
    ]);
    expect(checks.stations[2]?.weight).toBe(result.weight);
    const phases = findLoadingPhases(forward, result.loading);
    expect(findCautions(forward, phases, result.loading.loads, {})).toEqual([
      { code: 'floorLoadNotChecked', stationId: 'aftHold', loadIndex: 2 },
    ]);
  });

  it('stops at the station average floor load', () => {
    const tight: AircraftProfile = {
      ...forward,
      stations: forward.stations.map((station) =>
        station.id === 'aftHold' ? { ...station, floorArea: 0.1 } : station,
      ),
    };
    const result = findTemporaryBallast(
      tight,
      forwardLoading,
      'aftHold',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('none');
    expect(result.status === 'none' && result.cgOnlyWeight).toBeCloseTo(
      19.1902834,
      6,
    );
  });
});

describe('findPermanentBallast with a floor load', () => {
  // Ours: 1,700 lb at +34, forward of +35; ballast at +120 brings it to +35 at
  // 1,700 ÷ 85 = 20 lb. The aft adverse loading, the pilot at +37, 50 lb of
  // fuel at +40 and the cargo area at +120, is 2,040 lb at +39.456 with the
  // 100 lb its floor holds (50 lb/ft² on 2 ft²), within +41; with its 200 lb
  // maximum it would be 2,140 lb at +43.220.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    areaUnit: 'ft2',
    basicEmptyWeight: 1700,
    basicEmptyArm: 34,
    maxRampWeight: 2400,
    maxTakeoffWeight: 2400,
    maxLandingWeight: 2400,
    stations: [
      { type: 'seat', id: 'pilot', arm: 37 },
      {
        type: 'cargo',
        id: 'aft',
        arm: 120,
        maxWeight: 200,
        maxFloorLoad: 50,
        floorArea: 2,
      },
    ],
    fuelTanks: [{ id: 'main', arm: 40, capacity: 300, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1500, arm: 35 },
          { weight: 2400, arm: 35 },
        ],
        aftLimits: [
          { weight: 1500, arm: 41 },
          { weight: 2400, arm: 41 },
        ],
      },
    ],
  };
  const options = {
    installedEquipmentIds: [],
    arm: 120,
    category: 'normal',
    adverseLoading: { pilotStationId: 'pilot', minimumFuel: 50 },
  };

  it('finds the ballast with the cargo area at the weight its floor holds', () => {
    const result = findPermanentBallast(profile, options);
    expect(result.envelope.status).toBe('found');
    if (!('adverseLoadings' in result.envelope)) {
      return;
    }
    expect(result.envelope.weight).toBeCloseTo(20, 12);
    const [normal] = result.envelope.adverseLoadings.envelopes;
    expect(normal?.aft.weight).toBeCloseTo(2040, 12);
    expect(normal?.aft.arm).toBeCloseTo(80490 / 2040, 12);
    expect(normal?.aft.check.status).toBe('within');
  });

  it('gives adverseLoadingOutside without the floor', () => {
    const result = findPermanentBallast(
      {
        ...profile,
        stations: [
          { type: 'seat', id: 'pilot', arm: 37 },
          { type: 'cargo', id: 'aft', arm: 120, maxWeight: 200 },
        ],
      },
      options,
    );
    expect(result.envelope.status).toBe('adverseLoadingOutside');
  });
});

describe('ballast with minimum weights', () => {
  // Robinson R44 POH: weight limits p. 2-3 (minimum gross weight 1550 lb, 300
  // lb a seat with its baggage, 50 lb a baggage compartment), CG limits read
  // from the chart on p. 2-4, and the sample loading's arms p. 6-6. Tank
  // capacities are usable fuel, with unusable fuel in basic empty weight
  // (ours); lateral data left out.
  const r44: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1460,
    basicEmptyArm: 106.2,
    maxRampWeight: 2400,
    maxTakeoffWeight: 2400,
    maxLandingWeight: 2400,
    minWeight: 1550,
    stations: [
      { type: 'seat', id: 'right-front', arm: 49.5 },
      { type: 'seat', id: 'left-front', arm: 49.5 },
      { type: 'seat', id: 'right-aft', arm: 79.5 },
      { type: 'seat', id: 'left-aft', arm: 79.5 },
      { type: 'cargo', id: 'right-front-baggage', arm: 44.0, maxWeight: 50 },
      { type: 'cargo', id: 'left-front-baggage', arm: 44.0, maxWeight: 50 },
      { type: 'cargo', id: 'right-aft-baggage', arm: 79.5, maxWeight: 50 },
      { type: 'cargo', id: 'left-aft-baggage', arm: 79.5, maxWeight: 50 },
      { type: 'cargo', id: 'accessory-mount', arm: 25.0 },
    ],
    combinedLimits: [
      {
        id: 'right-front-seat',
        stationIds: ['right-front', 'right-front-baggage'],
        maxWeight: 300,
      },
      {
        id: 'left-front-seat',
        stationIds: ['left-front', 'left-front-baggage'],
        maxWeight: 300,
      },
      {
        id: 'right-aft-seat',
        stationIds: ['right-aft', 'right-aft-baggage'],
        maxWeight: 300,
      },
      {
        id: 'left-aft-seat',
        stationIds: ['left-aft', 'left-aft-baggage'],
        maxWeight: 300,
      },
    ],
    fuelTanks: [
      { id: 'main', arm: 106.0, capacity: 177, unusableFuel: 0 },
      { id: 'aux', arm: 102.0, capacity: 102, unusableFuel: 0 },
    ],
    optionalEquipment: [
      {
        id: 'forward-right-door',
        weight: 7.5,
        arm: 49.4,
        inBasicEmptyWeight: true,
      },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1550, arm: 92.0 },
          { weight: 2200, arm: 92.0 },
          { weight: 2400, arm: 93.0 },
        ],
        aftLimits: [
          { weight: 1550, arm: 102.5 },
          { weight: 2000, arm: 102.5 },
          { weight: 2400, arm: 98.0 },
        ],
      },
    ],
  };
  // Ours: the forward right door removed, a 90 lb solo pilot (lighter than
  // the 150 lb the POH says ensures the CG is within limits), 120 lb of main
  // fuel, 90 lb burned and a destination alternate 30 lb away.
  const r44LightPilot = (pilotWeight = 90): Loading => ({
    installedEquipmentIds: [],
    loads: [{ stationId: 'right-front', kind: 'person', weight: pilotWeight }],
    fuelLoads: [{ tankId: 'main', weight: 120, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 90,
    alternates: [{ alternateFuel: 30 }],
  });
  // PIK-20 E Flight Manual: §3.4 (p. I-10) pilot and parachute 55 to 110 kg
  // and CG limits 2.267 to 2.443 m; §6.3 (p. I-40) empty weight 296.3 kg and
  // moment 793.2 kgm, and the arms of the pilot, the water ballast and the
  // fuel. The limits held from empty weight up, the water ballast as a load
  // and the usable fuel as the tank's capacity are ours.
  const pik20e: AircraftProfile = {
    weightUnit: 'kg',
    lengthUnit: 'm',
    basicEmptyWeight: 296.3,
    basicEmptyArm: 793.2 / 296.3,
    maxRampWeight: 470,
    maxTakeoffWeight: 470,
    maxLandingWeight: 470,
    stations: [
      { type: 'seat', id: 'pilot', arm: 1.48, minWeight: 55, maxWeight: 110 },
      { type: 'cargo', id: 'water', arm: 2.27, maxWeight: 80 },
    ],
    fuelTanks: [{ id: 'fuel', arm: 1.9, capacity: 23.2, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 296.3, arm: 2.267 },
          { weight: 470, arm: 2.267 },
        ],
        aftLimits: [
          { weight: 296.3, arm: 2.443 },
          { weight: 470, arm: 2.443 },
        ],
      },
    ],
  };
  const pik20eLoading = (
    pilotWeight: number,
    waterWeight: number,
    fuelWeight: number,
    fuelBurned: number,
  ): Loading => ({
    installedEquipmentIds: [],
    loads: [
      { stationId: 'pilot', kind: 'person', weight: pilotWeight },
      ...(waterWeight > 0
        ? [{ stationId: 'water', kind: 'object' as const, weight: waterWeight }]
        : []),
    ],
    fuelLoads:
      fuelWeight > 0
        ? [{ tankId: 'fuel', weight: fuelWeight, basis: 'usable' as const }]
        : [],
    startAndTaxiFuel: 0,
    fuelBurned,
  });
  it.each<TemporaryBallastGoal>(['withinFlightLimits', 'withinAllLimits'])(
    'finds R44 ballast under the left front seat for a light pilot, clearing the minimum on the way (%s)',
    (goal) => {
      const loading = r44LightPilot();
      const result = findTemporaryBallast(
        r44,
        loading,
        'left-front-baggage',
        'normal',
        goal,
      );

      expect(result.status).toBe('found');
      if (result.status !== 'found') {
        return;
      }
      // The aft limit at takeoff binds; the minimum alone needs 7.5 lb.
      expect(result.weight).toBe(24.79059829059804);
      const phases = findLoadingPhases(r44, result.loading);
      expect(phases.zeroFuel.weight).toBe(1567.2905982905982);
      expect(findViolations(r44, phases, result.loading.loads)).toEqual([]);
    },
  );

  // Ours: the CG sits at every station's arm, so only the minimum weight
  // calls for ballast.
  const centred: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1000,
    basicEmptyArm: 100,
    maxRampWeight: 2000,
    maxTakeoffWeight: 2000,
    maxLandingWeight: 2000,
    minWeight: 1200,
    stations: [
      { type: 'seat', id: 'pilot', arm: 100 },
      { type: 'cargo', id: 'hold', arm: 100, maxWeight: 500 },
    ],
    fuelTanks: [{ id: 'main', arm: 100, capacity: 200, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1000, arm: 90 },
          { weight: 2000, arm: 90 },
        ],
        aftLimits: [
          { weight: 1000, arm: 105 },
          { weight: 2000, arm: 105 },
        ],
      },
    ],
  };
  const lightLoading: Loading = {
    installedEquipmentIds: [],
    loads: [{ stationId: 'pilot', kind: 'person', weight: 150 }],
    fuelLoads: [{ tankId: 'main', weight: 100, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 50,
  };

  it('finds temporary ballast for zero fuel weight below the minimum', () => {
    const result = findTemporaryBallast(
      centred,
      lightLoading,
      'hold',
      'normal',
      'withinFlightLimits',
    );

    expect(result).toMatchObject({
      status: 'found',
      weight: 49.999999999999886,
    });
    if (result.status !== 'found') {
      return;
    }
    expect(
      findViolations(
        centred,
        findLoadingPhases(centred, result.loading),
        result.loading.loads,
      ),
    ).toEqual([]);
  });

  it('finds ballast fuel for zero fuel weight below the minimum, as it counts at zero fuel', () => {
    const result = findBallastFuel(centred, lightLoading, ['main'], 'normal');

    expect(result).toMatchObject({
      status: 'found',
      weight: 49.999999999999886,
    });
  });

  it('is blocked by a seat below its minimum, which ballast doesn’t count toward', () => {
    const loading = pik20eLoading(50, 0, 14.5, 10);
    const blocked = {
      status: 'blocked',
      violations: [
        {
          code: 'belowStationMinWeight',
          severity: 'error',
          stationId: 'pilot',
          limit: 55,
          actual: 50,
          excess: 5,
        },
      ],
    };

    expect(
      findTemporaryBallast(
        pik20e,
        loading,
        'water',
        'normal',
        'withinFlightLimits',
      ),
    ).toEqual(blocked);
    expect(findBallastFuel(pik20e, loading, ['fuel'], 'normal')).toEqual(
      blocked,
    );
  });

  it('still takes no ballast at an occupied seat with a minimum', () => {
    expect(() =>
      findTemporaryBallast(
        pik20e,
        pik20eLoading(65, 0, 14.5, 10),
        'pilot',
        'normal',
        'withinFlightLimits',
      ),
    ).toThrow('Station "pilot" has no free seat');
  });

  // Ours: the hold is aft of the aft limit, and with a 150 lb pilot every
  // adverse loading is below the 1,300 lb minimum.
  const aftHold: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1000,
    basicEmptyArm: 104,
    maxRampWeight: 2000,
    maxTakeoffWeight: 2000,
    maxLandingWeight: 2000,
    minWeight: 1300,
    stations: [
      { type: 'seat', id: 'pilot', arm: 104 },
      { type: 'cargo', id: 'hold', arm: 150, maxWeight: 100 },
    ],
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1000, arm: 90 },
          { weight: 2000, arm: 90 },
        ],
        aftLimits: [
          { weight: 1000, arm: 105 },
          { weight: 2000, arm: 105 },
        ],
      },
    ],
  };
  const aftHoldOptions = {
    installedEquipmentIds: [],
    arm: 50,
    category: 'normal',
    adverseLoading: {
      pilotStationId: 'pilot',
      occupantWeight: 150,
      minimumFuel: 0,
    },
  };

  it('doesn’t call the permanent ballast found when an adverse loading below the minimum weight wasn’t judged', () => {
    const result = findPermanentBallast(aftHold, aftHoldOptions);
    expect(result.envelope).toMatchObject({
      status: 'adverseLoadingNotJudged',
      weight: 0,
    });
    if (!('adverseLoadings' in result.envelope)) {
      return;
    }
    const [adverse] = result.envelope.adverseLoadings.envelopes;
    expect(adverse?.forward).toMatchObject({
      weight: 1150,
      check: { status: 'within' },
      isBelowMinimum: true,
    });
    expect(adverse?.aft).toMatchObject({
      weight: 1250,
      arm: 107.68,
      check: { status: 'aftOfLimit' },
      isBelowMinimum: true,
    });

    const { minWeight: _minWeight, ...withoutMinimum } = aftHold;
    expect(
      findPermanentBallast(withoutMinimum, aftHoldOptions).envelope.status,
    ).toBe('adverseLoadingOutside');
  });

  it('has a legal loading of the aft-hold aircraft outside its envelope', () => {
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 200 },
        { stationId: 'hold', kind: 'object', weight: 100 },
      ],
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    };
    const violations = findViolations(
      aftHold,
      findLoadingPhases(aftHold, loading),
      loading.loads,
    );

    expect(violations.map(({ code }) => code)).not.toContain('belowMinWeight');
    expect(violations).toContainEqual(
      expect.objectContaining({
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'takeoff',
      }),
    );
  });

  it('puts a judged adverse loading outside before one not judged', () => {
    // A 250 lb pilot: forward 1,250 lb, below the minimum; aft 1,350 lb,
    // judged and aft of the limit.
    const result = findPermanentBallast(aftHold, {
      ...aftHoldOptions,
      adverseLoading: { ...aftHoldOptions.adverseLoading, occupantWeight: 250 },
    });

    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (!('adverseLoadings' in result.envelope)) {
      return;
    }
    const [adverse] = result.envelope.adverseLoadings.envelopes;
    expect(adverse?.forward).toMatchObject({
      weight: 1250,
      isBelowMinimum: true,
    });
    expect(adverse?.aft).toMatchObject({
      weight: 1350,
      check: { status: 'aftOfLimit' },
    });
    expect(adverse?.aft.isBelowMinimum).toBeUndefined();
  });

  // Ours: lateral envelopes with no lateral data, which findProfileProblems
  // reports and the adverse loadings never check.
  it('answers a profile with lateral envelopes and no lateral data as before', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1000,
      basicEmptyArm: 40,
      maxRampWeight: 2000,
      maxTakeoffWeight: 2000,
      maxLandingWeight: 2000,
      stations: [
        { type: 'seat', id: 'pilot', arm: 37 },
        { type: 'seat', id: 'copilot', arm: 37 },
        { type: 'cargo', id: 'baggage', arm: 95, maxWeight: 100 },
      ],
      fuelTanks: [{ id: 'main', arm: 45, capacity: 300, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1000, arm: 35 },
            { weight: 2000, arm: 35 },
          ],
          aftLimits: [
            { weight: 1000, arm: 47 },
            { weight: 2000, arm: 47 },
          ],
        },
      ],
      lateralEnvelopes: [
        {
          category: 'normal',
          leftLimits: [
            { weight: 1000, lateralArm: -5 },
            { weight: 2000, lateralArm: -5 },
          ],
          rightLimits: [
            { weight: 1000, lateralArm: 5 },
            { weight: 2000, lateralArm: 5 },
          ],
        },
      ],
    };
    const options = {
      installedEquipmentIds: [],
      arm: 10,
      category: 'normal',
      adverseLoading: { pilotStationId: 'pilot', minimumFuel: 20 },
    };

    expect(findPermanentBallast(profile, options).envelope).toMatchObject({
      status: 'found',
      weight: 0,
    });
    // Zero fuel is 1,170 lb forward, below a 1,250 lb minimum.
    expect(
      findPermanentBallast({ ...profile, minWeight: 1250 }, options).envelope
        .status,
    ).toBe('adverseLoadingNotJudged');
  });
});

describe('ballast with no CG range', () => {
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
  const noNormal = new RangeError('No envelope in category "normal"');

  // No source puts ballast on an aircraft with no CG range.
  it('throws for every ballast search', () => {
    expect(() =>
      findTemporaryBallast(
        trike,
        crewAndHourOfFuel,
        'luggageBox',
        'normal',
        'withinFlightLimits',
      ),
    ).toThrow(noNormal);
    expect(() =>
      findBallastFuel(trike, crewAndHourOfFuel, ['main'], 'normal'),
    ).toThrow(noNormal);
    expect(() =>
      findPermanentBallast(trike, {
        installedEquipmentIds: [],
        arm: 0,
        category: 'normal',
        adverseLoading: {
          pilotStationId: 'front',
          occupantWeight: 86,
          minimumFuel: 0,
        },
      }),
    ).toThrow(noNormal);
  });
});

describe('findTemporaryBallast with the landing gear retracted in flight', () => {
  // Ours: 2,000 lb at +85 with limits from +80 to +90 and 5,000 lb-in of gear
  // moment. A 200 lb forward tank at +50 burns first, then a 250 lb aft tank
  // at +120, 400 lb in all. Gear up, the CG is aft of +90 in flight, worst
  // when the forward tank runs empty: 205,000 lb-in at 2,250 lb. Ballast at
  // the datum brings it to +90 at 205,000 / 90 − 2,250 = 250 / 9 lb.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2000,
    basicEmptyArm: 85,
    maxRampWeight: 3000,
    maxTakeoffWeight: 3000,
    maxLandingWeight: 3000,
    gearRetractionMomentChange: 5000,
    stations: [{ type: 'cargo', id: 'nose', arm: 0 }],
    fuelTanks: [
      { id: 'fwd', arm: 50, capacity: 200, unusableFuel: 0 },
      { id: 'aft', arm: 120, capacity: 250, unusableFuel: 0 },
    ],
    burnSequence: [{ tankIds: ['fwd'] }, { tankIds: ['aft'] }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1500, arm: 80 },
          { weight: 3000, arm: 80 },
        ],
        aftLimits: [
          { weight: 1500, arm: 90 },
          { weight: 3000, arm: 90 },
        ],
      },
    ],
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [],
    fuelLoads: [
      { tankId: 'fwd', weight: 200, basis: 'usable' },
      { tankId: 'aft', weight: 250, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 400,
  };

  it('finds the ballast that keeps the gear-up CG path within', () => {
    const result = findTemporaryBallast(
      profile,
      loading,
      'nose',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.weight).toBeCloseTo(250 / 9, 9);
    expect(checkCgPath(profile, result.loading)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
    const less = {
      ...result.loading,
      loads: [
        {
          stationId: 'nose',
          kind: 'object' as const,
          weight: result.weight * 0.999,
        },
      ],
    };
    expect(checkCgPath(profile, less)[0]?.stretchesOutside).toHaveLength(1);
  });
});

describe('findTemporaryBallast with a lateral excursion in flight', () => {
  // Ours: 2,000 lb at +85 on the centreline, 200 lb tanks 100 left and right,
  // 150 lb burned from the left and then 150 lb from the right, lateral limits
  // ±5. The lateral CG is worst when the left burn ends: 15,000 lb-in right at
  // 2,250 lb. Ballast 30 left brings it to +5 at 3,750 / 35 lb.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2000,
    basicEmptyArm: 85,
    basicEmptyLateralArm: 0,
    maxRampWeight: 3000,
    maxTakeoffWeight: 3000,
    maxLandingWeight: 3000,
    stations: [{ type: 'cargo', id: 'locker', arm: 85, lateralArm: -30 }],
    fuelTanks: [
      { id: 'L', arm: 85, lateralArm: -100, capacity: 200, unusableFuel: 0 },
      { id: 'R', arm: 85, lateralArm: 100, capacity: 200, unusableFuel: 0 },
    ],
    burnSequence: [
      { tankIds: ['L'], weight: 150 },
      { tankIds: ['R'], weight: 150 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1500, arm: 80 },
          { weight: 3000, arm: 80 },
        ],
        aftLimits: [
          { weight: 1500, arm: 90 },
          { weight: 3000, arm: 90 },
        ],
      },
    ],
    lateralEnvelopes: [
      {
        category: 'normal',
        leftLimits: [
          { weight: 1500, lateralArm: -5 },
          { weight: 3000, lateralArm: -5 },
        ],
        rightLimits: [
          { weight: 1500, lateralArm: 5 },
          { weight: 3000, lateralArm: 5 },
        ],
      },
    ],
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [],
    fuelLoads: [
      { tankId: 'L', weight: 200, basis: 'usable' },
      { tankId: 'R', weight: 200, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 300,
  };

  it('finds the ballast that keeps the lateral CG path within', () => {
    const result = findTemporaryBallast(
      profile,
      loading,
      'locker',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.weight).toBeCloseTo(3750 / 35, 9);
    expect(checkCgPath(profile, result.loading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [],
        lateralStretchesOutside: [],
      },
    ]);
  });

  it('applies a lateral envelope whose category no CG envelope has', () => {
    const misspelt: AircraftProfile = {
      ...profile,
      lateralEnvelopes: (profile.lateralEnvelopes ?? []).map((envelope) => ({
        ...envelope,
        category: 'Normal',
      })),
    };
    const result = findTemporaryBallast(
      misspelt,
      loading,
      'locker',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'found' && result.weight).toBeCloseTo(
      3750 / 35,
      9,
    );
  });
});

describe('ballast: the most that still meets the goal', () => {
  it('gives the most temporary ballast before the landing weight is over', () => {
    // Ours: a 2,568 lb landing limit leaves 2,568 - 2,532 = 36 lb for
    // ballast, just above the 35.85 lb the CG needs.
    const profile: AircraftProfile = { ...fig76, maxLandingWeight: 2568 };
    const result = findTemporaryBallast(
      profile,
      noseHeavy,
      'baggage-a',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.weight).toBeCloseTo(35.85055346644135, 9);
    expect(result.maxWeight).toBe(36);
    for (const weight of [result.weight, 35.9, result.maxWeight]) {
      expect(
        isWithinGoal(
          profile,
          withObject(noseHeavy, 'baggage-a', weight),
          'withinFlightLimits',
        ),
      ).toBe(true);
    }
    expect(
      isWithinGoal(
        profile,
        withObject(noseHeavy, 'baggage-a', 36 * (1 + 1e-12)),
        'withinFlightLimits',
      ),
    ).toBe(false);
  });

  it('gives the station maximum when every weight up to it meets the goal', () => {
    const result = findTemporaryBallast(
      fig76,
      noseHeavy,
      'baggage-a',
      'normal',
      'withinFlightLimits',
    );
    expect(result.status === 'found' && result.maxWeight).toBe(100);
  });
});

describe('findTemporaryBallast: within all limits to flight fuel exhausted', () => {
  // Ours: the nose tank burns first, then the aft tank. With the nose tank
  // empty and the aft tank full, 2,290 lb at 113,090 lb-in plus ballast at
  // +10 stays within +47 from 5,460 ÷ 37 = 147.57 lb, past landing.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1700,
    basicEmptyArm: 42,
    maxRampWeight: 3000,
    maxTakeoffWeight: 3000,
    maxLandingWeight: 3000,
    stations: [
      { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
      { type: 'cargo', id: 'nose', arm: 10, maxWeight: 150 },
      { type: 'cargo', id: 'bag', arm: 95, maxWeight: 200 },
    ],
    fuelTanks: [
      { id: 'fwd', arm: 0, capacity: 160, unusableFuel: 0 },
      { id: 'aft', arm: 80, capacity: 300, unusableFuel: 0 },
    ],
    burnSequence: [{ tankIds: ['fwd'] }, { tankIds: ['aft'] }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1500, arm: 35 },
          { weight: 3000, arm: 35 },
        ],
        aftLimits: [
          { weight: 1500, arm: 47 },
          { weight: 3000, arm: 47 },
        ],
      },
    ],
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 170 },
      { stationId: 'bag', kind: 'object', weight: 120 },
    ],
    fuelLoads: [
      { tankId: 'fwd', weight: 150, basis: 'usable' },
      { tankId: 'aft', weight: 300, basis: 'usable' },
    ],
    startAndTaxiFuel: 5,
    fuelBurned: 95,
  };

  it('needs more than the planned landing asks for', () => {
    const toLanding = findTemporaryBallast(
      profile,
      loading,
      'nose',
      'normal',
      'withinFlightLimits',
    );
    const toExhausted = findTemporaryBallast(
      profile,
      loading,
      'nose',
      'normal',
      'withinAllLimits',
    );
    expect(toLanding.status === 'found' && toLanding.weight).toBeCloseTo(
      84.05405405405351,
      9,
    );
    expect(toExhausted.status).toBe('found');
    if (toExhausted.status !== 'found') {
      return;
    }
    expect(toExhausted.weight).toBeCloseTo(5460 / 37, 9);
    expectLeast(
      profile,
      loading,
      'nose',
      'withinAllLimits',
      toExhausted.weight,
    );
  });

  it('throws for a goal it does not know', () => {
    const unknownGoal = 'withinFlightLimit' as string;
    expect(() =>
      findTemporaryBallast(
        profile,
        loading,
        'nose',
        'normal',
        unknownGoal as TemporaryBallastGoal,
      ),
    ).toThrow(RangeError);
  });
});

describe('findPermanentBallast: adverse loadings', () => {
  const options = {
    installedEquipmentIds: [],
    arm: 100,
    category: 'normal',
    adverseLoading,
  };

  it('calls the ballast outside when the gear retraction takes an adverse loading aft', () => {
    // Ours: 800 lb-in aft when the gear retracts puts Fig. 7-10's 3,074 lb
    // at 141,648.24 ÷ 3,074 = +46.08 at takeoff, aft of +46.0.
    const result = findPermanentBallast(
      { ...fig76, maxLandingWeight: 3100, gearRetractionMomentChange: 800 },
      options,
    );
    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (result.envelope.status !== 'adverseLoadingOutside') {
      return;
    }
    expect(result.envelope.weight).toBe(0);
    const [normal] = result.envelope.adverseLoadings.envelopes;
    expect(normal?.aft.check.status).toBe('within');
    expect(normal?.aft.violations).toEqual([
      expect.objectContaining({
        code: 'aftOfLimit',
        phase: 'takeoff',
        isGearUp: true,
      }),
    ]);
  });

  it('fills a station with no maximum weight before calling the ballast found', () => {
    // Ours: baggage B with no maximum and no combined limit. The FAA rule
    // leaves it empty and lists it; the pilot, minimum fuel and 939 lb in it
    // make 3,100 lb at +60.66.
    const { combinedLimits: _combinedLimits, ...withoutLimit } = fig76;
    const unbounded: AircraftProfile = {
      ...withoutLimit,
      stations: fig76.stations.map(
        (station): AircraftProfile['stations'][number] =>
          station.id === 'baggage-b'
            ? { type: 'cargo', id: 'baggage-b', arm: 116 }
            : station,
      ),
    };
    const result = findPermanentBallast(unbounded, options);
    expect(result.envelope.status).toBe('adverseLoadingOutside');
    if (result.envelope.status !== 'adverseLoadingOutside') {
      return;
    }
    const [rule] = result.envelope.adverseLoadings.envelopes;
    expect(rule?.aft.check.status).toBe('within');
    expect(rule?.aft.unboundedStationIds).toEqual(['baggage-b']);
    const [most] = result.envelope.mostAdverseLoadings.envelopes;
    expect(most?.aft.weight).toBe(3100);
    expect(most?.aft.arm).toBeCloseTo(60.65988387096775, 10);
    expect(most?.aft.check.status).toBe('aftOfLimit');
  });

  it('keeps the weight and the range when the adverse loadings cannot be found', () => {
    // Ours: tables from 60 lb, above the 57.5 lb minimum fuel share.
    const tabled = (id: string): AircraftProfile['fuelTanks'][number] => ({
      id,
      capacity: 276,
      unusableFuel: 12,
      momentTable: [
        { weight: 60, moment: 60 * 48.2 },
        { weight: 264, moment: 264 * 48.2 },
      ],
    });
    const result = findPermanentBallast(
      { ...fig713, fuelTanks: [tabled('left'), tabled('right')] },
      { ...options, arm: 228 },
    );
    expect(result.emptyWeightCgRange?.status).toBe('found');
    expect(result.envelope).toMatchObject({
      status: 'adverseLoadingError',
      error: 'Usable fuel 57.5 in tank "left" is outside its moment table',
    });
    expect(
      result.envelope.status !== 'none' && result.envelope.weight,
    ).toBeCloseTo(1500.8 / 195, 12);
  });

  it.each([
    ['an arm that is not a number', { arm: Number.NaN }],
    ['an infinite arm', { arm: Number.POSITIVE_INFINITY }],
    ['a lateral arm that is not a number', { lateralArm: Number.NaN }],
  ])('throws for %s', (_, change) => {
    expect(() =>
      findPermanentBallast(fig713, { ...options, ...change }),
    ).toThrow(RangeError);
  });
});

describe('findPermanentBallast: minimum fuel, cargo hooks and options', () => {
  // Ours, as in the adverse-loading tests: 1,300 lb at +40, a front row at
  // +37, 120 lb tanks at +20 and +70 and 60 lb of minimum fuel.
  const twoTanks: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1300,
    basicEmptyArm: 40,
    maxRampWeight: 2500,
    maxTakeoffWeight: 2500,
    maxLandingWeight: 2500,
    stations: [
      { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
      { type: 'cargo', id: 'bag', arm: 80, maxWeight: 100 },
    ],
    fuelTanks: [
      { id: 'fwd', arm: 20, capacity: 120, unusableFuel: 0 },
      { id: 'aft', arm: 70, capacity: 120, unusableFuel: 0 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1200, arm: 33 },
          { weight: 2500, arm: 36 },
        ],
        aftLimits: [
          { weight: 1200, arm: 44 },
          { weight: 2500, arm: 44 },
        ],
      },
    ],
  };
  const options = {
    installedEquipmentIds: [],
    arm: 0,
    category: 'normal',
    adverseLoading: {
      pilotStationId: 'front',
      occupantWeight: 170,
      minimumFuel: 60,
    },
  };
  // A 300 lb hook at +40, the CG, and one tank at +40.
  const withHook: AircraftProfile = {
    ...twoTanks,
    stations: [
      { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
      { type: 'cargoHook', id: 'hook', arm: 40, maxWeight: 300 },
    ],
    fuelTanks: [{ id: 'main', arm: 40, capacity: 120, unusableFuel: 0 }],
  };

  it('calls the ballast outside when the minimum fuel all in the aft tank is aft of the limit', () => {
    const result = findPermanentBallast(twoTanks, options);
    expect(result.envelope).toMatchObject({
      status: 'adverseLoadingOutside',
      weight: 0,
    });
  });

  it('finds the ballast with a cargo hook loaded', () => {
    expect(findPermanentBallast(withHook, options).envelope).toMatchObject({
      status: 'found',
      weight: 0,
    });
  });

  it('doesn’t judge a cargo hook whose external load can take the gross weight past the search', () => {
    expect(
      findPermanentBallast(
        { ...withHook, maxExternalLoadGrossWeight: 2800 },
        options,
      ).envelope.status,
    ).toBe('adverseLoadingNotJudged');
  });

  it('doesn’t judge the ballast when the pilot and minimum fuel alone are over maximum takeoff weight', () => {
    expect(
      findPermanentBallast(
        {
          ...twoTanks,
          maxRampWeight: 1500,
          maxTakeoffWeight: 1500,
          maxLandingWeight: 1500,
        },
        options,
      ).envelope,
    ).toMatchObject({ status: 'adverseLoadingNotJudged', weight: 0 });
  });

  it.each([
    [
      'an unknown pilot station',
      { pilotStationId: 'cockpit', minimumFuel: 60 },
    ],
    ['neither minimum fuel nor METO horsepower', { pilotStationId: 'front' }],
  ])('throws for %s rather than giving adverseLoadingError', (_, adverse) => {
    expect(() =>
      findPermanentBallast(twoTanks, { ...options, adverseLoading: adverse }),
    ).toThrow(RangeError);
  });
});
