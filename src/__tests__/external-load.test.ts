import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Load,
  type Loading,
  type LoadingPhase,
  type Violation,
  checkCgPath,
  checkLoadingPhases,
  findCategoryBalances,
  findCautions,
  findExternalLoadWeight,
  findLoadingPhases,
  findViolations,
  findWeightOnLandingGear,
  hasCargoHook,
  isCheckedAtEnvelopeTop,
} from '@/weight-and-balance.js';

// MD 500 RFM, CSP-HE/HS-1, 369HE, as in the loading-phases test: Example III
// (p. 6-17) with Example I's basic weight and Fig. 6-7's fuel. The cargo hook
// kit (sec. 9-5, p. 9-6): 2,550 lb on the landing gear, 3,000 lb rotorcraft-
// load combination, hook rated 1,800 lb, CG limits for 2,550 lb above it. The
// hook is at 99.3 in (Table 9-3, p. 9-10), on the centreline. CG limits at
// 2,401 to 2,550 lb: 99.0 to 104 in and +/-3.0 in (Table 2-1, p. 2-6).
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
  ],
  lateralEnvelopes: [
    {
      category: 'normal',
      leftLimits: [{ weight: 2550, lateralArm: -3 }],
      rightLimits: [{ weight: 2550, lateralArm: 3 }],
    },
  ],
};

// The cargo swing kit (sec. 9-7): gross weight as the basic helicopter, rated
// 1,400 lb (p. 9-18), at 96.9 in (Table 9-4, p. 9-20).
const { maxExternalLoadGrossWeight: _, ...withoutRelief } = md500;
const md500Swing: AircraftProfile = {
  ...withoutRelief,
  stations: [
    ...md500.stations.filter(({ type }) => type !== 'cargoHook'),
    {
      type: 'cargoHook',
      id: 'hook',
      arm: 96.9,
      lateralArm: 0,
      maxWeight: 1400,
    },
  ],
};

const exampleThreeLoads = (cargo = 400): Load[] => [
  { stationId: 'pilot', kind: 'person', weight: 170 },
  { stationId: 'passengerFwdRh', kind: 'person', weight: 170 },
  { stationId: 'cargo', kind: 'object', weight: cargo },
];

const loadingWithHook = (hookWeight: number, cargo = 400): Loading => ({
  installedEquipmentIds: [],
  loads: [
    ...exampleThreeLoads(cargo),
    { stationId: 'hook', kind: 'object', weight: hookWeight },
  ],
  fuelLoads: [{ tankId: 'main', weight: 400, basis: 'usable' }],
  startAndTaxiFuel: 0,
  fuelBurned: 0,
});

const findPhaseAndCode = (violation: Violation) => [
  'phase' in violation ? violation.phase : undefined,
  violation.code,
];

const checkLoading = (profile: AircraftProfile, loading: Loading) => {
  const phases = findLoadingPhases(profile, loading);
  return {
    phases,
    checks: checkLoadingPhases(profile, phases),
    violations: findViolations(profile, phases, loading.loads),
  };
};

const phaseAt = (
  weight: number,
  externalLoadWeight?: number,
): LoadingPhase => ({
  weight,
  moment: weight * 100,
  arm: 100,
  ...(externalLoadWeight !== undefined && { externalLoadWeight }),
});

describe('hasCargoHook', () => {
  it('is true with a cargo hook station', () => {
    expect(hasCargoHook(md500)).toBe(true);
  });

  it('is false without one', () => {
    expect(
      hasCargoHook({
        ...md500,
        stations: md500.stations.filter(({ type }) => type !== 'cargoHook'),
      }),
    ).toBe(false);
  });
});

describe('findExternalLoadWeight', () => {
  it('sums the loads on cargo hooks only', () => {
    const loads = loadingWithHook(600).loads;
    expect(findExternalLoadWeight(md500, loads)).toBe(600);
  });

  it('sums every hook and leaves out unknown stations', () => {
    const twoHooks: AircraftProfile = {
      ...md500,
      stations: [
        ...md500.stations,
        { type: 'cargoHook', id: 'hook2', arm: 96.9, maxWeight: 1400 },
      ],
    };
    expect(
      findExternalLoadWeight(twoHooks, [
        { stationId: 'hook', kind: 'object', weight: 300 },
        { stationId: 'hook2', kind: 'object', weight: 200 },
        { stationId: 'sling', kind: 'object', weight: 50 },
      ]),
    ).toBe(500);
  });

  it('is zero with no hook loads', () => {
    expect(findExternalLoadWeight(md500, exampleThreeLoads())).toBe(0);
  });
});

