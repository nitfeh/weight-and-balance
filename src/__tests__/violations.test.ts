import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type EnvelopeViolation,
  type LateralEnvelopeViolation,
  type Loading,
  type LoadingPhase,
  type LoadingPhases,
  type MaxLandingWeightLine,
  type Violation,
  convertLateralMomentLimitsToArms,
  findCategoryBalances,
  findLoadingPhases,
  findMaxLandingWeightOnLine,
  findViolations,
} from '@/weight-and-balance.js';

const findLoadingViolations = (profile: AircraftProfile, loading: Loading) =>
  findViolations(profile, findLoadingPhases(profile, loading), loading.loads);

describe('findViolations', () => {
  // FAA-H-8083-1B, Fig. 5-1 (p. 5-2): two 46 gal tanks at +46.6 with 88 gal
  // usable, so 276 lb each with 12 lb unusable at 6 lb/gal. Maximum weight is
  // 3,100 lb for takeoff and 2,950 lb for landing, and 160 lb of baggage
  // across areas A and B; the ramp limit is ours.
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
    combinedLimits: [
      { id: 'baggage', stationIds: ['baggage-a', 'baggage-b'], maxWeight: 160 },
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

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3), with no fuel used.
  const fig53 = (baggageA: number, baggageB: number): Loading => ({
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 120 },
      { stationId: 'front', kind: 'person', weight: 180 },
      { stationId: 'rear', kind: 'person', weight: 175 },
      { stationId: 'baggage-a', kind: 'object', weight: baggageA },
      { stationId: 'baggage-b', kind: 'object', weight: baggageB },
    ],
    fuelLoads: [
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 264, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  });

  // The text finds Fig. 5-3 "properly loaded for takeoff, but 77 pounds
  // overweight for landing" (p. 5-2). Baggage A at its 100 lb maximum is
  // within it.
  it('finds FAA Fig. 5-3 77 lb over the maximum landing weight and nothing else', () => {
    expect(findLoadingViolations(fig51, fig53(100, 50))).toEqual([
      {
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'landing',
        limit: 2950,
        actual: 3027,
        excess: 77,
      },
    ]);
  });

  // Hand-worked: 10 lb more in each baggage area makes 3,047 lb.
  it('finds a station and a combined limit over their maximums, with no phase', () => {
    expect(findLoadingViolations(fig51, fig53(110, 60))).toEqual([
      {
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'landing',
        limit: 2950,
        actual: 3047,
        excess: 97,
      },
      {
        code: 'overStationMaxWeight',
        severity: 'error',
        stationId: 'baggage-a',
        limit: 100,
        actual: 110,
        excess: 10,
      },
      {
        code: 'overCombinedMaxWeight',
        severity: 'error',
        combinedLimitId: 'baggage',
        limit: 160,
        actual: 170,
        excess: 10,
      },
    ]);
  });

  it('finds a fixed weight above its station maximum', () => {
    const profile: AircraftProfile = {
      ...fig51,
      stations: [
        ...fig51.stations,
        {
          type: 'aircraftItem',
          id: 'kit',
          arm: 40,
          maxWeight: 20,
          fixedWeight: 25,
        },
      ],
    };
    expect(findLoadingViolations(profile, fig53(100, 50))).toContainEqual({
      code: 'overStationMaxWeight',
      severity: 'error',
      stationId: 'kit',
      limit: 20,
      actual: 25,
      excess: 5,
    });
  });

  // FAA-H-8083-1B, p. 7-8: at 1,876 lb "the CG is at +32.2, a distance of 0.8
  // inch out of limit" against +33. With no fuel every phase is the same, so
  // zero fuel and ramp warn and takeoff and landing are errors.
  it('finds FAA p. 7-8’s CG 0.8 in forward of the limit in every phase', () => {
    const profile: AircraftProfile = {
      ...fig51,
      basicEmptyWeight: 1876,
      basicEmptyArm: 32.2,
    };
    const violations = findLoadingViolations(profile, {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    expect(violations).toMatchObject([
      {
        code: 'forwardOfLimit',
        severity: 'warning',
        phase: 'zeroFuel',
        category: 'normal',
        limit: 33,
      },
      {
        code: 'forwardOfLimit',
        severity: 'warning',
        phase: 'ramp',
        category: 'normal',
        limit: 33,
      },
      {
        code: 'forwardOfLimit',
        severity: 'error',
        phase: 'takeoff',
        category: 'normal',
        limit: 33,
      },
      {
        code: 'forwardOfLimit',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        limit: 33,
      },
    ]);
    for (const violation of violations) {
      expect(violation.actual).toBeCloseTo(32.2, 10);
      expect(violation.excess).toBeCloseTo(0.8, 10);
    }
  });

  // Hand-worked: 2,000 lb at +41, with 100 lb of fuel in a tank at +10. The
  // ramp CG is 83,000 / 2,100 = +39.52, forward of the +40 limit. Start and
  // taxi takes 60 lb, so takeoff is 82,400 / 2,040 = +40.39.
  describe('CG by phase', () => {
    const noseTank: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2000,
      basicEmptyArm: 41,
      maxRampWeight: 2500,
      maxTakeoffWeight: 2500,
      maxLandingWeight: 2500,
      stations: [{ type: 'cargo', id: 'tail', arm: 100 }],
      fuelTanks: [{ id: 'nose', arm: 10, capacity: 100, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1500, arm: 40 },
            { weight: 2500, arm: 40 },
          ],
          aftLimits: [
            { weight: 1500, arm: 46 },
            { weight: 2500, arm: 46 },
          ],
        },
      ],
    };
    const loading = (fuel: number, tail: number): Loading => ({
      installedEquipmentIds: [],
      loads: [{ stationId: 'tail', kind: 'object', weight: tail }],
      fuelLoads: [{ tankId: 'nose', weight: fuel, basis: 'usable' }],
      startAndTaxiFuel: 60,
      fuelBurned: 40,
    });

    it('warns of a ramp CG out of limits while takeoff is within', () => {
      expect(findLoadingViolations(noseTank, loading(100, 0))).toEqual([
        {
          code: 'forwardOfLimit',
          severity: 'warning',
          phase: 'ramp',
          category: 'normal',
          limit: 40,
          actual: 83000 / 2100,
          excess: 40 - 83000 / 2100,
        },
      ]);
    });

    // Hand-worked: 100 lb at +100 puts zero fuel at 92,000 / 2,100 = +43.81.
    // The fuel brings ramp to 93,000 / 2,200 = +42.27 and takeoff to
    // 92,400 / 2,140 = +43.18; with all 100 lb used, landing is back at
    // +43.81. An aft limit of +43.5 leaves zero fuel and landing aft of it.
    it('warns at zero fuel and errs at landing for an aft CG', () => {
      const profile: AircraftProfile = {
        ...noseTank,
        cgEnvelopes: [
          {
            category: 'normal',
            forwardLimits: [{ weight: 2500, arm: 40 }],
            aftLimits: [{ weight: 2500, arm: 43.5 }],
          },
        ],
      };
      const zeroFuelArm = 92000 / 2100;
      const violations = findLoadingViolations(profile, loading(100, 100));

      expect(violations).toMatchObject([
        {
          code: 'aftOfLimit',
          severity: 'warning',
          phase: 'zeroFuel',
          limit: 43.5,
        },
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'landing',
          limit: 43.5,
        },
      ]);
      expect(violations[0]?.actual).toBe(zeroFuelArm);
      expect(violations[0]?.excess).toBe(zeroFuelArm - 43.5);
      expect(violations[1]?.actual).toBeCloseTo(zeroFuelArm, 10);
      expect(violations[1]?.excess).toBeCloseTo(zeroFuelArm - 43.5, 10);
    });
  });

  // Hand-worked: everything at +45, a normal envelope topping out at
  // 2,550 lb, a utility envelope topping out at 2,200 lb, a 2,558 lb ramp
  // limit and a 2,450 lb zero-fuel limit.
  describe('normal and utility envelopes', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2450,
      basicEmptyArm: 45,
      maxRampWeight: 2558,
      maxTakeoffWeight: 2550,
      maxLandingWeight: 2550,
      maxZeroFuelWeight: 2450,
      stations: [],
      fuelTanks: [{ id: 'main', arm: 45, capacity: 200, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1950, arm: 35 },
            { weight: 2550, arm: 41 },
          ],
          aftLimits: [
            { weight: 1950, arm: 47.3 },
            { weight: 2550, arm: 47.3 },
          ],
        },
        {
          category: 'utility',
          forwardLimits: [
            { weight: 1950, arm: 35 },
            { weight: 2200, arm: 37.5 },
          ],
          aftLimits: [
            { weight: 1950, arm: 46 },
            { weight: 2200, arm: 46 },
          ],
        },
      ],
    };
    const loading = (fuel: number): Loading => ({
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: fuel, basis: 'usable' }],
      startAndTaxiFuel: 8,
      fuelBurned: 50,
    });

    // Zero fuel 2,450, ramp 2,559, takeoff 2,551, landing 2,501. The ramp CG
    // is checked at each envelope's top and is within both.
    it('lists every broken limit, in order, one pound over', () => {
      expect(findLoadingViolations(profile, loading(109))).toEqual([
        {
          code: 'aboveEnvelope',
          severity: 'warning',
          phase: 'zeroFuel',
          category: 'utility',
          limit: 2200,
          actual: 2450,
          excess: 250,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'ramp',
          limit: 2558,
          actual: 2559,
          excess: 1,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'takeoff',
          limit: 2550,
          actual: 2551,
          excess: 1,
        },
        {
          code: 'aboveEnvelope',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 2550,
          actual: 2551,
          excess: 1,
        },
        {
          code: 'aboveEnvelope',
          severity: 'error',
          phase: 'takeoff',
          category: 'utility',
          limit: 2200,
          actual: 2551,
          excess: 351,
        },
        {
          code: 'aboveEnvelope',
          severity: 'error',
          phase: 'landing',
          category: 'utility',
          limit: 2200,
          actual: 2501,
          excess: 301,
        },
      ]);
    });

    it('finds the zero-fuel weight over its maximum', () => {
      expect(
        findLoadingViolations(
          { ...profile, maxZeroFuelWeight: 2449 },
          loading(108),
        ),
      ).toContainEqual({
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'zeroFuel',
        limit: 2449,
        actual: 2450,
        excess: 1,
      });
    });

    // Hand-worked: a 2,551 lb empty weight with no zero-fuel limit. Zero fuel
    // is checked against maximum takeoff weight and is over it, but takeoff,
    // always at least zero-fuel weight, reports the excess.
    it('leaves a zero-fuel weight with no zero-fuel limit to the other phases', () => {
      const { maxZeroFuelWeight: _, ...noZeroFuelLimit } = profile;
      const heavy: AircraftProfile = {
        ...noZeroFuelLimit,
        basicEmptyWeight: 2551,
      };
      const weightViolations = findLoadingViolations(
        heavy,
        loading(108),
      ).filter(({ code }) => code === 'overMaxWeight');

      expect(weightViolations).toEqual([
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'ramp',
          limit: 2558,
          actual: 2659,
          excess: 101,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'takeoff',
          limit: 2550,
          actual: 2651,
          excess: 101,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'landing',
          limit: 2550,
          actual: 2601,
          excess: 51,
        },
      ]);
    });

    it('finds nothing in a legal normal-category loading', () => {
      expect(
        findLoadingViolations(
          { ...profile, cgEnvelopes: profile.cgEnvelopes.slice(0, 1) },
          loading(108),
        ),
      ).toEqual([]);
    });
  });

  describe('gear up', () => {
    const phase = (weight: number, moment: number): LoadingPhase => ({
      weight,
      moment,
      arm: moment / weight,
    });

    // Cessna 1978 Model R182 POH, p. 2-7: maximum takeoff and landing weight
    // 3,100 lb; CG range forward 33.0 at 2,250 lb or less, 35.5 at 2,700 lb
    // and 40.9 at 3,100 lb, aft 47.0 at all weights; "Moment Change Due To
    // Retracting Landing Gear: +3052 lb.-ins." Fig. 6-5 (p. 6-10): empty
    // weight 1,808 lb at 62.0 moment/1000, ramp 3,112 lb at 139.5.
    const r182: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1808,
      basicEmptyArm: 62000 / 1808,
      maxRampWeight: 3112,
      maxTakeoffWeight: 3100,
      maxLandingWeight: 3100,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2250, arm: 33.0 },
            { weight: 2700, arm: 35.5 },
            { weight: 3100, arm: 40.9 },
          ],
          aftLimits: [
            { weight: 2250, arm: 47.0 },
            { weight: 3100, arm: 47.0 },
          ],
        },
      ],
      gearRetractionMomentChange: 3052,
    };

    // Fig. 6-5: zero fuel is the ramp less 450 lb of fuel at 21.6
    // moment/1000, and takeoff is 3,100 lb at 138.9. The landing, 300 lb of
    // that fuel burned at its 48.0 in, is ours.
    const fig65: LoadingPhases = {
      zeroFuel: phase(2662, 117900),
      ramp: phase(3112, 139500),
      takeoff: phase(3100, 138900),
      landing: phase(2800, 124500),
    };

    it('finds nothing in the Cessna R182 sample loading', () => {
      expect(findViolations(r182, fig65, [])).toEqual([]);
    });

    // Ours from here: R182 limits, loadings near them.
    it('finds a takeoff CG within gear down and aft of the limit gear up', () => {
      const phases = { ...fig65, takeoff: phase(2800, 128800) };

      expect(findViolations(r182, phases, [])).toEqual([
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 131852 / 2800,
          excess: 131852 / 2800 - 47,
          isGearUp: true,
        },
      ]);
      expect(131852 / 2800 - 47).toBeCloseTo(0.09, 10);
    });

    it('finds a landing CG forward of the limit gear up for a negative moment change', () => {
      const profile = { ...r182, gearRetractionMomentChange: -3052 };
      const phases = { ...fig65, landing: phase(3100, 128650) };

      const violations = findViolations(profile, phases, []);

      expect(violations).toHaveLength(1);
      expect(violations[0]).toMatchObject({
        code: 'forwardOfLimit',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        actual: 125598 / 3100,
        isGearUp: true,
      });
      expect(violations[0]?.limit).toBeCloseTo(40.9, 10);
      expect(violations[0]?.excess).toBeCloseTo(0.384516, 6);
    });

    it('finds a CG out of limits both gear down and gear up, gear down first', () => {
      const phases = { ...fig65, takeoff: phase(3100, 146320) };

      expect(findViolations(r182, phases, [])).toEqual([
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 146320 / 3100,
          excess: 146320 / 3100 - 47,
        },
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 149372 / 3100,
          excess: 149372 / 3100 - 47,
          isGearUp: true,
        },
      ]);
    });

    it('checks only takeoff and landing gear up', () => {
      // 46.5 in at zero fuel and ramp would be aft of 47.0 gear up.
      const phases = {
        ...fig65,
        zeroFuel: phase(2662, 2662 * 46.5),
        ramp: phase(3100, 3100 * 46.5),
      };

      expect(findViolations(r182, phases, [])).toEqual([]);
    });

    it('adds nothing gear up above the envelope', () => {
      const phases = { ...fig65, takeoff: phase(3150, 3150 * 44) };

      expect(findViolations(r182, phases, []).map(({ code }) => code)).toEqual([
        'overMaxWeight',
        'aboveEnvelope',
      ]);
    });

    it('checks nothing gear up when the profile has no moment change', () => {
      const { gearRetractionMomentChange: _change, ...profile } = r182;
      const phases = { ...fig65, takeoff: phase(2800, 128800) };

      expect(findViolations(profile, phases, [])).toEqual([]);
    });
  });
});

