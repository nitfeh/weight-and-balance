import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Caution,
  type CautionThresholds,
  type EnvelopeCaution,
  type Loading,
  type LoadingPhase,
  type LoadingPhaseName,
  type LoadingPhases,
  type MaxLandingWeightLine,
  findCautions,
  findLoadingPhases,
  findMaxLandingWeightOnLine,
  findViolations,
} from '@/weight-and-balance.js';

const phase = (weight: number, moment: number): LoadingPhase => ({
  weight,
  moment,
  arm: moment / weight,
});

const inPhase =
  (name: LoadingPhaseName) =>
  (caution: Caution): boolean =>
    'phase' in caution && caution.phase === name;

const limitOf = (caution: Caution | undefined): number | undefined =>
  caution !== undefined && 'limit' in caution ? caution.limit : undefined;

const marginOf = (caution: Caution | undefined): number | undefined =>
  caution !== undefined && 'margin' in caution ? caution.margin : undefined;

describe('findCautions', () => {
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

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3), with no fuel used: 3,027 lb and
  // 131,806.2 lb-in, so ramp, takeoff and landing are all at +43.543508.
  // The forward limit there is 33.0 + 7.9 × 777 / 850 = +40.221529, and the
  // aft limit +46.0. Zero fuel is 2,499 lb and 107,201.4 lb-in, +42.897719,
  // 3.102281 from the aft limit.
  const fig53: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 120 },
      { stationId: 'front', kind: 'person', weight: 180 },
      { stationId: 'rear', kind: 'person', weight: 175 },
      { stationId: 'baggage-a', kind: 'object', weight: 100 },
      { stationId: 'baggage-b', kind: 'object', weight: 50 },
    ],
    fuelLoads: [
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 264, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };

  const findFig53Cautions = (thresholds: CautionThresholds) =>
    findCautions(
      fig51,
      findLoadingPhases(fig51, fig53),
      fig53.loads,
      thresholds,
    );

  const fig53Arm = findLoadingPhases(fig51, fig53).takeoff.arm;
  const fig53AftMargin = 46 - fig53Arm;

  it('works the FAA Fig. 5-3 phases this test assumes', () => {
    const { zeroFuel, ramp, takeoff, landing } = findLoadingPhases(
      fig51,
      fig53,
    );

    expect(zeroFuel.weight).toBe(2499);
    expect(zeroFuel.moment).toBeCloseTo(107201.4, 6);
    expect(takeoff.weight).toBe(3027);
    expect(takeoff.moment).toBeCloseTo(131806.2, 6);
    expect(ramp).toEqual(takeoff);
    expect(landing).toEqual(takeoff);
    expect(fig53Arm).toBeCloseTo(43.543508, 6);
    expect(fig53AftMargin).toBeCloseTo(2.456492, 6);
  });

  it('finds every limit of FAA Fig. 5-3 within its threshold', () => {
    expect(
      findFig53Cautions({ cgArm: 3, phaseWeight: 75, stationWeight: 10 }),
    ).toEqual([
      {
        code: 'nearMaxWeight',
        phase: 'ramp',
        limit: 3100,
        actual: 3027,
        margin: 73,
      },
      {
        code: 'nearAftLimit',
        phase: 'ramp',
        category: 'normal',
        limit: 46,
        actual: fig53Arm,
        margin: fig53AftMargin,
      },
      {
        code: 'nearMaxWeight',
        phase: 'takeoff',
        limit: 3100,
        actual: 3027,
        margin: 73,
      },
      {
        code: 'nearEnvelopeTop',
        phase: 'takeoff',
        category: 'normal',
        limit: 3100,
        actual: 3027,
        margin: 73,
      },
      {
        code: 'nearAftLimit',
        phase: 'takeoff',
        category: 'normal',
        limit: 46,
        actual: fig53Arm,
        margin: fig53AftMargin,
      },
      {
        code: 'nearEnvelopeTop',
        phase: 'landing',
        category: 'normal',
        limit: 3100,
        actual: 3027,
        margin: 73,
      },
      {
        code: 'nearAftLimit',
        phase: 'landing',
        category: 'normal',
        limit: 46,
        actual: fig53Arm,
        margin: fig53AftMargin,
      },
      {
        code: 'nearStationMaxWeight',
        stationId: 'baggage-a',
        limit: 100,
        actual: 100,
        margin: 0,
      },
      {
        code: 'nearStationMaxWeight',
        stationId: 'baggage-b',
        limit: 60,
        actual: 50,
        margin: 10,
      },
      {
        code: 'nearCombinedMaxWeight',
        combinedLimitId: 'baggage',
        limit: 160,
        actual: 150,
        margin: 10,
      },
    ]);
  });

  // The text finds Fig. 5-3 "77 pounds overweight for landing" (p. 5-2).
  it('gives no caution for the landing weight, which is a violation', () => {
    const phases = findLoadingPhases(fig51, fig53);

    expect(findViolations(fig51, phases, fig53.loads)).toMatchObject([
      { code: 'overMaxWeight', phase: 'landing' },
    ]);
    expect(
      findFig53Cautions({ phaseWeight: 1000 }).filter(
        (caution) =>
          caution.code === 'nearMaxWeight' && inPhase('landing')(caution),
      ),
    ).toEqual([]);
  });

  it('finds nothing with no thresholds', () => {
    expect(findFig53Cautions({})).toEqual([]);
  });

  it('finds nothing when every margin is wider than its threshold', () => {
    expect(
      findFig53Cautions({ cgArm: 2, phaseWeight: 72, stationWeight: 0 }).map(
        ({ code }) => code,
      ),
    ).toEqual(['nearStationMaxWeight']);
  });

  it('counts a margin equal to its threshold as near', () => {
    expect(
      findFig53Cautions({ phaseWeight: 73 }).map((caution) => [
        caution.code,
        'phase' in caution ? caution.phase : undefined,
      ]),
    ).toEqual([
      ['nearMaxWeight', 'ramp'],
      ['nearMaxWeight', 'takeoff'],
      ['nearEnvelopeTop', 'takeoff'],
      ['nearEnvelopeTop', 'landing'],
    ]);
  });

  it('finds the forward limit too when it is within the threshold', () => {
    // Forward margin 43.543508 − 40.221529 = 3.321979.
    const cautions = findFig53Cautions({ cgArm: 3.4 }).filter(
      inPhase('takeoff'),
    );

    expect(cautions).toMatchObject([
      {
        code: 'nearForwardLimit',
        phase: 'takeoff',
        category: 'normal',
        actual: fig53Arm,
      },
      {
        code: 'nearAftLimit',
        phase: 'takeoff',
        category: 'normal',
        limit: 46,
        actual: fig53Arm,
        margin: fig53AftMargin,
      },
    ]);
    expect(limitOf(cautions[0])).toBeCloseTo(40.221529, 6);
    expect(marginOf(cautions[0])).toBeCloseTo(3.321979, 6);
  });

  it('checks the zero-fuel weight only against a maximum zero-fuel weight', () => {
    // Ours: a 2,500 lb maximum, 1 lb above Fig. 5-3's 2,499 lb.
    const profile = { ...fig51, maxZeroFuelWeight: 2500 };

    expect(
      findCautions(profile, findLoadingPhases(profile, fig53), fig53.loads, {
        phaseWeight: 1,
      }),
    ).toEqual([
      {
        code: 'nearMaxWeight',
        phase: 'zeroFuel',
        limit: 2500,
        actual: 2499,
        margin: 1,
      },
    ]);
  });

  it('finds forward and aft cautions in a narrow envelope, forward first', () => {
    // Ours: limits 40 and 41 in at every weight, a loading at 40.5 in.
    const profile: AircraftProfile = {
      ...fig51,
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2000, arm: 40 },
            { weight: 3100, arm: 40 },
          ],
          aftLimits: [
            { weight: 2000, arm: 41 },
            { weight: 3100, arm: 41 },
          ],
        },
      ],
    };
    const at405 = phase(2800, 2800 * 40.5);
    const phases = {
      zeroFuel: at405,
      ramp: at405,
      takeoff: at405,
      landing: at405,
    };

    expect(
      findCautions(profile, phases, [], { cgArm: 0.5 })
        .filter(inPhase('takeoff'))
        .map((caution) => [caution.code, marginOf(caution)]),
    ).toEqual([
      ['nearForwardLimit', 0.5],
      ['nearAftLimit', 0.5],
    ]);
  });

  describe('gear up', () => {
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

    it('finds the Cessna R182 sample on its takeoff and ramp maximums', () => {
      // The ramp at 3,112 lb is above the envelope's 3,100 lb top, which has
      // no caution at the ramp.
      expect(findCautions(r182, fig65, [], { phaseWeight: 12 })).toEqual([
        {
          code: 'nearMaxWeight',
          phase: 'ramp',
          limit: 3112,
          actual: 3112,
          margin: 0,
        },
        {
          code: 'nearMaxWeight',
          phase: 'takeoff',
          limit: 3100,
          actual: 3100,
          margin: 0,
        },
        {
          code: 'nearEnvelopeTop',
          phase: 'takeoff',
          category: 'normal',
          limit: 3100,
          actual: 3100,
          margin: 0,
        },
      ]);
    });

    it('checks a ramp above the envelope against the CG limits at its top', () => {
      // 139,500 / 3,112 = +44.826478, 3.926478 aft of the +40.9 limit at
      // 3,100 lb and 2.173522 forward of +47.0.
      const cautions = findCautions(r182, fig65, [], { cgArm: 4 }).filter(
        inPhase('ramp'),
      );

      expect(cautions).toEqual([
        {
          code: 'nearForwardLimit',
          phase: 'ramp',
          category: 'normal',
          limit: 40.9,
          actual: 139500 / 3112,
          margin: 139500 / 3112 - 40.9,
        },
        {
          code: 'nearAftLimit',
          phase: 'ramp',
          category: 'normal',
          limit: 47,
          actual: 139500 / 3112,
          margin: 47 - 139500 / 3112,
        },
      ]);
      expect(marginOf(cautions[0])).toBeCloseTo(3.926478, 6);
      expect(marginOf(cautions[1])).toBeCloseTo(2.173522, 6);
    });

    // Ours from here: R182 limits, loadings near them.
    it('finds a takeoff CG near the aft limit gear up only', () => {
      // 2,800 lb at +45.9 is 1.1 in from the aft limit gear down; gear up it
      // is 131,572 / 2,800 = +46.99, 0.01 in from it.
      const phases = { ...fig65, takeoff: phase(2800, 128520) };

      expect(findCautions(r182, phases, [], { cgArm: 0.05 })).toEqual([
        {
          code: 'nearAftLimit',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 131572 / 2800,
          margin: 47 - 131572 / 2800,
          isGearUp: true,
        },
      ]);
      expect(47 - 131572 / 2800).toBeCloseTo(0.01, 10);
    });

    it('gives no gear-up caution for a gear-up violation', () => {
      // 3,100 lb at +41.5 is 0.6 in aft of the forward limit gear down. With
      // the moment change reversed, gear up is 125,598 / 3,100 = +40.515484,
      // forward of it.
      const profile = { ...r182, gearRetractionMomentChange: -3052 };
      const phases = { ...fig65, takeoff: phase(3100, 128650) };

      expect(findViolations(profile, phases, [])).toMatchObject([
        { code: 'forwardOfLimit', phase: 'takeoff', isGearUp: true },
      ]);
      expect(findCautions(profile, phases, [], { cgArm: 1 })).toEqual([
        {
          code: 'nearForwardLimit',
          phase: 'takeoff',
          category: 'normal',
          limit: 40.9,
          actual: 128650 / 3100,
          margin: 128650 / 3100 - 40.9,
        },
      ]);
      expect(128650 / 3100 - 40.9).toBeCloseTo(0.6, 10);
    });

    it('gives no CG caution above the envelope', () => {
      const phases = { ...fig65, takeoff: phase(3150, 3150 * 44) };

      expect(
        findCautions(r182, phases, [], { cgArm: 10 }).filter(
          inPhase('takeoff'),
        ),
      ).toEqual([]);
    });

    it('checks nothing gear up when the profile has no moment change', () => {
      const { gearRetractionMomentChange: _change, ...profile } = r182;
      const phases = { ...fig65, takeoff: phase(2800, 128520) };

      expect(findCautions(profile, phases, [], { cgArm: 0.05 })).toEqual([]);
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

describe('findCautions: lateral envelopes', () => {
  it('finds a lateral CG near a tapered limit in every phase', () => {
    // At 2,100 lb and 104.5 in the left limit is -2.0 in.
    const cautions = findCautions(md500, everyPhaseAt(2100, 104.5, -1.8), [], {
      lateralArm: 0.25,
    });
    expect(cautions).toEqual(
      (['zeroFuel', 'ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'nearLeftLimit',
        phase,
        category: 'normal',
        limit: -2,
        actual: -1.8,
        margin: expect.closeTo(0.2, 10) as number,
      })),
    );
  });

  it('finds a lateral CG near the right limit, and one on it', () => {
    const [near] = findCautions(md500, everyPhaseAt(2100, 104.5, 3.4), [], {
      lateralArm: 0.25,
    });
    expect(near?.code).toBe('nearRightLimit');
    expect(limitOf(near)).toBe(3.5);

    const [onLimit] = findCautions(md500, everyPhaseAt(2100, 104.5, 3.5), [], {
      lateralArm: 0.25,
    });
    expect(marginOf(onLimit)).toBe(0);
  });

  it('gives no lateral caution without a lateral threshold, or past the limit', () => {
    expect(
      findCautions(md500, everyPhaseAt(2100, 104.5, -1.8), [], { cgArm: 0.1 }),
    ).toEqual([]);
    expect(
      findCautions(md500, everyPhaseAt(2100, 104.5, -2.1), [], {
        lateralArm: 0.25,
      }),
    ).toEqual([]);
  });

  it('throws for a phase with no lateral CG, with or without a lateral threshold', () => {
    const at = phase(2100, 2100 * 104);
    const phases: LoadingPhases = {
      zeroFuel: at,
      ramp: at,
      takeoff: at,
      landing: at,
    };
    const noLateralCg = new RangeError(
      'The profile has lateral envelopes but the phase has no lateral CG',
    );
    expect(() => findCautions(md500, phases, [], { cgArm: 0.1 })).toThrow(
      noLateralCg,
    );
    expect(() => findCautions(md500, phases, [], { lateralArm: 0.25 })).toThrow(
      noLateralCg,
    );
  });

  it('treats an empty list of lateral envelopes as none', () => {
    const at = phase(2100, 2100 * 104);
    const phases: LoadingPhases = {
      zeroFuel: at,
      ramp: at,
      takeoff: at,
      landing: at,
    };
    expect(
      findCautions({ ...md500, lateralEnvelopes: [] }, phases, [], {
        cgArm: 0.1,
        lateralArm: 0.25,
      }),
    ).toEqual([]);
  });

  it('throws for a phase with a NaN lateral CG arm', () => {
    const phases = everyPhaseAt(2100, 104.5, -1.8);
    expect(() =>
      findCautions(
        md500,
        {
          ...phases,
          takeoff: { ...phases.takeoff, lateralArm: Number.NaN },
        },
        [],
        { lateralArm: 0.25 },
      ),
    ).toThrow(new RangeError('Lateral CG arm NaN is not a finite number'));
  });

  it('checks weight bands again with the gear retracted', () => {
    // Ours: +1,050 lb-in moves 2,100 lb from 104.0 to 104.5 in.
    const cautions = findCautions(
      { ...md500, gearRetractionMomentChange: 1050 },
      everyPhaseAt(2100, 104, -1.8),
      [],
      { lateralArm: 0.25 },
    );
    expect(
      cautions.map((caution) => [
        'phase' in caution ? caution.phase : undefined,
        caution.code,
      ]),
    ).toEqual([
      ['takeoff', 'nearLeftLimit'],
      ['landing', 'nearLeftLimit'],
    ]);
    expect(cautions.every((caution) => 'isGearUp' in caution)).toBe(true);
  });
});

describe('findCautions: external loads', () => {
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
  // 2,700 lb at 105.4 in, 300 lb of it on the hook: 105.8 in gear up.
  const at = { ...lateralPhase(2700, 105.4, 0), externalLoadWeight: 300 };
  const phases: LoadingPhases = {
    zeroFuel: at,
    ramp: at,
    takeoff: at,
    landing: at,
  };

  it('checks gear-up CG above the envelope top against the limits there', () => {
    const cautions = findCautions(md500WithHook, phases, [], { cgArm: 0.3 });

    expect(cautions.map(({ code }) => code)).toEqual([
      'nearAftLimit',
      'nearAftLimit',
    ]);
    expect(cautions[0]).toMatchObject({
      phase: 'takeoff',
      limit: 106,
      isGearUp: true,
    });
    expect((cautions[0] as EnvelopeCaution).margin).toBeCloseTo(0.2, 10);
  });

  it('gives weight cautions on the weight on the gear and the whole weight, none for the envelope top', () => {
    const cautions = findCautions(md500WithHook, phases, [], {
      phaseWeight: 1000,
    });

    expect(cautions.map(({ code }) => code)).toEqual([
      'nearMaxWeight',
      'nearMaxWeight',
      'nearMaxExternalLoadGrossWeight',
      'nearMaxWeight',
      'nearMaxExternalLoadGrossWeight',
    ]);
    expect(cautions[0]).toEqual({
      code: 'nearMaxWeight',
      phase: 'ramp',
      limit: 2550,
      actual: 2400,
      margin: 150,
    });
    expect(cautions[2]).toEqual({
      code: 'nearMaxExternalLoadGrossWeight',
      phase: 'takeoff',
      limit: 3000,
      actual: 2700,
      margin: 300,
    });
  });
});

describe('findCautions: destination alternates', () => {
  // Ours: one envelope from +40 to +43.2 between 1,500 and 2,600 lb, the
  // maximum weight at every phase. Phases as a 2,300 lb ramp that lands at
  // 2,210 lb, then at an alternate 15 lb of fuel on at +20: 2,195 lb at
  // +43.1435, 0.0565 in from the aft limit.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1800,
    basicEmptyArm: 43,
    maxRampWeight: 2600,
    maxTakeoffWeight: 2600,
    maxLandingWeight: 2600,
    stations: [],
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
  const phases: LoadingPhases = {
    zeroFuel: phase(2000, 84800),
    ramp: phase(2300, 96800),
    takeoff: phase(2290, 96600),
    landing: phase(2210, 95000),
    alternateLandings: [phase(2195, 94700)],
  };

  it("finds an alternate's CG near a limit, marked with the alternate", () => {
    expect(findCautions(profile, phases, [], { cgArm: 0.1 })).toEqual([
      {
        code: 'nearAftLimit',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 43.2,
        actual: 94700 / 2195,
        margin: 43.2 - 94700 / 2195,
      },
    ]);
  });

  it("finds an alternate's CG near a limit with the landing gear retracted", () => {
    // 94,700 − 200 lb-in at 2,195 lb is +43.0524, 0.1476 in from the aft
    // limit with the gear up; the destination stays 0.2 in or more inside.
    expect(
      findCautions(
        { ...profile, gearRetractionMomentChange: -200 },
        phases,
        [],
        { cgArm: 0.15 },
      ),
    ).toEqual([
      {
        code: 'nearAftLimit',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 43.2,
        actual: 94700 / 2195,
        margin: 43.2 - 94700 / 2195,
      },
      {
        code: 'nearAftLimit',
        phase: 'landing',
        alternateIndex: 0,
        category: 'normal',
        limit: 43.2,
        actual: 94500 / 2195,
        margin: 43.2 - 94500 / 2195,
        isGearUp: true,
      },
    ]);
  });

  it("gives no weight caution at an alternate, nor one for an aerodrome's maximum weight", () => {
    // Every phase is within 400 lb of 2,600 lb, and within 5 lb of each
    // aerodrome's maximum weight.
    const withAerodromes = findCautions(
      profile,
      {
        ...phases,
        aerodromeMaxWeights: { landing: 2215, alternateLandings: [2200] },
      },
      [],
      { phaseWeight: 400 },
    );
    expect(withAerodromes).toEqual(
      findCautions(profile, { ...phases, alternateLandings: [] }, [], {
        phaseWeight: 400,
      }),
    );
    expect(withAerodromes.some((caution) => 'alternateIndex' in caution)).toBe(
      false,
    );
  });
});

describe('findCautions: maximum landing weight line', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10): the maximum landing weight runs from 3,210 lb at 141.4 in to
  // 3,400 lb at 142.7 in. From the SR20 excerpt (p. 2-9): seats at 143.5 and
  // 180 in, fuel at 154.9 in. Ours: the empty weight, the other maximums, the
  // tank capacities, an aft tank at 175 in, and an envelope that reaches
  // 3,400 lb.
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

  it('warns of a landing on the line', () => {
    expect(
      findCautions(profile, landingAt(phase(3210, 141.4)), [], {
        phaseWeight: 50,
      }),
    ).toEqual([
      {
        code: 'nearMaxLandingWeightLine',
        phase: 'landing',
        category: 'normal',
        limit: 3210,
        actual: 3210,
        arm: 141.4,
        margin: 0,
      },
    ]);
  });

  it('has no line caution without a phase weight threshold', () => {
    expect(
      findCautions(profile, landingAt(phase(3210, 141.4)), [], {
        stationWeight: 10,
      }),
    ).toEqual([]);
  });

  it('leaves the line to the maximum landing weight where it reads no lower', () => {
    expect(
      findCautions(profile, landingAt(phase(3350, 142.9)), [], {
        phaseWeight: 50,
      }).map(({ code }) => code),
    ).toEqual(['nearMaxWeight', 'nearEnvelopeTop']);
  });

  it('warns of a hook landing near the line where the maximum landing weight leaves the hook load out', () => {
    // Ours: a 500 lb hook at 142 in and a 3,600 lb maximum gross weight. The
    // landing is 3,390 lb whole with 200 lb on the hook, 3,190 lb on the gear.
    const withHook: AircraftProfile = {
      ...profile,
      maxExternalLoadGrossWeight: 3600,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 142, maxWeight: 500 },
      ],
    };

    expect(
      findCautions(
        withHook,
        landingAt({ ...phase(3390, 142.9), externalLoadWeight: 200 }),
        [{ stationId: 'hook', kind: 'object', weight: 200 }],
        { phaseWeight: 20 },
      ),
    ).toEqual([
      {
        code: 'nearMaxLandingWeightLine',
        phase: 'landing',
        category: 'normal',
        limit: 3400,
        actual: 3390,
        arm: 142.9,
        margin: 10,
      },
    ]);
  });

  it('warns at the destination and reports the alternate over the line', () => {
    // Ours: the trip and taxi fuel from the main tank, then the aft tank's
    // 40 lb to the alternate. The destination lands at 3,294 lb at 142.04 in,
    // 9 lb within the line; the alternate is over it.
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
    const limit = findMaxLandingWeightOnLine(line, phases.landing.arm);

    expect(
      findCautions(profile, phases, toAlternate.loads, { phaseWeight: 20 }),
    ).toEqual([
      {
        code: 'nearMaxLandingWeightLine',
        phase: 'landing',
        category: 'normal',
        limit,
        actual: 3294,
        arm: phases.landing.arm,
        margin: limit - 3294,
      },
    ]);
    expect(limit - 3294).toBeCloseTo(9.043, 3);
    expect(
      findViolations(profile, phases, toAlternate.loads).map(
        ({ code }) => code,
      ),
    ).toEqual(['overMaxLandingWeightLine']);
  });

  it('warns of an alternate near the line', () => {
    const phases: LoadingPhases = {
      ...landingAt(phase(3300, 142.1)),
      alternateLandings: [phase(3230, 141.55)],
    };
    const limit = findMaxLandingWeightOnLine(line, 141.55);

    expect(findCautions(profile, phases, [], { phaseWeight: 5 })).toEqual([
      {
        code: 'nearMaxLandingWeightLine',
        phase: 'landing',
        category: 'normal',
        limit,
        actual: 3230,
        arm: 141.55,
        margin: limit - 3230,
        alternateIndex: 0,
      },
    ]);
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

describe('findCautions with floor loads', () => {
  const cautionsFor = (loading: Loading, thresholds: CautionThresholds) =>
    findCautions(
      floorHold,
      findLoadingPhases(floorHold, loading),
      loading.loads,
      thresholds,
    );

  it('gives a floor load near its maximum and a load it could not check, in load order', () => {
    expect(cautionsFor(floorLoading, { floorLoad: 5 })).toEqual([
      {
        code: 'nearMaxFloorLoad',
        stationId: 'sectionA',
        loadIndex: 0,
        limit: 100,
        actual: 100,
        margin: 0,
      },
      { code: 'floorLoadNotChecked', stationId: 'sectionA', loadIndex: 1 },
    ]);
  });

  it('reports a load it could not check with no threshold given', () => {
    expect(cautionsFor(floorLoading, {})).toEqual([
      { code: 'floorLoadNotChecked', stationId: 'sectionA', loadIndex: 1 },
    ]);
  });

  it('gives a station average floor load near its maximum and contact areas over its floor area', () => {
    const loading: Loading = {
      ...floorLoading,
      loads: [
        { stationId: 'aftHold', kind: 'object', weight: 98, contactArea: 1.5 },
        { stationId: 'aftHold', kind: 'object', weight: 98, contactArea: 1.5 },
      ],
    };
    expect(cautionsFor(loading, { floorLoad: 3 })).toEqual([
      {
        code: 'nearMaxAverageFloorLoad',
        stationId: 'aftHold',
        limit: 100,
        actual: 98,
        margin: 2,
      },
      {
        code: 'contactAreaOverFloorArea',
        stationId: 'aftHold',
        floorArea: 2,
        contactArea: 3,
      },
    ]);
  });
});

describe('findCautions with minimum weights', () => {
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
  it('cautions a zero fuel weight just above the minimum', () => {
    const loading = r44LightPilot(100);

    expect(
      findCautions(r44, findLoadingPhases(r44, loading), loading.loads, {
        phaseWeight: 5,
      }),
    ).toEqual([
      {
        code: 'nearMinWeight',
        phase: 'zeroFuel',
        limit: 1550,
        actual: 1552.5,
        margin: 2.5,
      },
    ]);
  });

  it('cautions a pilot just above the seat minimum', () => {
    const loading = pik20eLoading(58, 0, 14.5, 10);

    expect(
      findCautions(pik20e, findLoadingPhases(pik20e, loading), loading.loads, {
        stationWeight: 5,
      }),
    ).toEqual([
      {
        code: 'nearStationMinWeight',
        stationId: 'pilot',
        limit: 55,
        actual: 58,
        margin: 3,
      },
    ]);
  });

  it('gives no caution below a minimum, which is a violation', () => {
    const loading = pik20eLoading(50, 0, 14.5, 10);

    expect(
      findCautions(pik20e, findLoadingPhases(pik20e, loading), loading.loads, {
        stationWeight: 10,
      }),
    ).toEqual([]);
  });
});

describe('findCautions with no CG range', () => {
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
  // Ours: the same data on an airplane, which has a CG range.
  const airplane: AircraftProfile = { ...trike, aircraftCategory: 'airplane' };
  const noRange = new RangeError(
    'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
  );

  // HADS (5)(i): at 262 kg empty, loading (g) is exactly 450 kg.
  it('finds the maximum weight with no margin', () => {
    const heavy = { ...trike, basicEmptyWeight: 262 };
    expect(
      findCautions(
        heavy,
        findLoadingPhases(heavy, crewAndHourOfFuel),
        crewAndHourOfFuel.loads,
        { phaseWeight: 5 },
      ),
    ).toEqual(
      (['ramp', 'takeoff', 'landing'] as const).map((phase) => ({
        code: 'nearMaxWeight',
        phase,
        limit: 450,
        actual: 450,
        margin: 0,
      })),
    );
  });

  it('throws on an aircraft that has a CG range', () => {
    expect(() =>
      findCautions(
        airplane,
        findLoadingPhases(airplane, crewAndHourOfFuel),
        crewAndHourOfFuel.loads,
        { phaseWeight: 5 },
      ),
    ).toThrow(noRange);
  });
});