describe('findWeightOnLandingGear', () => {
  it('leaves out the external load with a maximum external-load gross weight', () => {
    expect(findWeightOnLandingGear(md500, phaseAt(2878, 600))).toBe(2278);
  });

  it('is the whole weight without one', () => {
    expect(findWeightOnLandingGear(md500Swing, phaseAt(2578, 300))).toBe(2578);
  });

  it('is the whole weight for a phase with no external load', () => {
    expect(findWeightOnLandingGear(md500, phaseAt(2278))).toBe(2278);
  });
});

describe('isCheckedAtEnvelopeTop', () => {
  it('is true for a phase with an external load and an envelope top at or above its maximum', () => {
    const phase = phaseAt(2878, 600);
    expect(isCheckedAtEnvelopeTop(md500, phase, 2550, 2550)).toBe(true);
    expect(isCheckedAtEnvelopeTop(md500, phase, 3000, 2550)).toBe(true);
  });

  it('is false for an envelope top below the phase maximum', () => {
    expect(isCheckedAtEnvelopeTop(md500, phaseAt(2309, 1), 2200, 2550)).toBe(
      false,
    );
  });

  it('is false with no external load', () => {
    expect(isCheckedAtEnvelopeTop(md500, phaseAt(2600, 0), 2550, 2550)).toBe(
      false,
    );
    expect(isCheckedAtEnvelopeTop(md500, phaseAt(2600), 2550, 2550)).toBe(
      false,
    );
  });

  it('is false without a maximum external-load gross weight', () => {
    expect(
      isCheckedAtEnvelopeTop(md500Swing, phaseAt(2578, 300), 2550, 2550),
    ).toBe(false);
  });
});