// MD 500 RFM CSP-HE/HS-1, Table 6-1 (p. 6-1) and Fig. 6-1 (p. 6-2). The CG
// envelope is ours, at the table's widest, 97 to 106 in, so only lateral
// limits break.
const md500: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1138,
  basicEmptyArm: 125965 / 1138,
  basicEmptyLateralArm: -0.5,
  maxRampWeight: 2550,
  maxTakeoffWeight: 2550,
  maxLandingWeight: 2550,
  stations: [],
  fuelTanks: [],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 1000, arm: 97 },
        { weight: 2550, arm: 97 },
      ],
      aftLimits: [
        { weight: 1000, arm: 106 },
        { weight: 2550, arm: 106 },
      ],
    },
  ],
  lateralEnvelopes: [
    {
      category: 'normal',
      bands: [
        {
          maxWeight: 2000,
          leftLimits: [
            { arm: 104, lateralArm: -3 },
            { arm: 106, lateralArm: -1 },
          ],
          rightLimits: [
            { arm: 104, lateralArm: 5 },
            { arm: 106, lateralArm: 3 },
          ],
        },
        {
          maxWeight: 2200,
          leftLimits: [
            { arm: 104, lateralArm: -3 },
            { arm: 105, lateralArm: -1 },
          ],
          rightLimits: [
            { arm: 104, lateralArm: 4 },
            { arm: 105, lateralArm: 3 },
          ],
        },
        {
          maxWeight: 2400,
          leftLimits: [{ arm: 104, lateralArm: -3 }],
          rightLimits: [{ arm: 104, lateralArm: 3 }],
        },
        {
          maxWeight: 2550,
          leftLimits: [{ arm: 104, lateralArm: -3 }],
          rightLimits: [{ arm: 104, lateralArm: 3 }],
        },
      ],
    },
  ],
};

