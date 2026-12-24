import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Load,
  type Loading,
  type LoadingPhase,
  type LoadingPhases,
  checkCgPath,
  findCategoryBalances,
  findLoadingPhases,
  findTemporaryBallast,
  findViolations,
} from '@/weight-and-balance.js';

// Both overloads, which must agree.
const findLoadingBalances = (profile: AircraftProfile, loading: Loading) => {
  const phases = findLoadingPhases(profile, loading);
  const fromPhases = findCategoryBalances(profile, phases, loading.loads);
  const fromViolations = findCategoryBalances(
    profile,
    findViolations(profile, phases, loading.loads),
  );
  expect(fromViolations).toEqual(fromPhases);
  return fromPhases;
};

describe('findCategoryBalances', () => {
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

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3), with no fuel used. The text finds it
  // "properly loaded for takeoff, but 77 pounds overweight for landing"
  // (p. 5-2).
  it('finds FAA Fig. 5-3 out of balance, 77 lb over for landing', () => {
    expect(
      findLoadingBalances(fig51, {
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
      }),
    ).toEqual([{ category: 'normal', isInBalance: false }]);
  });

  // FAA-H-8083-1B, p. 7-8: at 1,876 lb "the CG is at +32.2, a distance of 0.8
  // inch out of limit" against +33: warnings at zero fuel and ramp, errors at
  // takeoff and landing.
  it('finds FAA p. 7-8’s forward CG out of balance', () => {
    expect(
      findLoadingBalances(
        { ...fig51, basicEmptyWeight: 1876, basicEmptyArm: 32.2 },
        {
          installedEquipmentIds: [],
          loads: [],
          fuelLoads: [],
          startAndTaxiFuel: 0,
          fuelBurned: 0,
        },
      ),
    ).toEqual([{ category: 'normal', isInBalance: false }]);
  });

  // Hand-worked: 2,000 lb at +41, with 100 lb of fuel in a tank at +10. The
  // ramp CG is 83,000 / 2,100 = +39.52, forward of the +40 limit, a warning.
  // Start and taxi takes 60 lb, so takeoff is 82,400 / 2,040 = +40.39.
  it('leaves a loading with only a ramp CG warning in balance', () => {
    const noseTank: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2000,
      basicEmptyArm: 41,
      maxRampWeight: 2500,
      maxTakeoffWeight: 2500,
      maxLandingWeight: 2500,
      stations: [],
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
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'nose', weight: 100, basis: 'usable' }],
      startAndTaxiFuel: 60,
      fuelBurned: 40,
    };

    expect(
      findViolations(noseTank, findLoadingPhases(noseTank, loading), []),
    ).toMatchObject([{ phase: 'ramp', severity: 'warning' }]);
    expect(findLoadingBalances(noseTank, loading)).toEqual([
      { category: 'normal', isInBalance: true },
    ]);
  });

  // Hand-worked: 2,000 lb at +46.5, aft of the +46 limit, with 100 lb of fuel
  // in a tank at +10. Takeoff is 94,000 / 2,100 = +44.76 and landing, 40 lb
  // burned, 93,600 / 2,060 = +45.44.
  describe('a CG out of limits at zero fuel alone', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2000,
      basicEmptyArm: 46.5,
      maxRampWeight: 2500,
      maxTakeoffWeight: 2500,
      maxLandingWeight: 2500,
      stations: [{ type: 'cargo', id: 'nose', arm: 10, maxWeight: 100 }],
      fuelTanks: [{ id: 'main', arm: 10, capacity: 100, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 2500, arm: 40 }],
          aftLimits: [{ weight: 2500, arm: 46 }],
        },
      ],
    };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: 100, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 40,
    };

    it.each([
      ['a warning, in balance, with no field', undefined, 'warning', true],
      ['a warning, in balance, when false', false, 'warning', true],
      ['an error, out of balance, when true', true, 'error', false],
    ] as const)('is %s', (_, isCgLimitedAtZeroFuel, severity, isInBalance) => {
      const limited: AircraftProfile = {
        ...profile,
        ...(isCgLimitedAtZeroFuel !== undefined && { isCgLimitedAtZeroFuel }),
      };
      expect(
        findViolations(limited, findLoadingPhases(limited, loading), []),
      ).toMatchObject([{ code: 'aftOfLimit', phase: 'zeroFuel', severity }]);
      expect(findCategoryBalances(limited, loading)).toEqual([
        { category: 'normal', isInBalance },
      ]);
    });

    // 1,000 / 36 lb brings zero fuel to +46: (93,000 + 10w) / (2,000 + w).
    it('is cleared by ballast for the flight limits only when limited', () => {
      const find = (from: AircraftProfile) =>
        findTemporaryBallast(
          from,
          loading,
          'nose',
          'normal',
          'withinFlightLimits',
        );
      expect(find(profile)).toMatchObject({ status: 'found', weight: 0 });
      const limited = find({ ...profile, isCgLimitedAtZeroFuel: true });
      expect(limited.status).toBe('found');
      expect(limited.status === 'found' && limited.weight).toBeCloseTo(
        1000 / 36,
        9,
      );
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
      stations: [{ type: 'cargo', id: 'baggage', arm: 95, maxWeight: 100 }],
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

    // Zero fuel 2,450, ramp 2,558, takeoff 2,550, landing 2,500: above the
    // utility envelope, a warning at zero fuel and errors at takeoff and
    // landing, and within every normal limit.
    it('finds a loading in balance in normal and out in utility', () => {
      expect(
        findLoadingBalances(profile, {
          installedEquipmentIds: [],
          loads: [],
          fuelLoads: [{ tankId: 'main', weight: 108, basis: 'usable' }],
          startAndTaxiFuel: 8,
          fuelBurned: 50,
        }),
      ).toEqual([
        { category: 'normal', isInBalance: true },
        { category: 'utility', isInBalance: false },
      ]);
    });

    it('puts every category out of balance for an error with no category', () => {
      expect(
        findCategoryBalances(profile, [
          {
            code: 'overStationMaxWeight',
            severity: 'error',
            stationId: 'baggage',
            limit: 100,
            actual: 110,
            excess: 10,
          },
        ]),
      ).toEqual([
        { category: 'normal', isInBalance: false },
        { category: 'utility', isInBalance: false },
      ]);
    });

    it('puts every category out of balance over the external-load gross weight', () => {
      expect(
        findCategoryBalances(profile, [
          {
            code: 'overMaxExternalLoadGrossWeight',
            severity: 'error',
            phase: 'takeoff',
            limit: 3000,
            actual: 3078,
            excess: 78,
          },
        ]),
      ).toEqual([
        { category: 'normal', isInBalance: false },
        { category: 'utility', isInBalance: false },
      ]);
    });

    it('finds every category in balance with no violations', () => {
      expect(findCategoryBalances(profile, [])).toEqual([
        { category: 'normal', isInBalance: true },
        { category: 'utility', isInBalance: true },
      ]);
    });

    // A misspelt category must not drop the error: it can't be matched to
    // one envelope, so it counts against them all.
    it('puts every category out of balance for an error in a category no envelope has', () => {
      expect(
        findCategoryBalances(profile, [
          {
            code: 'leftOfLimit',
            severity: 'error',
            phase: 'takeoff',
            category: 'Normal',
            limit: -1,
            actual: -1.5,
            excess: 0.5,
          },
        ]),
      ).toEqual([
        { category: 'normal', isInBalance: false },
        { category: 'utility', isInBalance: false },
      ]);
    });

    it('leaves every category in balance for a warning in a category no envelope has', () => {
      expect(
        findCategoryBalances(profile, [
          {
            code: 'leftOfLimit',
            severity: 'warning',
            phase: 'zeroFuel',
            category: 'Normal',
            limit: -1,
            actual: -1.5,
            excess: 0.5,
          },
        ]),
      ).toEqual([
        { category: 'normal', isInBalance: true },
        { category: 'utility', isInBalance: true },
      ]);
    });

    it('puts every category out of balance for a path check in a category no envelope has', () => {
      expect(
        findCategoryBalances(
          profile,
          [],
          [
            { category: 'normal', stretchesOutside: [] },
            {
              category: 'Utility',
              stretchesOutside: [
                { status: 'aftOfLimit', fromFuelUsed: 10, toFuelUsed: 20 },
              ],
            },
          ],
        ),
      ).toEqual([
        { category: 'normal', isInBalance: false },
        { category: 'utility', isInBalance: false },
      ]);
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
    const loads: Load[] = [];

    it('finds the Cessna R182 sample loading in balance', () => {
      expect(findCategoryBalances(r182, fig65, loads)).toEqual([
        { category: 'normal', isInBalance: true },
      ]);
    });

    // Ours: takeoff at 2,800 lb and +46.0, +47.09 gear up.
    it('finds a takeoff CG aft of the limit gear up out of balance', () => {
      const phases = { ...fig65, takeoff: phase(2800, 128800) };

      expect(findViolations(r182, phases, loads)).toMatchObject([
        { code: 'aftOfLimit', severity: 'error', isGearUp: true },
      ]);
      expect(findCategoryBalances(r182, phases, loads)).toEqual([
        { category: 'normal', isInBalance: false },
      ]);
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

describe('findCategoryBalances: lateral envelopes', () => {
  it('puts a category out of balance for a lateral CG out of limits at takeoff', () => {
    expect(
      findCategoryBalances(md500, everyPhaseAt(2100, 104.5, -2.5), []),
    ).toEqual([{ category: 'normal', isInBalance: false }]);
  });

  it('leaves it in balance for a lateral warning at zero fuel alone', () => {
    const phases: LoadingPhases = {
      ...everyPhaseAt(2100, 104, -2.5),
      zeroFuel: lateralPhase(2100, 104.5, -2.5),
    };
    expect(findCategoryBalances(md500, phases, [])).toEqual([
      { category: 'normal', isInBalance: true },
    ]);
  });

  it('puts every category out of balance for a lateral envelope in a category no envelope has', () => {
    const misspelt: AircraftProfile = {
      ...md500,
      lateralEnvelopes: md500.lateralEnvelopes?.map((envelope) => ({
        ...envelope,
        category: 'Normal',
      })),
    };
    expect(
      findCategoryBalances(misspelt, everyPhaseAt(2100, 104.5, -2.5), []),
    ).toEqual([{ category: 'normal', isInBalance: false }]);
  });
});

describe('findCategoryBalances: aerodromes and destination alternates', () => {
  // Ours: a normal envelope from +40 to +43.2 and a utility one from +40 to
  // +43.1, both between 1,500 and 2,600 lb, the maximum weight at every
  // phase. An alternate's landing at 2,195 lb and +43.1435 is inside the
  // first and aft of the second.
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
    cgEnvelopes: [43.2, 43.1].map((aftArm, index) => ({
      category: index === 0 ? 'normal' : 'utility',
      forwardLimits: [
        { weight: 1500, arm: 40 },
        { weight: 2600, arm: 40 },
      ],
      aftLimits: [
        { weight: 1500, arm: aftArm },
        { weight: 2600, arm: aftArm },
      ],
    })),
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
    alternateLandings: [at(2195, 94700)],
  };

  it("puts only the alternate's category out of balance for its CG", () => {
    expect(findCategoryBalances(profile, phases, [])).toEqual([
      { category: 'normal', isInBalance: true },
      { category: 'utility', isInBalance: false },
    ]);
  });

  it("puts every category out of balance over an aerodrome's maximum weight", () => {
    expect(
      findCategoryBalances(
        profile,
        {
          ...phases,
          alternateLandings: [at(2195, 2195 * 42)],
          aerodromeMaxWeights: { alternateLandings: [2150] },
        },
        [],
      ),
    ).toEqual([
      { category: 'normal', isInBalance: false },
      { category: 'utility', isInBalance: false },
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

describe('findCategoryBalances with floor loads', () => {
  it('is out of balance for an average floor load over its maximum', () => {
    const loading: Loading = {
      ...floorLoading,
      loads: [{ stationId: 'aftHold', kind: 'object', weight: 201 }],
    };
    expect(findLoadingBalances(floorHold, loading)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });

  it('stays in balance with a load whose floor load is not checked', () => {
    const loading: Loading = {
      ...floorLoading,
      loads: [{ stationId: 'aftHold', kind: 'object', weight: 200 }],
    };
    expect(findLoadingBalances(floorHold, loading)).toEqual([
      { category: 'normal', isInBalance: true },
    ]);
  });
});

describe('findCategoryBalances with no CG range', () => {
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

  it('gives one balance for the whole aircraft, in balance within every limit', () => {
    expect(
      findCategoryBalances(
        trike,
        findLoadingPhases(trike, crewAndHourOfFuel),
        crewAndHourOfFuel.loads,
      ),
    ).toEqual([{ isInBalance: true }]);
  });

  // HADS (5)(i): 262 kg empty, so a kilogram more fuel is over 450 kg.
  it('is out of balance over the maximum weight', () => {
    const heavy = { ...trike, basicEmptyWeight: 262 };
    const loading = loadingOf([person('front', 86), person('rear', 86)], 17);
    expect(
      findCategoryBalances(
        heavy,
        findLoadingPhases(heavy, loading),
        loading.loads,
      ),
    ).toEqual([{ isInBalance: false }]);
  });

  // HADS (7)(B): 55 kg minimum in the front seat.
  it('is out of balance below a seat minimum', () => {
    const loading = loadingOf([person('front', 50)], 20);
    expect(
      findCategoryBalances(
        trike,
        findLoadingPhases(trike, loading),
        loading.loads,
      ),
    ).toEqual([{ isInBalance: false }]);
  });

  it('throws on an aircraft that has a CG range, given violations or phases', () => {
    expect(() => findCategoryBalances(airplane, [])).toThrow(noRange);
    expect(() =>
      findCategoryBalances(
        airplane,
        findLoadingPhases(airplane, crewAndHourOfFuel),
        crewAndHourOfFuel.loads,
      ),
    ).toThrow(noRange);
  });
});

describe('findCategoryBalances with the CG path', () => {
  // Ours: 1,500 lb at +40, a 170 lb pilot at +37 and 120 lb of baggage at +95,
  // 150 lb in a nose tank at 0 burned first and 200 lb in a tank at +80, 250 lb
  // burned. Takeoff is +43.78 and landing +45.34, within +35 to +47, but the
  // CG passes +47 while the nose tank empties: 47.08 at 150 lb used.
  const noseFirst: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1500,
    basicEmptyArm: 40,
    maxRampWeight: 2500,
    maxTakeoffWeight: 2500,
    maxLandingWeight: 2500,
    stations: [
      { type: 'seat', id: 'pilot', arm: 37 },
      { type: 'cargo', id: 'baggage', arm: 95 },
    ],
    fuelTanks: [
      { id: 'nose', arm: 0, capacity: 300, unusableFuel: 0 },
      { id: 'tail', arm: 80, capacity: 300, unusableFuel: 0 },
    ],
    burnSequence: [{ tankIds: ['nose'] }, { tankIds: ['tail'] }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1000, arm: 35 },
          { weight: 2500, arm: 35 },
        ],
        aftLimits: [
          { weight: 1000, arm: 47 },
          { weight: 2500, arm: 47 },
        ],
      },
    ],
  };
  const noseFirstLoading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'pilot', kind: 'person', weight: 170 },
      { stationId: 'baggage', kind: 'object', weight: 120 },
    ],
    fuelLoads: [
      { tankId: 'nose', weight: 150, basis: 'usable' },
      { tankId: 'tail', weight: 200, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 250,
  };

  it('finds a loading out of balance when its CG leaves the limits in flight', () => {
    expect(findCategoryBalances(noseFirst, noseFirstLoading)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });

  it('agrees from the violations and the CG path checks', () => {
    const phases = findLoadingPhases(noseFirst, noseFirstLoading);
    const violations = findViolations(
      noseFirst,
      phases,
      noseFirstLoading.loads,
    );
    expect(violations).toEqual([]);
    expect(
      findCategoryBalances(
        noseFirst,
        violations,
        checkCgPath(noseFirst, noseFirstLoading),
      ),
    ).toEqual([{ category: 'normal', isInBalance: false }]);
  });

  // The forms without the path judge the phases alone, and say so.
  it('leaves the path out from the phases or the violations alone', () => {
    const phases = findLoadingPhases(noseFirst, noseFirstLoading);
    expect(
      findCategoryBalances(noseFirst, phases, noseFirstLoading.loads),
    ).toEqual([{ category: 'normal', isInBalance: true }]);
  });

  // The pilot 14 in left: -2,380 lb-in, -1.18 in at takeoff (2,020 lb) and
  // -1.34 in at landing (1,770 lb), left of ±1 in limits all the way.
  // The lateral envelope's category is misspelt: it counts against every
  // category rather than none.
  it('finds a loading out of balance against a lateral envelope in a category no envelope has', () => {
    const misspelt: AircraftProfile = {
      ...noseFirst,
      basicEmptyLateralArm: 0,
      stations: [
        { type: 'seat', id: 'pilot', arm: 37, lateralArm: -14 },
        { type: 'cargo', id: 'baggage', arm: 95, lateralArm: 0 },
      ],
      fuelTanks: [
        { id: 'nose', arm: 0, lateralArm: 0, capacity: 300, unusableFuel: 0 },
        { id: 'tail', arm: 80, lateralArm: 0, capacity: 300, unusableFuel: 0 },
      ],
      lateralEnvelopes: [
        {
          category: 'Normal',
          leftLimits: [
            { weight: 1000, lateralArm: -1 },
            { weight: 2500, lateralArm: -1 },
          ],
          rightLimits: [
            { weight: 1000, lateralArm: 1 },
            { weight: 2500, lateralArm: 1 },
          ],
        },
      ],
    };
    const loading: Loading = {
      ...noseFirstLoading,
      loads: [{ stationId: 'pilot', kind: 'person', weight: 170 }],
    };
    expect(checkCgPath(misspelt, loading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [],
        lateralStretchesOutside: [
          { status: 'leftOfLimit', fromFuelUsed: 0, toFuelUsed: 250 },
        ],
      },
    ]);
    expect(findCategoryBalances(misspelt, loading)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
    expect(findLoadingBalances(misspelt, loading)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });

  it('finds a loading that stays within in balance', () => {
    expect(
      findCategoryBalances(noseFirst, {
        ...noseFirstLoading,
        loads: [{ stationId: 'pilot', kind: 'person', weight: 170 }],
      }),
    ).toEqual([{ category: 'normal', isInBalance: true }]);
  });

  // With 60 lb of baggage the ramp is +42.30, aft of a +42 limit. Burning
  // the tail tank at +80 first, in taxi, brings the CG forward to +42 after
  // (moment − 42 × weight) / 38 lb, so a little more start and taxi fuel than
  // that takes off within: a stretch in taxi alone is a warning, as the ramp
  // is, and leaves the loading in balance.
  it('leaves a stretch in taxi alone in balance, as the ramp is', () => {
    const loading: Loading = {
      ...noseFirstLoading,
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 170 },
        { stationId: 'baggage', kind: 'object', weight: 60 },
      ],
      burnSequence: [{ tankIds: ['tail'] }, { tankIds: ['nose'] }],
      fuelBurned: 0,
    };
    const ramp = findLoadingPhases(noseFirst, loading).ramp;
    const aftLimit = 42;
    const taxiFuel = (ramp.moment - aftLimit * ramp.weight) / (80 - aftLimit);
    const profile: AircraftProfile = {
      ...noseFirst,
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1000, arm: 35 },
            { weight: 2500, arm: 35 },
          ],
          aftLimits: [
            { weight: 1000, arm: aftLimit },
            { weight: 2500, arm: aftLimit },
          ],
        },
      ],
    };
    const withTaxi: Loading = {
      ...loading,
      startAndTaxiFuel: taxiFuel * 1.001,
    };
    const [check] = checkCgPath(profile, withTaxi);
    expect(check?.stretchesOutside).toHaveLength(1);
    expect(check?.stretchesOutside[0]?.isBeforeTakeoff).toBe(true);
    expect(findCategoryBalances(profile, withTaxi)).toEqual([
      { category: 'normal', isInBalance: true },
    ]);
  });
});