describe('MD 500 cargo hook loadings', () => {
  it('carries 600 lb on the hook within every limit', () => {
    const { phases, checks, violations } = checkLoading(
      md500,
      loadingWithHook(600),
    );

    // 230,695 lb-in for Example III at gross weight, plus 600 x 99.3.
    expect(phases.takeoff.weight).toBe(2878);
    expect(phases.takeoff.moment).toBeCloseTo(230695 + 59580, 8);
    expect(phases.takeoff.arm).toBeCloseTo(290275 / 2878, 10);
    expect(phases.takeoff.lateralMoment).toBeCloseTo(1098, 8);
    expect(phases.takeoff.externalLoadWeight).toBe(600);
    expect(phases.zeroFuel.externalLoadWeight).toBe(600);

    const { takeoff, ramp } = checks;
    expect(takeoff.maxWeight).toBe(2550);
    expect(takeoff.weightMargin).toBe(272);
    expect(takeoff.isWithinMaxWeight).toBe(true);
    expect(takeoff.externalLoad).toEqual({
      weight: 600,
      maxGrossWeight: 3000,
      grossWeightMargin: 122,
      isWithinMaxGrossWeight: true,
    });
    expect(ramp.externalLoad).toBeUndefined();
    expect(checks.zeroFuel.externalLoad).toBeUndefined();

    const [envelope] = takeoff.envelopes;
    expect(envelope?.status).toBe('within');
    expect(envelope?.weightMargin).toBeUndefined();
    expect(envelope?.cgMargins?.forward).toBeCloseTo(290275 / 2878 - 99, 10);
    expect(envelope?.cgMargins?.aft).toBeCloseTo(104 - 290275 / 2878, 10);
    expect(takeoff.lateralEnvelopes?.[0]?.status).toBe('within');
    expect(violations).toEqual([]);
  });

  it('breaks the rotorcraft-load combination maximum with 800 lb on the hook', () => {
    const { violations } = checkLoading(md500, loadingWithHook(800));

    expect(violations).toEqual([
      {
        code: 'overMaxExternalLoadGrossWeight',
        severity: 'error',
        phase: 'takeoff',
        limit: 3000,
        actual: 3078,
        excess: 78,
      },
      {
        code: 'overMaxExternalLoadGrossWeight',
        severity: 'error',
        phase: 'landing',
        limit: 3000,
        actual: 3078,
        excess: 78,
      },
    ]);
  });

  it('is within at exactly 3,000 lb', () => {
    const { checks, violations } = checkLoading(md500, loadingWithHook(722));

    expect(checks.takeoff.externalLoad?.grossWeightMargin).toBe(0);
    expect(checks.takeoff.externalLoad?.isWithinMaxGrossWeight).toBe(true);
    expect(violations).toEqual([]);
  });

  it('checks the maximums against the weight on the landing gear', () => {
    // 722 lb of cargo: 2,600 lb on the gear and 2,900 lb in all from the ramp.
    const { violations } = checkLoading(md500, loadingWithHook(300, 722));

    expect(violations).toEqual(
      (['ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'overMaxWeight',
        severity: 'error',
        phase,
        limit: 2550,
        actual: 2600,
        excess: 50,
      })),
    );
  });

  it('checks the hook rating as the station maximum', () => {
    const { violations } = checkLoading(md500, loadingWithHook(1900));

    expect(violations.map(({ code }) => code)).toEqual([
      'overMaxExternalLoadGrossWeight',
      'overMaxExternalLoadGrossWeight',
      'overStationMaxWeight',
    ]);
    expect(violations[2]).toEqual({
      code: 'overStationMaxWeight',
      severity: 'error',
      stationId: 'hook',
      limit: 1800,
      actual: 1900,
      excess: 100,
    });
    expect(violations[0]).toMatchObject({ actual: 4178, excess: 1178 });
  });

  it('counts a hook load in the ordinary maximums without a higher gross weight', () => {
    const { checks, violations } = checkLoading(
      md500Swing,
      loadingWithHook(300),
    );

    expect(checks.takeoff.externalLoad).toBeUndefined();
    expect(checks.takeoff.weightMargin).toBe(-28);
    expect(violations.map(findPhaseAndCode)).toEqual([
      ['ramp', 'overMaxWeight'],
      ['takeoff', 'overMaxWeight'],
      ['takeoff', 'aboveEnvelope'],
      ['takeoff', 'aboveLateralEnvelope'],
      ['landing', 'overMaxWeight'],
      ['landing', 'aboveEnvelope'],
      ['landing', 'aboveLateralEnvelope'],
    ]);
    expect(violations[0]).toMatchObject({ actual: 2578, excess: 28 });
  });

  it('checks a loading with no hook load as before', () => {
    // 722 lb of cargo and nothing on the hook: 2,600 lb on the gear.
    const loading = loadingWithHook(0, 722);
    const { phases, violations } = checkLoading(md500, loading);

    expect(phases.takeoff.externalLoadWeight).toBe(0);
    expect(violations.map(findPhaseAndCode)).toEqual([
      ['ramp', 'overMaxWeight'],
      ['takeoff', 'overMaxWeight'],
      ['takeoff', 'aboveEnvelope'],
      ['takeoff', 'aboveLateralEnvelope'],
      ['landing', 'overMaxWeight'],
      ['landing', 'aboveEnvelope'],
      ['landing', 'aboveLateralEnvelope'],
    ]);
  });

  it('gives a caution near the rotorcraft-load combination maximum', () => {
    const loading = loadingWithHook(700);
    const phases = findLoadingPhases(md500, loading);

    expect(
      findCautions(md500, phases, loading.loads, { phaseWeight: 50 }),
    ).toEqual(
      (['takeoff', 'landing'] as const).map((phase) => ({
        code: 'nearMaxExternalLoadGrossWeight',
        phase,
        limit: 3000,
        actual: 2978,
        margin: 22,
      })),
    );
  });

  it('gives a maximum weight caution on the weight on the landing gear, with none for the envelope top', () => {
    // 650 lb of cargo: 2,528 lb on the gear, 2,828 lb in all.
    const loading = loadingWithHook(300, 650);
    const phases = findLoadingPhases(md500, loading);

    expect(
      findCautions(md500, phases, loading.loads, { phaseWeight: 50 }),
    ).toEqual(
      (['ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'nearMaxWeight',
        phase,
        limit: 2550,
        actual: 2528,
        margin: 22,
      })),
    );
  });
});