const lateralPhase = (
  weight: number,
  arm: number,
  lateralArm: number,
): LoadingPhase => ({
  weight,
  moment: weight * arm,
  arm,
  lateralMoment: weight * lateralArm,
  lateralArm,
});

const everyPhaseAt = (
  weight: number,
  arm: number,
  lateralArm: number,
): LoadingPhases => {
  const at = lateralPhase(weight, arm, lateralArm);
  return { zeroFuel: at, ramp: at, takeoff: at, landing: at };
};

const lateralOrEnvelope = (violations: readonly Violation[]) =>
  violations.filter(
    (violation): violation is LateralEnvelopeViolation | EnvelopeViolation =>
      'category' in violation,
  );

const lateralOnly = (violations: readonly Violation[]) =>
  violations.filter(
    (violation): violation is LateralEnvelopeViolation =>
      violation.code === 'leftOfLimit' ||
      violation.code === 'rightOfLimit' ||
      violation.code === 'aboveLateralEnvelope',
  );

describe('findViolations: lateral envelopes', () => {
  it('finds a lateral CG left of a tapered limit in every phase, warnings before takeoff', () => {
    // At 2,100 lb and 104.5 in the left limit is -2.0 in.
    expect(findViolations(md500, everyPhaseAt(2100, 104.5, -2.5), [])).toEqual(
      (['zeroFuel', 'ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'leftOfLimit',
        severity:
          phase === 'zeroFuel' || phase === 'ramp' ? 'warning' : 'error',
        phase,
        category: 'normal',
        limit: -2,
        actual: -2.5,
        excess: 0.5,
      })),
    );
  });

  it('finds an error at zero fuel when the profile limits the CG there', () => {
    expect(
      findViolations(
        { ...md500, isCgLimitedAtZeroFuel: true },
        everyPhaseAt(2100, 104.5, -2.5),
        [],
      ).map(({ severity }) => severity),
    ).toEqual(['error', 'warning', 'error', 'error']);
  });

  it('finds a zero fuel weight above the envelopes an error when the profile limits the CG there', () => {
    const phases = everyPhaseAt(2100, 104.5, 0);
    const find = (profile: AircraftProfile) =>
      findViolations(
        profile,
        { ...phases, zeroFuel: lateralPhase(2551, 104.5, 0) },
        [],
      )
        .filter(({ code }) => code.startsWith('above'))
        .map(({ code, severity }) => [code, severity]);
    expect(find(md500)).toEqual([
      ['aboveEnvelope', 'warning'],
      ['aboveLateralEnvelope', 'warning'],
    ]);
    expect(find({ ...md500, isCgLimitedAtZeroFuel: true })).toEqual([
      ['aboveEnvelope', 'error'],
      ['aboveLateralEnvelope', 'error'],
    ]);
  });

  it('finds a lateral CG right of the limit', () => {
    const [violation] = findViolations(
      md500,
      everyPhaseAt(2100, 104.5, 3.6),
      [],
    );
    expect(violation?.code).toBe('rightOfLimit');
    expect(violation?.limit).toBe(3.5);
    expect(violation?.excess).toBeCloseTo(0.1, 10);
  });

  // Every comparison with NaN is false, so a NaN CG would find no violation.
  it('throws for a phase with a NaN CG arm or lateral CG arm, or a negative weight', () => {
    const phases = everyPhaseAt(2100, 104.5, -2);
    const takeoff = lateralPhase(2100, 104.5, -2);
    expect(() =>
      findViolations(
        md500,
        { ...phases, takeoff: { ...takeoff, arm: Number.NaN } },
        [],
      ),
    ).toThrow(new RangeError('CG arm NaN is not a finite number'));
    expect(() =>
      findViolations(
        md500,
        { ...phases, landing: { ...takeoff, lateralArm: Number.NaN } },
        [],
      ),
    ).toThrow(new RangeError('Lateral CG arm NaN is not a finite number'));
    expect(() =>
      findViolations(
        md500,
        { ...phases, zeroFuel: { ...takeoff, weight: -100 } },
        [],
      ),
    ).toThrow(new RangeError('Weight -100 is not zero or more'));
  });

  it('treats an empty list of lateral envelopes as none', () => {
    const at: LoadingPhase = { weight: 2100, moment: 2100 * 104, arm: 104 };
    const phases: LoadingPhases = {
      zeroFuel: at,
      ramp: at,
      takeoff: at,
      landing: at,
    };
    expect(
      findViolations({ ...md500, lateralEnvelopes: [] }, phases, []),
    ).toEqual([]);
  });

  it('finds nothing on the limit or forward of the taper', () => {
    expect(findViolations(md500, everyPhaseAt(2100, 104.5, -2), [])).toEqual(
      [],
    );
    expect(findViolations(md500, everyPhaseAt(2100, 103, -2.5), [])).toEqual(
      [],
    );
  });

  it('puts the lateral check after the CG envelope', () => {
    const violations = findViolations(
      md500,
      everyPhaseAt(2100, 106.5, -1.5),
      [],
    );
    expect(
      lateralOrEnvelope(violations)
        .filter(({ phase }) => phase === 'takeoff')
        .map(({ code }) => code),
    ).toEqual(['aftOfLimit', 'leftOfLimit']);
  });

  it('finds a weight above a lateral envelope, and checks a ramp above it at its top', () => {
    const lowTop: AircraftProfile = {
      ...md500,
      lateralEnvelopes: md500.lateralEnvelopes?.map((envelope) =>
        'bands' in envelope
          ? { ...envelope, bands: envelope.bands.slice(0, 3) }
          : envelope,
      ),
    };
    const violations = findViolations(
      lowTop,
      everyPhaseAt(2450, 100, -3.5),
      [],
    );
    expect(
      lateralOnly(violations).map(({ code, phase }) => [phase, code]),
    ).toEqual([
      ['zeroFuel', 'aboveLateralEnvelope'],
      ['ramp', 'leftOfLimit'],
      ['takeoff', 'aboveLateralEnvelope'],
      ['landing', 'aboveLateralEnvelope'],
    ]);
    expect(violations[2]).toEqual({
      code: 'aboveLateralEnvelope',
      severity: 'error',
      phase: 'takeoff',
      category: 'normal',
      limit: 2400,
      actual: 2450,
      excess: 50,
    });
  });

  it('checks weight bands again with the gear retracted', () => {
    // Ours: +1,050 lb-in moves 2,100 lb from 104.0 to 104.5 in.
    const retractable = { ...md500, gearRetractionMomentChange: 1050 };
    const violations = findViolations(
      retractable,
      everyPhaseAt(2100, 104, -2.5),
      [],
    );
    expect(violations).toEqual(
      (['takeoff', 'landing'] as const).map((phase) => ({
        code: 'leftOfLimit',
        severity: 'error',
        phase,
        category: 'normal',
        limit: -2,
        actual: -2.5,
        excess: expect.closeTo(0.5, 10) as number,
        isGearUp: true,
      })),
    );
  });

  it('does not check lines by weight again with the gear retracted', () => {
    const byWeight: AircraftProfile = {
      ...md500,
      gearRetractionMomentChange: 1050,
      lateralEnvelopes: [
        {
          category: 'normal',
          leftLimits: [
            { weight: 1000, lateralArm: -2 },
            { weight: 2550, lateralArm: -2 },
          ],
          rightLimits: [
            { weight: 1000, lateralArm: 2 },
            { weight: 2550, lateralArm: 2 },
          ],
        },
      ],
    };
    const violations = findViolations(
      byWeight,
      everyPhaseAt(2100, 104, -2.5),
      [],
    );
    expect(violations).toHaveLength(4);
    expect(violations.some((violation) => 'isGearUp' in violation)).toBe(false);
  });

  it('throws for a phase with no lateral CG', () => {
    const at: LoadingPhase = { weight: 2100, moment: 2100 * 104, arm: 104 };
    expect(() =>
      findViolations(
        md500,
        { zeroFuel: at, ramp: at, takeoff: at, landing: at },
        [],
      ),
    ).toThrow(RangeError);
  });

  describe('FAA Figs. 8-3 to 8-6', () => {
    // FAA-H-8083-1B, Fig. 8-1 (p. 8-2). The lateral offset moment envelope is
    // Fig. 8-3, its corners read from the chart grid: no value is printed.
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
        {
          id: 'main',
          arm: 96,
          lateralArm: -8.4,
          capacity: 300,
          unusableFuel: 12,
        },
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

    it('finds Fig. 8-4 within, before and after the 26 gal of the first leg', () => {
      const violations = findLoadingViolations(helicopter, {
        installedEquipmentIds: [],
        loads: [
          { stationId: 'pilot', kind: 'person', weight: 200 },
          { stationId: 'passenger', kind: 'person', weight: 170 },
        ],
        fuelLoads: [{ tankId: 'main', weight: 288, basis: 'usable' }],
        startAndTaxiFuel: 0,
        fuelBurned: 156,
      });
      expect(lateralOnly(violations)).toEqual([]);
    });

    it('finds Fig. 8-5 too far right: 1,877 lb at +1,900.2 lb-in', () => {
      const violations = lateralOnly(
        findLoadingViolations(helicopter, {
          installedEquipmentIds: [],
          loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
          fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
          startAndTaxiFuel: 0,
          fuelBurned: 0,
        }),
      );
      expect(
        violations.map(({ code, phase, severity }) => [phase, code, severity]),
      ).toEqual([
        ['zeroFuel', 'rightOfLimit', 'warning'],
        ['ramp', 'rightOfLimit', 'warning'],
        ['takeoff', 'rightOfLimit', 'error'],
        ['landing', 'rightOfLimit', 'error'],
      ]);
      const takeoff = violations[2];
      expect(takeoff?.actual).toBeCloseTo(1900.2 / 1877, 10);
      expect(takeoff?.limit).toBeCloseTo(0.681419494, 8);
      expect(takeoff?.excess).toBeCloseTo(0.330940655, 8);
    });

    it('finds Fig. 8-6 within with the 150 lb passenger', () => {
      const violations = findLoadingViolations(helicopter, {
        installedEquipmentIds: [],
        loads: [
          { stationId: 'pilot', kind: 'person', weight: 200 },
          { stationId: 'passenger', kind: 'person', weight: 150 },
        ],
        fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
        startAndTaxiFuel: 0,
        fuelBurned: 0,
      });
      expect(lateralOnly(violations)).toEqual([]);
    });
  });
});

