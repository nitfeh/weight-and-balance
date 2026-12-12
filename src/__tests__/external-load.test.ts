import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Load,
  type Loading,
  type LoadingPhase,
  type Violation,
  checkLoadingPhases,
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
  it('is true for a phase with an external load and a maximum external-load gross weight', () => {
    expect(isCheckedAtEnvelopeTop(md500, phaseAt(2878, 600))).toBe(true);
  });

  it('is false with no external load', () => {
    expect(isCheckedAtEnvelopeTop(md500, phaseAt(2600, 0))).toBe(false);
    expect(isCheckedAtEnvelopeTop(md500, phaseAt(2600))).toBe(false);
  });

  it('is false without a maximum external-load gross weight', () => {
    expect(isCheckedAtEnvelopeTop(md500Swing, phaseAt(2578, 300))).toBe(false);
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