describe('an envelope below the limit on the landing gear, with an external load', () => {
  // Ours: a utility category to 2,200 lb under the RFM's normal one, 100 to
  // 103 in, with a lateral envelope in one band of +/-2.5 in.
  const withUtility: AircraftProfile = {
    ...md500,
    cgEnvelopes: [
      ...md500.cgEnvelopes,
      {
        category: 'utility',
        forwardLimits: [{ weight: 2200, arm: 100 }],
        aftLimits: [{ weight: 2200, arm: 103 }],
      },
    ],
    lateralEnvelopes: [
      ...(md500.lateralEnvelopes ?? []),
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
  const aboveUtility = (actual: number) =>
    (['takeoff', 'landing'] as const).flatMap((phase) => [
      {
        code: 'aboveEnvelope',
        severity: 'error',
        phase,
        category: 'utility',
        limit: 2200,
        actual,
        excess: actual - 2200,
      },
      {
        code: 'aboveLateralEnvelope',
        severity: 'error',
        phase,
        category: 'utility',
        limit: 2200,
        actual,
        excess: actual - 2200,
      },
    ]);

  it('finds the weight above that envelope with 1 lb on the hook as with none', () => {
    // 430 lb of cargo: 2,308 lb on the gear.
    expect(
      checkLoading(withUtility, loadingWithHook(0, 430)).violations,
    ).toEqual(aboveUtility(2308));
    expect(
      checkLoading(withUtility, loadingWithHook(1, 430)).violations,
    ).toEqual(aboveUtility(2309));
  });

  it('puts that category out of balance', () => {
    const loading = loadingWithHook(1, 430);
    const phases = findLoadingPhases(withUtility, loading);

    expect(findCategoryBalances(withUtility, phases, loading.loads)).toEqual([
      { category: 'normal', isInBalance: true },
      { category: 'utility', isInBalance: false },
    ]);
  });

  it('gives that envelope a weight margin in flight and none at the ramp', () => {
    const { ramp, takeoff } = checkLoading(
      withUtility,
      loadingWithHook(1, 430),
    ).checks;

    const [normal, utility] = takeoff.envelopes;
    expect(normal).not.toHaveProperty('weightMargin');
    expect(utility).toMatchObject({
      status: 'aboveEnvelope',
      weightMargin: -109,
    });
    const [normalLateral, utilityLateral] = takeoff.lateralEnvelopes ?? [];
    expect(normalLateral).not.toHaveProperty('weightMargin');
    expect(utilityLateral).toMatchObject({
      status: 'aboveEnvelope',
      weightMargin: -109,
    });

    expect(ramp.envelopes[1]).toMatchObject({
      category: 'utility',
      status: 'within',
    });
    expect(ramp.envelopes[1]).not.toHaveProperty('weightMargin');
    expect(ramp.lateralEnvelopes?.[1]).not.toHaveProperty('weightMargin');
  });

  it('gives a caution near that envelope top', () => {
    // 311 lb of cargo: 2,189 lb on the gear, 2,190 lb in all.
    const loading = loadingWithHook(1, 311);
    const phases = findLoadingPhases(withUtility, loading);

    expect(
      findCautions(withUtility, phases, loading.loads, { phaseWeight: 20 }),
    ).toEqual(
      (['takeoff', 'landing'] as const).map((phase) => ({
        code: 'nearEnvelopeTop',
        phase,
        category: 'utility',
        limit: 2200,
        actual: 2190,
        margin: 10,
      })),
    );
  });

  it('checks the gear-up CG at the whole weight, not at that envelope top', () => {
    // Ours: 4,618 lb-in moves the CG 2 in aft at 2,309 lb, to about 103.3 in,
    // aft of the utility limit at its top and within the normal one.
    const geared: AircraftProfile = {
      ...withUtility,
      gearRetractionMomentChange: 4618,
    };
    expect(checkLoading(geared, loadingWithHook(1, 430)).violations).toEqual(
      aboveUtility(2309),
    );
  });

  it('finds the CG path above that envelope in flight, and at its top while taxiing', () => {
    // 10 lb to start and taxi, 140 lb burned: 2,309 lb at the ramp, 2,299 lb
    // at takeoff, 2,200 lb at 109 lb used.
    const [normal, utility] = checkCgPath(withUtility, {
      ...loadingWithHook(1, 430),
      startAndTaxiFuel: 10,
      fuelBurned: 140,
    });

    expect(normal?.stretchesOutside).toEqual([]);
    expect(utility?.stretchesOutside).toEqual([
      { status: 'aboveEnvelope', fromFuelUsed: 10, toFuelUsed: 109 },
    ]);
  });
});

describe('the maximum external-load gross weight with nothing on the hook', () => {
  it('is not checked at takeoff and landing', () => {
    // Ours: a 2,400 lb gross maximum, below the 2,550 lb takeoff maximum. 630
    // lb of cargo: 2,508 lb, within the basic limits.
    const lowGross: AircraftProfile = {
      ...md500,
      maxExternalLoadGrossWeight: 2400,
    };
    const loading = loadingWithHook(0, 630);
    const { phases, checks, violations } = checkLoading(lowGross, loading);

    expect(phases.takeoff.weight).toBe(2508);
    expect(checks.takeoff).not.toHaveProperty('externalLoad');
    expect(checks.landing).not.toHaveProperty('externalLoad');
    expect(violations).toEqual([]);
    expect(findCategoryBalances(lowGross, violations)).toEqual([
      { category: 'normal', isInBalance: true },
    ]);
  });

  it('gives no caution near it', () => {
    // 672 lb of cargo: 2,550 lb, 450 lb under the gross maximum.
    const loading = loadingWithHook(0, 672);
    const phases = findLoadingPhases(md500, loading);

    expect(
      findCautions(md500, phases, loading.loads, { phaseWeight: 500 }).map(
        ({ code }) => code,
      ),
    ).not.toContain('nearMaxExternalLoadGrossWeight');
  });
});

describe('the CG path with takeoff and landing maximums that differ', () => {
  // Ours: a utility envelope to 2,450 lb, 100 to 103 in, between the two
  // maximums. 430 lb of cargo and 300 lb on the hook: 2,608 lb, 2,308 lb on
  // the gear; 150 lb burned leaves 2,458 lb, above 2,450 lb to landing.
  const withUtility = (
    maxTakeoffWeight: number,
    maxLandingWeight: number,
  ): AircraftProfile => ({
    ...md500,
    maxTakeoffWeight,
    maxLandingWeight,
    cgEnvelopes: [
      ...md500.cgEnvelopes,
      {
        category: 'utility',
        forwardLimits: [{ weight: 2450, arm: 100 }],
        aftLimits: [{ weight: 2450, arm: 103 }],
      },
    ],
  });
  const loading: Loading = { ...loadingWithHook(300, 430), fuelBurned: 150 };
  const utilityStatus = (profile: AircraftProfile) => {
    const { takeoff, landing } = checkLoadingPhases(
      profile,
      findLoadingPhases(profile, loading),
    );
    return [takeoff.envelopes[1]?.status, landing.envelopes[1]?.status];
  };
  const utilityPath = (profile: AircraftProfile) =>
    checkCgPath(profile, loading)[1]?.stretchesOutside;
  const aboveAllFlight = [
    { status: 'aboveEnvelope', fromFuelUsed: 0, toFuelUsed: 150 },
  ];

  it('finds the path above an envelope the landing check finds above, with maximum landing weight higher', () => {
    const profile = withUtility(2400, 2550);

    expect(utilityStatus(profile)).toEqual(['within', 'aboveEnvelope']);
    expect(utilityPath(profile)).toEqual(aboveAllFlight);
  });

  it('finds the path above an envelope only the takeoff check finds above, with maximum landing weight lower', () => {
    const profile = withUtility(2550, 2400);

    expect(utilityStatus(profile)).toEqual(['aboveEnvelope', 'within']);
    expect(utilityPath(profile)).toEqual(aboveAllFlight);
  });
});