const findPhaseAndCode = (violation: Violation) => [
  'phase' in violation ? violation.phase : undefined,
  violation.code,
];

describe('findViolations: external loads', () => {
  // The cargo hook kit (MD 500 RFM, sec. 9-5, p. 9-6): 3,000 lb in all, and
  // the limits for 2,550 lb above it. The gear moment change is ours.
  const md500WithHook: AircraftProfile = {
    ...md500,
    maxExternalLoadGrossWeight: 3000,
    gearRetractionMomentChange: 1080,
    stations: [
      {
        type: 'cargoHook',
        id: 'hook',
        arm: 99.3,
        lateralArm: 0,
        maxWeight: 1800,
      },
    ],
  };
  const everyPhaseWithHookLoad = (
    arm: number,
    lateralArm: number,
    externalLoadWeight: number,
  ): LoadingPhases => {
    const at = { ...lateralPhase(2700, arm, lateralArm), externalLoadWeight };
    return { zeroFuel: at, ramp: at, takeoff: at, landing: at };
  };

  it('checks a gear-up CG above the envelope top against the limits there', () => {
    // 105.8 in gear down; 105.8 + 1,080 / 2,700 = 106.2 in gear up.
    const violations = findViolations(
      md500WithHook,
      everyPhaseWithHookLoad(105.8, 0, 300),
      [],
    );

    expect(violations.map(findPhaseAndCode)).toEqual([
      ['takeoff', 'aftOfLimit'],
      ['landing', 'aftOfLimit'],
    ]);
    expect(violations[0]).toMatchObject({
      severity: 'error',
      category: 'normal',
      limit: 106,
      isGearUp: true,
    });
    expect((violations[0] as EnvelopeViolation).excess).toBeCloseTo(0.2, 10);
  });

  it('checks a lateral CG above the lateral envelope top against the limits there', () => {
    const { gearRetractionMomentChange: _, ...gearFixed } = md500WithHook;
    const violations = findViolations(
      gearFixed,
      everyPhaseWithHookLoad(104, -3.5, 300),
      [],
    );

    expect(violations.map(findPhaseAndCode)).toEqual([
      ['zeroFuel', 'leftOfLimit'],
      ['ramp', 'leftOfLimit'],
      ['takeoff', 'leftOfLimit'],
      ['landing', 'leftOfLimit'],
    ]);
    expect(violations[0]).toMatchObject({
      severity: 'warning',
      limit: -3,
      actual: -3.5,
      excess: 0.5,
    });
  });
});

describe('findViolations: aerodromes and destination alternates', () => {
  // Ours: one envelope from +40 to +43.2 between 1,500 and 2,600 lb, the
  // maximum weight at every phase, and 100 lb of nose baggage at +20. Phases
  // as a 2,300 lb ramp that lands at 2,210 lb, then at an alternate 50 lb of
  // fuel on at +20, and another 15 lb.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1800,
    basicEmptyArm: 43,
    maxRampWeight: 2600,
    maxTakeoffWeight: 2600,
    maxLandingWeight: 2600,
    stations: [{ type: 'cargo', id: 'noseBaggage', arm: 20, maxWeight: 100 }],
    fuelTanks: [],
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
  const at = (weight: number, moment: number): LoadingPhase => ({
    weight,
    moment,
    arm: moment / weight,
  });
  const phases: LoadingPhases = {
    zeroFuel: at(2000, 84800),
    ramp: at(2300, 96800),
    takeoff: at(2290, 96600),
    landing: at(2210, 95000),
    alternateLandings: [at(2160, 94000), at(2195, 94700)],
  };

  it("reports each aerodrome's maximum weight and each alternate's CG, marked with the alternate", () => {
    expect(
      findViolations(
        profile,
        {
          ...phases,
          aerodromeMaxWeights: {
            takeoff: 2280,
            landing: 2200,
            alternateLandings: [undefined, 2150],
          },
        },
        [],
      ),
    ).toEqual([
      {
        code: 'overAerodromeMaxWeight',
        severity: 'error',
        phase: 'takeoff',
        limit: 2280,
        actual: 2290,
        excess: 10,
      },
      {
        code: 'overAerodromeMaxWeight',
        severity: 'error',
        phase: 'landing',
        limit: 2200,
        actual: 2210,
        excess: 10,
      },
      {
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 43.2,
        actual: 94000 / 2160,
        excess: 94000 / 2160 - 43.2,
      },
      {
        code: 'overAerodromeMaxWeight',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 1,
        limit: 2150,
        actual: 2195,
        excess: 45,
      },
    ]);
  });

  it('reports the alternates after the phases and before the stations', () => {
    const codes = findViolations(profile, phases, [
      { stationId: 'noseBaggage', kind: 'object', weight: 150 },
    ]).map(({ code }) => code);
    expect(codes).toEqual(['aftOfLimit', 'overStationMaxWeight']);
  });

  it("checks an alternate's CG with the landing gear retracted", () => {
    // 94,700 + 200 lb-in at 2,195 lb is +43.2346, aft of +43.2; the
    // destination's landing, 95,200 lb-in at 2,210 lb, is +43.0769.
    const violations = findViolations(
      { ...profile, gearRetractionMomentChange: 200 },
      { ...phases, alternateLandings: [at(2195, 94700)] },
      [],
    );
    expect(violations).toEqual([
      {
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 43.2,
        actual: 94900 / 2195,
        excess: 94900 / 2195 - 43.2,
        isGearUp: true,
      },
    ]);
  });

  it("leaves an alternate above an envelope's top to the destination's landing", () => {
    const heavy = { ...profile, maxLandingWeight: 2700 };
    const violations = findViolations(
      heavy,
      {
        ...phases,
        landing: at(2650, 2650 * 42),
        alternateLandings: [at(2620, 2620 * 42)],
      },
      [],
    );
    expect(violations.map(({ code }) => code)).toEqual(['aboveEnvelope']);
    expect(violations[0]).not.toHaveProperty('alternateIndex');
  });

  it("reports an alternate's lateral CG outside", () => {
    expect(
      findViolations(
        md500,
        {
          ...everyPhaseAt(2300, 104, 0),
          alternateLandings: [lateralPhase(2300, 104, 3.5)],
        },
        [],
      ),
    ).toEqual([
      {
        code: 'rightOfLimit',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 3,
        actual: 3.5,
        excess: 0.5,
      },
    ]);
  });

  it("reports the whole weight with an external load over an alternate's maximum weight", () => {
    // 2,700 lb in all with 300 lb on the hook: 2,400 lb on the landing gear.
    const hooked = { ...lateralPhase(2700, 104.5, 0), externalLoadWeight: 300 };
    const violations = findViolations(
      { ...md500, maxExternalLoadGrossWeight: 3000 },
      {
        zeroFuel: hooked,
        ramp: hooked,
        takeoff: hooked,
        landing: hooked,
        alternateLandings: [hooked],
        aerodromeMaxWeights: { alternateLandings: [2650] },
      },
      [],
    );
    expect(
      violations.filter(({ code }) => code === 'overAerodromeMaxWeight'),
    ).toEqual([
      {
        code: 'overAerodromeMaxWeight',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 0,
        limit: 2650,
        actual: 2700,
        excess: 50,
      },
    ]);
  });
});

describe('findViolations: maximum landing weight line', () => {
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
  const phase = (weight: number, arm: number): LoadingPhase => ({
    weight,
    moment: weight * arm,
    arm,
  });
  const landingAt = (landing: LoadingPhase): LoadingPhases => ({
    zeroFuel: phase(2830, 139.7),
    ramp: phase(3100, 142),
    takeoff: phase(3100, 142),
    landing,
  });

  it('reports a landing over the line, though under the maximum', () => {
    const phases = findLoadingPhases(profile, loading);
    const limit = findMaxLandingWeightOnLine(line, phases.landing.arm);

    expect(findViolations(profile, phases, loading.loads)).toEqual([
      {
        code: 'overMaxLandingWeightLine',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        limit,
        actual: 3300,
        arm: phases.landing.arm,
        excess: 3300 - limit,
      },
    ]);
    expect(findCategoryBalances(profile, phases, loading.loads)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });

  it('reports nothing for the same loading without a line', () => {
    const { maxLandingWeightLine: _, ...withoutLine } = profile;

    expect(
      findViolations(
        withoutLine,
        findLoadingPhases(withoutLine, loading),
        loading.loads,
      ),
    ).toEqual([]);
  });

  it('reports a landing at 142 in by how far it is over', () => {
    const [violation] = findViolations(
      profile,
      landingAt(phase(3350, 142)),
      [],
    );

    expect(violation?.code).toBe('overMaxLandingWeightLine');
    expect(violation).toHaveProperty(
      'excess',
      3350 - findMaxLandingWeightOnLine(line, 142),
    );
    expect(violation).toHaveProperty('excess', expect.closeTo(52.308, 3));
  });

  it('reports nothing on the line itself', () => {
    expect(findViolations(profile, landingAt(phase(3210, 141.4)), [])).toEqual(
      [],
    );
  });

  it('leaves the line to the maximum landing weight where it reads no lower', () => {
    // Ours: an envelope up to 3,500 lb, so only the maximum weights break.
    const higherEnvelope: AircraftProfile = {
      ...profile,
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2100, arm: 137.8 },
            { weight: 3500, arm: 142 },
          ],
          aftLimits: [
            { weight: 2100, arm: 148.1 },
            { weight: 3500, arm: 148.1 },
          ],
        },
      ],
    };
    const codes = (arm: number) =>
      findViolations(higherEnvelope, landingAt(phase(3450, arm)), [])
        .filter(
          (violation) => 'phase' in violation && violation.phase === 'landing',
        )
        .map(({ code }) => code);

    expect(codes(142.9)).toEqual(['overMaxWeight']);
    expect(codes(142.5)).toEqual(['overMaxWeight', 'overMaxLandingWeightLine']);
  });

  it('reports a hook landing over the line where the maximum landing weight leaves the hook load out', () => {
    // Ours: a 500 lb hook at 142 in and a 3,600 lb maximum gross weight. The
    // landing is 3,450 lb whole with 200 lb on the hook, 3,250 lb on the gear.
    const withHook: AircraftProfile = {
      ...profile,
      maxExternalLoadGrossWeight: 3600,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 142, maxWeight: 500 },
      ],
    };
    const hookLoads: Loading['loads'] = [
      { stationId: 'hook', kind: 'object', weight: 200 },
    ];
    const hookLanding = (arm: number): LoadingPhases =>
      landingAt({ ...phase(3450, arm), externalLoadWeight: 200 });

    for (const arm of [142.7, 142.9]) {
      expect(findViolations(withHook, hookLanding(arm), hookLoads)).toEqual([
        {
          code: 'overMaxLandingWeightLine',
          severity: 'error',
          phase: 'landing',
          category: 'normal',
          limit: 3400,
          actual: 3450,
          arm,
          excess: 50,
        },
      ]);
      expect(
        findCategoryBalances(withHook, hookLanding(arm), hookLoads),
      ).toEqual([{ category: 'normal', isInBalance: false }]);
    }
  });

  it('leaves the line to the maximum landing weight for a landing on a hook profile with no hook load', () => {
    const withHook: AircraftProfile = {
      ...profile,
      maxExternalLoadGrossWeight: 3600,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 142, maxWeight: 500 },
      ],
    };

    expect(
      findViolations(
        withHook,
        landingAt({ ...phase(3450, 142.9), externalLoadWeight: 0 }),
        [],
      ).map(({ code }) => code),
    ).toEqual(['overMaxWeight', 'aboveEnvelope']);
  });

  it('leaves the line out for an envelope the landing is above', () => {
    expect(
      findViolations(profile, landingAt(phase(3450, 142.5)), []).map(
        ({ code }) => code,
      ),
    ).toEqual(['overMaxWeight', 'aboveEnvelope']);
  });

  it('reports the curtailed limit and the line at the CG', () => {
    // Ours: a second category whose forward moment of 3,300 in-lb takes 1 in
    // off forward at 3,300 lb.
    const twoCategories: AircraftProfile = {
      ...profile,
      cgEnvelopes: [
        ...profile.cgEnvelopes,
        ...profile.cgEnvelopes.map((envelope) => ({
          ...envelope,
          category: 'utility',
          curtailment: { forwardMoment: 3300, aftMoment: 0 },
        })),
      ],
    };
    const phases = landingAt({
      weight: 3300,
      moment: 470910,
      arm: 470910 / 3300,
    });
    const limit = findMaxLandingWeightOnLine(line, 470910 / 3300 - 1);

    expect(
      findViolations(twoCategories, phases, []).filter(
        (violation) => 'phase' in violation && violation.phase === 'landing',
      ),
    ).toEqual([
      {
        code: 'overMaxLandingWeightLine',
        severity: 'error',
        phase: 'landing',
        category: 'utility',
        limit,
        uncurtailedLimit: 3400,
        actual: 3300,
        arm: 470910 / 3300,
        excess: 3300 - limit,
      },
    ]);
    expect(findCategoryBalances(twoCategories, phases, [])).toEqual([
      { category: 'normal', isInBalance: true },
      { category: 'utility', isInBalance: false },
    ]);
  });

  it('checks the line gear down only', () => {
    const withGear: AircraftProfile = {
      ...profile,
      gearRetractionMomentChange: -330,
    };
    const phases = findLoadingPhases(withGear, loading);

    expect(findViolations(withGear, phases, loading.loads)).toEqual([
      expect.objectContaining({
        code: 'overMaxLandingWeightLine',
        arm: phases.landing.arm,
      }),
    ]);
  });

  it('reports the line after the maximum weights and before the CG', () => {
    expect(
      findViolations(profile, landingAt(phase(3450, 141.5)), []).map(
        ({ code }) => code,
      ),
    ).toEqual(['overMaxWeight', 'aboveEnvelope']);
    expect(
      findViolations(
        { ...profile, maxLandingWeight: 3300 },
        landingAt(phase(3320, 141.5)),
        [],
      ).map(({ code }) => code),
    ).toEqual(['overMaxWeight', 'overMaxLandingWeightLine', 'forwardOfLimit']);
  });

  it('reports a destination alternate over the line', () => {
    // Ours: the trip and taxi fuel from the main tank, then the aft tank's
    // 40 lb to the alternate. The destination lands at 3,294 lb at 142.04 in,
    // within the line; the alternate at 3,254 lb at 141.63 in, over it, as
    // its CG moves forward faster than the line falls.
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
      alternates: [{ alternateFuel: 40 }],
    };
    const phases = findLoadingPhases(profile, toAlternate);
    const arm = phases.alternateLandings?.[0]?.arm ?? 0;
    const limit = findMaxLandingWeightOnLine(line, arm);

    expect(findViolations(profile, phases, toAlternate.loads)).toEqual([
      {
        code: 'overMaxLandingWeightLine',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        limit,
        actual: 3254,
        arm,
        excess: 3254 - limit,
        alternateIndex: 0,
      },
    ]);
    expect(limit).toBeCloseTo(3243.821, 3);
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

describe('findViolations with floor loads', () => {
  it('reports each load over its floor load after the station limits', () => {
    const loading: Loading = {
      ...floorLoading,
      loads: [
        ...floorLoading.loads,
        { stationId: 'aftHold', kind: 'object', weight: 600 },
      ],
    };
    expect(findLoadingViolations(floorHold, loading)).toEqual([
      {
        code: 'overStationMaxWeight',
        severity: 'error',
        stationId: 'aftHold',
        limit: 565,
        actual: 600,
        excess: 35,
      },
      {
        code: 'overMaxAverageFloorLoad',
        severity: 'error',
        stationId: 'aftHold',
        limit: 100,
        actual: 300,
        excess: 200,
      },
      overFloorLoad,
    ]);
  });

  it('passes a load on its floor limit and leaves one with no contact area unchecked', () => {
    const loading: Loading = {
      ...floorLoading,
      loads: floorLoading.loads.map((load, index) =>
        index === 2 ? { ...load, contactArea: 3 } : load,
      ),
    };
    expect(findLoadingViolations(floorHold, loading)).toEqual([]);
  });

  it('puts every category out of balance for a floor load over its maximum', () => {
    const phases = findLoadingPhases(floorHold, floorLoading);
    expect(findCategoryBalances(floorHold, phases, floorLoading.loads)).toEqual(
      [{ category: 'normal', isInBalance: false }],
    );
  });

  it('does not check an object at a seat against a floor limit', () => {
    const profile: AircraftProfile = {
      ...floorHold,
      stations: [
        ...floorHold.stations,
        { type: 'seat', id: 'jumpSeat', arm: 280 },
      ],
    };
    const loading: Loading = {
      ...floorLoading,
      loads: [
        {
          stationId: 'jumpSeat',
          kind: 'object',
          weight: 150,
          contactArea: 0.5,
        },
      ],
    };
    expect(findLoadingViolations(profile, loading)).toEqual([]);
  });
});

describe('findViolations with minimum weights', () => {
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
  it('finds nothing wrong with the R44 sample loading (POH p. 6-6)', () => {
    const sample: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'right-front', kind: 'person', weight: 170 },
        { stationId: 'left-front', kind: 'person', weight: 170 },
        { stationId: 'right-aft', kind: 'person', weight: 160 },
        { stationId: 'left-aft', kind: 'person', weight: 130 },
        { stationId: 'right-front-baggage', kind: 'object', weight: 10 },
        { stationId: 'left-front-baggage', kind: 'object', weight: 10 },
        { stationId: 'left-aft-baggage', kind: 'object', weight: 10 },
        { stationId: 'accessory-mount', kind: 'object', weight: 5 },
      ],
      fuelLoads: [
        { tankId: 'main', weight: 177, basis: 'usable' },
        { tankId: 'aux', weight: 102, basis: 'usable' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    };
    const phases = findLoadingPhases(r44, sample);

    expect(phases.zeroFuel.weight).toBe(2117.5);
    expect(phases.takeoff.weight).toBe(2396.5);
    expect(findViolations(r44, phases, sample.loads)).toEqual([]);
  });

  it('reports zero fuel weight below the minimum once, as an error, for a light R44 pilot', () => {
    const loading = r44LightPilot();
    const phases = findLoadingPhases(r44, loading);
    const violations = findViolations(r44, phases, loading.loads);

    expect(violations).toEqual([
      {
        code: 'belowMinWeight',
        severity: 'error',
        phase: 'zeroFuel',
        limit: 1550,
        actual: 1542.5,
        excess: 7.5,
      },
      {
        code: 'aftOfLimit',
        severity: 'warning',
        phase: 'zeroFuel',
        category: 'normal',
        limit: 102.5,
        actual: 103.16790923824959,
        excess: 0.6679092382495924,
      },
      {
        code: 'aftOfLimit',
        severity: 'warning',
        phase: 'ramp',
        category: 'normal',
        limit: 102.5,
        actual: 103.37233082706767,
        excess: 0.8723308270676711,
      },
      {
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'takeoff',
        category: 'normal',
        limit: 102.5,
        actual: 103.37233082706767,
        excess: 0.8723308270676711,
      },
      {
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        limit: 102.5,
        actual: 103.22193958664548,
        excess: 0.7219395866454761,
      },
      {
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 102.5,
        actual: 103.16790923824959,
        excess: 0.6679092382495924,
      },
    ]);
    expect(findCategoryBalances(r44, violations)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });

  it('puts every category out of balance for zero fuel weight below the minimum alone', () => {
    const loading = r44LightPilot();
    const phases = findLoadingPhases(r44, loading);
    const belowMinimum = findViolations(r44, phases, loading.loads).filter(
      ({ code }) => code === 'belowMinWeight',
    );

    expect(findCategoryBalances(r44, belowMinimum)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });

  it('holds a weight equal to the minimum within it', () => {
    const loading = r44LightPilot(97.5);
    const phases = findLoadingPhases(r44, loading);

    expect(phases.zeroFuel.weight).toBe(1550);
    expect(
      findViolations(r44, phases, loading.loads).filter(
        ({ code }) => code === 'belowMinWeight',
      ),
    ).toEqual([]);
  });

  it('reports a PIK-20 E pilot below the 55 kg cockpit minimum (§3.4), after the station maximums', () => {
    const loading = pik20eLoading(50, 0, 14.5, 10);
    const violations = findViolations(
      pik20e,
      findLoadingPhases(pik20e, loading),
      loading.loads,
    );

    expect(violations.at(-1)).toEqual({
      code: 'belowStationMinWeight',
      severity: 'error',
      stationId: 'pilot',
      limit: 55,
      actual: 50,
      excess: 5,
    });
    expect(violations.map(({ code, severity }) => [code, severity])).toEqual([
      ['aftOfLimit', 'warning'],
      ['aftOfLimit', 'warning'],
      ['aftOfLimit', 'error'],
      ['aftOfLimit', 'error'],
      ['belowStationMinWeight', 'error'],
    ]);
  });

  it('leaves a 65 kg PIK-20 E pilot to the CG limits, which the 70 kg placard comes from', () => {
    const loading = pik20eLoading(65, 0, 14.5, 10);

    expect(
      findViolations(pik20e, findLoadingPhases(pik20e, loading), loading.loads),
    ).toEqual([
      {
        code: 'aftOfLimit',
        severity: 'warning',
        phase: 'zeroFuel',
        category: 'normal',
        limit: 2.443,
        actual: 2.4616662053694993,
        excess: 0.018666205369499256,
      },
      {
        code: 'aftOfLimit',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        limit: 2.443,
        actual: 2.4547566976489885,
        excess: 0.011756697648988457,
      },
    ]);
  });

  it('works the PIK-20 E sample (§6.3) within every limit', () => {
    const loading = pik20eLoading(78, 60, 14.5, 0);
    const phases = findLoadingPhases(pik20e, loading);

    expect(phases.takeoff.weight).toBe(448.8);
    expect(phases.takeoff.arm).toBe(2.3894607843137257);
    expect(findViolations(pik20e, phases, loading.loads)).toEqual([]);
  });

  it('doesn’t count an object at a seat toward its minimum', () => {
    const loading = pik20eLoading(50, 0, 14.5, 10);
    const withObject = {
      ...loading,
      loads: [
        ...loading.loads,
        { stationId: 'pilot', kind: 'object' as const, weight: 10 },
      ],
    };

    expect(
      findViolations(
        pik20e,
        findLoadingPhases(pik20e, withObject),
        withObject.loads,
      ).filter(({ code }) => code === 'belowStationMinWeight'),
    ).toEqual([
      {
        code: 'belowStationMinWeight',
        severity: 'error',
        stationId: 'pilot',
        limit: 55,
        actual: 50,
        excess: 5,
      },
    ]);
  });
});

describe('findViolations with no CG range', () => {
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
  const violationsOf = (profile: AircraftProfile, loading: Loading) =>
    findViolations(profile, findLoadingPhases(profile, loading), loading.loads);

  it('passes the HADS loadings (g) and (h)', () => {
    expect(violationsOf(trike, crewAndHourOfFuel)).toEqual([]);
    // HADS (5)(h): an 86 kg pilot and 65 litres, 47 kg, of fuel.
    expect(violationsOf(trike, loadingOf([person('front', 86)], 47))).toEqual(
      [],
    );
  });

  // HADS (5)(i): at 262 kg empty, loading (g) is exactly 450 kg.
  it('passes a loading at the maximum weight and breaks one a kilogram over', () => {
    const heavy = { ...trike, basicEmptyWeight: 262 };
    expect(violationsOf(heavy, crewAndHourOfFuel)).toEqual([]);
    expect(
      violationsOf(
        heavy,
        loadingOf([person('front', 86), person('rear', 86)], 17),
      ),
    ).toEqual(
      (['ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'overMaxWeight',
        severity: 'error',
        phase,
        limit: 450,
        actual: 451,
        excess: 1,
      })),
    );
  });

  // Ours: the loading. The cockpit's 240 kg is never broken alone, since
  // 250 kg empty and more than 240 kg in it is over 450 kg.
  it('breaks the cockpit limit only with the maximum weight', () => {
    expect(
      violationsOf(
        trike,
        loadingOf(
          [
            person('front', 100),
            person('rear', 120),
            object('luggageBox', 14),
            object('frontBagLeft', 5),
            object('frontBagRight', 5),
          ],
          0,
        ),
      ),
    ).toEqual([
      ...(['ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'overMaxWeight',
        severity: 'error',
        phase,
        limit: 450,
        actual: 494,
        excess: 44,
      })),
      {
        code: 'overCombinedMaxWeight',
        severity: 'error',
        combinedLimitId: 'cockpit',
        limit: 240,
        actual: 244,
        excess: 4,
      },
    ]);
  });

  // HADS (7)(B): 55 kg minimum in the front seat, which a pilot flying
  // solo from the rear seat leaves empty.
  it.each([
    ['a light pilot', [person('front', 50)], 50, 5],
    ['a pilot in the rear seat', [person('rear', 86)], 0, 55],
  ] as const)(
    'breaks the front seat minimum with %s',
    (_, loads, actual, excess) => {
      expect(violationsOf(trike, loadingOf([...loads], 20))).toEqual([
        {
          code: 'belowStationMinWeight',
          severity: 'error',
          stationId: 'front',
          limit: 55,
          actual,
          excess,
        },
      ]);
    },
  );

  it('throws on an aircraft that has a CG range', () => {
    expect(() => violationsOf(airplane, crewAndHourOfFuel)).toThrow(noRange);
  });

  // With no CG range to compare it with, a NaN arm would otherwise pass.
  it('throws for a phase with a NaN CG arm', () => {
    const phases = findLoadingPhases(trike, crewAndHourOfFuel);
    expect(() =>
      findViolations(
        trike,
        { ...phases, takeoff: { ...phases.takeoff, arm: Number.NaN } },
        crewAndHourOfFuel.loads,
      ),
    ).toThrow(new RangeError('CG arm NaN is not a finite number'));
  });
});
