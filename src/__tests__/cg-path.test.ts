import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type Loading,
  checkCgPath,
  checkLoadingPhases,
  findCategoryBalances,
  findCgPath,
  findLoadingPhases,
} from '@/weight-and-balance.js';

// Hand-worked, as in the loading-phase tests: 1,500 lb at +40, a 200 lb pilot
// at +37 (zero fuel 1,700 lb, 67,400 lb-in), 120 lb of usable fuel in main at
// +48 and 60 lb in aux at +60. 6 lb for start and taxi, 90 lb burned.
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
      forwardLimits: [
        { weight: 1500, arm: 35 },
        { weight: 2000, arm: 35 },
      ],
      aftLimits: [
        { weight: 1500, arm: 50 },
        { weight: 2000, arm: 50 },
      ],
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
const auxFirst: Loading = {
  ...twoTankLoading,
  burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
};

// Aux on a table: +50 up to 30 lb, then 70 lb-in for each pound above.
const tableAux = (lowRows: { weight: number; moment: number }[]) => ({
  ...twoTanks,
  fuelTanks: [
    { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
    {
      id: 'aux',
      capacity: 60,
      unusableFuel: 0,
      momentTable: [
        ...lowRows,
        { weight: 30, moment: 1500 },
        { weight: 60, moment: 3600 },
      ],
    },
  ],
});
const auxTable: AircraftProfile = tableAux([{ weight: 0, moment: 0 }]);

const point = (fuelUsed: number, weight: number, moment: number) => ({
  fuelUsed,
  weight,
  moment,
  arm: moment / weight,
});

const withEnvelopes = (...cgEnvelopes: CgEnvelope[]): AircraftProfile => ({
  ...twoTanks,
  cgEnvelopes,
});
const constantEnvelope = (
  category: string,
  forwardArm: number,
  aftArm: number,
  maxWeight = 2000,
): CgEnvelope => ({
  category,
  forwardLimits: [
    { weight: 1500, arm: forwardArm },
    { weight: maxWeight, arm: forwardArm },
  ],
  aftLimits: [
    { weight: 1500, arm: aftArm },
    { weight: maxWeight, arm: aftArm },
  ],
});

describe('findCgPath', () => {
  it('breaks where aux runs empty', () => {
    expect(findCgPath(twoTanks, auxFirst)).toEqual([
      point(0, 1880, 76760),
      point(6, 1874, 76400),
      point(60, 1820, 73160),
      point(96, 1784, 71432),
    ]);
  });

  it('matches the takeoff and landing phases exactly', () => {
    const phases = findLoadingPhases(twoTanks, auxFirst);
    const path = findCgPath(twoTanks, auxFirst);
    expect(path[1]).toEqual({ fuelUsed: 6, ...phases.takeoff });
    expect(path.at(-1)).toEqual({ fuelUsed: 96, ...phases.landing });
  });

  it('has only ramp, takeoff and landing with fixed arms and no sequence', () => {
    const phases = findLoadingPhases(twoTanks, twoTankLoading);
    expect(findCgPath(twoTanks, twoTankLoading)).toEqual([
      { fuelUsed: 0, ...phases.ramp },
      { fuelUsed: 6, ...phases.takeoff },
      { fuelUsed: 96, ...phases.landing },
    ]);
  });

  // 10 lb from main (main 110), then aux empty at 70, then main again.
  it('breaks at the end of each step, a tank coming back included', () => {
    const loading: Loading = {
      ...twoTankLoading,
      burnSequence: [
        { tankIds: ['main'], weight: 10 },
        { tankIds: ['aux'] },
        { tankIds: ['main'] },
      ],
    };
    expect(findCgPath(twoTanks, loading)).toEqual([
      point(0, 1880, 76760),
      point(6, 1874, 76472),
      point(10, 1870, 76280),
      point(70, 1810, 72680),
      point(96, 1784, 71432),
    ]);
  });

  // Aux reaches its 30 lb row at 30 used, then runs empty at 60.
  it('breaks where a tank reaches a row of its moment table', () => {
    expect(findCgPath(auxTable, auxFirst)).toEqual([
      point(0, 1880, 76760),
      point(6, 1874, 76340),
      point(30, 1850, 74660),
      point(60, 1820, 73160),
      point(96, 1784, 71432),
    ]);
  });

  // Aux holds 60 × (180 − u) / 180, so reaches 30 lb at 90 used. At takeoff,
  // main holds 116 lb and aux 58 (3,460 lb-in). At 90, main
  // holds 60 lb (2,880 lb-in); at landing, main 56 and aux 28 (1,400 lb-in).
  it('finds a row crossing in the proportional burn', () => {
    expect(findCgPath(auxTable, twoTankLoading)).toEqual([
      point(0, 1880, 76760),
      point(6, 1874, 67400 + 116 * 48 + (1500 + 28 * 70)),
      point(90, 1790, 71780),
      point(96, 1784, 71488),
    ]);
  });

  it('is one point when no fuel is used', () => {
    const loading: Loading = {
      ...twoTankLoading,
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    };
    expect(findCgPath(twoTanks, loading)).toEqual([point(0, 1880, 76760)]);
  });

  it('has ramp and takeoff as one point with no start and taxi fuel', () => {
    const loading: Loading = { ...twoTankLoading, startAndTaxiFuel: 0 };
    expect(
      findCgPath(twoTanks, loading).map(({ fuelUsed }) => fuelUsed),
    ).toEqual([0, 90]);
  });

  // From 30 lb down to empty, the table gives no moment.
  it('throws when a tank passes below its moment table on the way to empty', () => {
    const profile = tableAux([]);
    expect(() => findLoadingPhases(profile, auxFirst)).not.toThrow();
    expect(() => findCgPath(profile, auxFirst)).toThrow(
      'Usable fuel in tank "aux" passes below its moment table between fuel used 6 and 60',
    );
  });

  it('throws for the problems findLoadingPhases throws for', () => {
    const loading: Loading = { ...twoTankLoading, fuelBurned: 200 };
    expect(() => findCgPath(twoTanks, loading)).toThrow(
      'Fuel used: fuelBurnedOverRemainingFuel',
    );
  });
});

describe('checkCgPath', () => {
  it('finds nothing outside when the path stays within', () => {
    expect(checkCgPath(twoTanks, auxFirst)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
  });

  // Between 6 and 60, (76,400 − 60t) / (1,874 − t) = 40.5 at t = 503 / 19.5.
  it('finds where the CG passes a forward limit in flight', () => {
    const [check] = checkCgPath(
      withEnvelopes(constantEnvelope('normal', 40.5, 50)),
      auxFirst,
    );
    expect(check?.stretchesOutside).toHaveLength(1);
    const [stretch] = check?.stretchesOutside ?? [];
    expect(stretch?.status).toBe('forwardOfLimit');
    expect(stretch?.fromFuelUsed).toBeCloseTo(6 + 503 / 19.5, 10);
    expect(stretch?.toFuelUsed).toBe(96);
  });

  // 50 lb on a hook keeps takeoff above the 1,870 lb top until 60 lb used.
  // With a maximum external-load gross weight and the top at maximum takeoff
  // and landing weight, the top's limits hold in flight.
  it("checks a path with an external load at the top's limits", () => {
    const withHook: AircraftProfile = {
      ...withEnvelopes(constantEnvelope('normal', 35, 50, 1870)),
      maxTakeoffWeight: 1870,
      maxLandingWeight: 1870,
      maxExternalLoadGrossWeight: 2500,
      stations: [
        ...twoTanks.stations,
        { type: 'cargoHook', id: 'hook', arm: 40, maxWeight: 500 },
      ],
    };
    const hookLoading: Loading = {
      ...auxFirst,
      loads: [
        ...auxFirst.loads,
        { stationId: 'hook', kind: 'object', weight: 50 },
      ],
    };
    const { maxExternalLoadGrossWeight: _, ...withoutRelief } = withHook;

    expect(checkCgPath(withHook, hookLoading)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
    expect(checkCgPath(withoutRelief, hookLoading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [
          { status: 'aboveEnvelope', fromFuelUsed: 6, toFuelUsed: 60 },
        ],
      },
    ]);
  });

  it('checks a path with an external load at its whole weight against a top below maximum takeoff weight', () => {
    // As above with the 2,000 lb takeoff maximum: the 1,870 lb top is a
    // lower limit of its own, held at its top in taxi only.
    const withHook: AircraftProfile = {
      ...withEnvelopes(constantEnvelope('normal', 35, 50, 1870)),
      maxExternalLoadGrossWeight: 2500,
      stations: [
        ...twoTanks.stations,
        { type: 'cargoHook', id: 'hook', arm: 40, maxWeight: 500 },
      ],
    };
    const hookLoading: Loading = {
      ...auxFirst,
      loads: [
        ...auxFirst.loads,
        { stationId: 'hook', kind: 'object', weight: 50 },
      ],
    };

    expect(checkCgPath(withHook, hookLoading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [
          { status: 'aboveEnvelope', fromFuelUsed: 6, toFuelUsed: 60 },
        ],
      },
    ]);
  });

  // Takeoff at 1,874 lb is above the 1,870 lb top until 10 lb used. Taxi is
  // checked at the top's limits, as the ramp is.
  it('finds above the envelope after takeoff but not in taxi', () => {
    expect(
      checkCgPath(
        withEnvelopes(constantEnvelope('normal', 35, 50, 1870)),
        auxFirst,
      ),
    ).toEqual([
      {
        category: 'normal',
        stretchesOutside: [
          { status: 'aboveEnvelope', fromFuelUsed: 6, toFuelUsed: 10 },
        ],
      },
    ]);
  });

  // With no sequence, the CG arm is 52 − 21,000 / W. An aft limit line
  // through it at 1,850 and 1,800 lb lies below it between them, so the CG is
  // aft of the limit from 30 to 80 used and within at takeoff and landing.
  it('finds a stretch that leaves and comes back between two points', () => {
    const slope = 21000 / (1800 * 1850);
    const intercept = 52 - slope * (1800 + 1850);
    const profile = withEnvelopes({
      category: 'normal',
      forwardLimits: [
        { weight: 1700, arm: 35 },
        { weight: 2000, arm: 35 },
      ],
      aftLimits: [
        { weight: 1700, arm: intercept + slope * 1700 },
        { weight: 2000, arm: intercept + slope * 2000 },
      ],
    });

    const phaseChecks = checkLoadingPhases(
      profile,
      findLoadingPhases(profile, twoTankLoading),
    );
    expect(phaseChecks.takeoff.envelopes[0]?.status).toBe('within');
    expect(phaseChecks.landing.envelopes[0]?.status).toBe('within');

    expect(findCgPath(profile, twoTankLoading)).toHaveLength(3);
    const [check] = checkCgPath(profile, twoTankLoading);
    expect(check?.stretchesOutside).toHaveLength(1);
    const [stretch] = check?.stretchesOutside ?? [];
    expect(stretch?.status).toBe('aftOfLimit');
    expect(stretch?.fromFuelUsed).toBeCloseTo(30, 8);
    expect(stretch?.toFuelUsed).toBeCloseTo(80, 8);
  });

  it('counts a path that reaches a limit as within', () => {
    const landingArm = 71432 / 1784;
    expect(
      checkCgPath(
        withEnvelopes(constantEnvelope('normal', landingArm, 50)),
        auxFirst,
      ),
    ).toEqual([{ category: 'normal', stretchesOutside: [] }]);
  });

  // During taxi, (76,760 − 60u) / (1,880 − u) = 40.8 at u = 56 / 19.2.
  it('starts a stretch at the ramp', () => {
    const [check] = checkCgPath(
      withEnvelopes(constantEnvelope('normal', 35, 40.8)),
      auxFirst,
    );
    expect(check?.stretchesOutside).toHaveLength(1);
    const [stretch] = check?.stretchesOutside ?? [];
    expect(stretch?.status).toBe('aftOfLimit');
    expect(stretch?.fromFuelUsed).toBe(0);
    expect(stretch?.toFuelUsed).toBeCloseTo(56 / 19.2, 10);
    expect(stretch?.isBeforeTakeoff).toBe(true);
  });

  it('gives a stretch of no length when no fuel is used', () => {
    const loading: Loading = {
      ...auxFirst,
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    };
    expect(
      checkCgPath(withEnvelopes(constantEnvelope('normal', 35, 40.8)), loading),
    ).toEqual([
      {
        category: 'normal',
        stretchesOutside: [
          { status: 'aftOfLimit', fromFuelUsed: 0, toFuelUsed: 0 },
        ],
      },
    ]);
  });

  it('checks every envelope in profile order', () => {
    const checks = checkCgPath(
      withEnvelopes(
        constantEnvelope('normal', 35, 50),
        constantEnvelope('utility', 40.5, 50),
      ),
      auxFirst,
    );
    expect(checks.map(({ category }) => category)).toEqual([
      'normal',
      'utility',
    ]);
    expect(checks[0]?.stretchesOutside).toEqual([]);
    expect(checks[1]?.stretchesOutside.map(({ status }) => status)).toEqual([
      'forwardOfLimit',
    ]);
  });
});

describe('checkCgPath against lines straight in moment', () => {
  // Every weight at 108.7 in: 3,250 lb empty and 650 lb of fuel, all burned.
  // Fig. 6-10's corners: the forward limit reaches 108.7 at 3,591.25 lb when
  // straight in arm, and at 78,000 ÷ 21.9 = 3,561.64 lb when straight in
  // moment (346,450 + 130.6 (W − 3,250) = 108.7 W).
  const profile = (interpolation: 'arm' | 'moment'): AircraftProfile => ({
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 3250,
    basicEmptyArm: 108.7,
    maxRampWeight: 3900,
    maxTakeoffWeight: 3900,
    maxLandingWeight: 3900,
    stations: [],
    fuelTanks: [{ id: 'main', arm: 108.7, capacity: 650, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 3250, arm: 106.6 },
          { weight: 3900, arm: 110.6 },
        ],
        aftLimits: [
          { weight: 3250, arm: 117.5 },
          { weight: 3900, arm: 117.5 },
        ],
        interpolation,
      },
    ],
  });
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [],
    fuelLoads: [{ tankId: 'main', weight: 650, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 650,
  };

  it.each([
    ['arm', 3900 - 3591.25],
    ['moment', 3900 - 78000 / 21.9],
  ] as const)(
    'finds where the CG passes a limit straight in %s',
    (interpolation, toFuelUsed) => {
      const [check] = checkCgPath(profile(interpolation), loading);
      const [stretch] = check?.stretchesOutside ?? [];

      expect(check?.stretchesOutside).toHaveLength(1);
      expect(stretch?.status).toBe('forwardOfLimit');
      expect(stretch?.fromFuelUsed).toBe(0);
      expect(stretch?.toFuelUsed).toBeCloseTo(toFuelUsed, 9);
    },
  );

  it('agrees with arm lines when every line is a constant arm', () => {
    const envelope = constantEnvelope('normal', 40.5, 50);

    expect(
      checkCgPath(
        withEnvelopes({ ...envelope, interpolation: 'moment' }),
        auxFirst,
      ),
    ).toEqual(checkCgPath(withEnvelopes(envelope), auxFirst));
  });
});

// FAA-H-8083-1B, Figs. 8-1 and 8-4 (pp. 8-2 to 8-4): lateral arms from butt
// line zero, positive right; 50 gal of fuel, 48 gal usable, at 6 lb/gal.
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
};

// Fig. 8-4, with the 26 gal of the first leg (p. 8-3) burned.
const fig84: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'pilot', kind: 'person', weight: 200 },
    { stationId: 'passenger', kind: 'person', weight: 170 },
  ],
  fuelLoads: [{ tankId: 'main', weight: 288, basis: 'usable' }],
  startAndTaxiFuel: 0,
  fuelBurned: 156,
};

describe('findCgPath with lateral data', () => {
  it('carries the lateral moment and arm to every point', () => {
    const path = findCgPath(helicopter, fig84);
    const phases = findLoadingPhases(helicopter, fig84);
    expect(path[0]?.lateralMoment).toBe(phases.ramp.lateralMoment);
    expect(path.at(-1)?.lateralMoment).toBe(phases.landing.lateralMoment);
    expect(path.at(-1)?.lateralArm).toBe(phases.landing.lateralArm);
  });
});

describe('checkCgPath against a curtailed envelope', () => {
  // The Fig. 6-10 lines above, curtailed by 1,000 lb-in forward. Straight in
  // arm, 106.6 + 4 (W − 3,250) ÷ 650 + 1,000 ÷ W = 108.7 has the root
  // W = (22.1 + √(22.1² − 4 × 4 ÷ 650 × 1,000)) ÷ (2 × 4 ÷ 650); straight in
  // moment, 347,450 + 130.6 (W − 3,250) = 108.7 W gives W = 77,000 ÷ 21.9.
  const curtailed = (interpolation: 'arm' | 'moment'): AircraftProfile => ({
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 3250,
    basicEmptyArm: 108.7,
    maxRampWeight: 3900,
    maxTakeoffWeight: 3900,
    maxLandingWeight: 3900,
    stations: [],
    fuelTanks: [{ id: 'main', arm: 108.7, capacity: 650, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 3250, arm: 106.6 },
          { weight: 3900, arm: 110.6 },
        ],
        aftLimits: [
          { weight: 3250, arm: 117.5 },
          { weight: 3900, arm: 117.5 },
        ],
        interpolation,
        curtailment: { forwardMoment: 1000, aftMoment: 0 },
      },
    ],
  });
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [],
    fuelLoads: [{ tankId: 'main', weight: 650, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 650,
  };
  const slope = 4 / 650;
  const armRoot =
    (22.1 + Math.sqrt(22.1 * 22.1 - 4 * slope * 1000)) / (2 * slope);

  it.each([
    ['arm', 3900 - armRoot],
    ['moment', 3900 - 77000 / 21.9],
  ] as const)(
    'finds where the CG passes a curtailed limit straight in %s',
    (interpolation, toFuelUsed) => {
      const [check] = checkCgPath(curtailed(interpolation), loading);
      const [stretch] = check?.stretchesOutside ?? [];

      expect(check?.stretchesOutside).toHaveLength(1);
      expect(stretch?.status).toBe('forwardOfLimit');
      expect(stretch?.fromFuelUsed).toBe(0);
      expect(stretch?.toFuelUsed).toBeCloseTo(toFuelUsed, 9);
    },
  );

  // 9,000 lb at 225 in and 1,000 lb of fuel at 100 in, 900 lb of it burned,
  // against an aft limit of 220 in curtailed by 10,000 lb-in:
  // 2,125,000 − 100 u = 220 (10,000 − u) − 10,000 at u = 65,000 ÷ 120.
  // Uncurtailed, the path leaves at 75,000 ÷ 120.
  it('finds the curtailed aft limit as fuel burns', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 9000,
      basicEmptyArm: 225,
      maxRampWeight: 12500,
      maxTakeoffWeight: 12500,
      maxLandingWeight: 12500,
      stations: [],
      fuelTanks: [{ id: 'main', arm: 100, capacity: 1000, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 6000, arm: 200 },
            { weight: 12500, arm: 200 },
          ],
          aftLimits: [
            { weight: 6000, arm: 220 },
            { weight: 12500, arm: 220 },
          ],
          curtailment: { forwardMoment: 0, aftMoment: 10000 },
        },
      ],
    };
    const fuelLoading: Loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: 1000, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 900,
    };
    const [envelope] = profile.cgEnvelopes as [CgEnvelope];
    const { curtailment: _curtailment, ...uncurtailed } = envelope;

    const stretchesOf = (checked: AircraftProfile) => {
      const [check] = checkCgPath(checked, fuelLoading);
      return check?.stretchesOutside ?? [];
    };
    const [curtailedStretch, ...curtailedRest] = stretchesOf(profile);
    const [plainStretch, ...plainRest] = stretchesOf({
      ...profile,
      cgEnvelopes: [uncurtailed],
    });

    expect(curtailedRest).toEqual([]);
    expect(curtailedStretch?.status).toBe('aftOfLimit');
    expect(curtailedStretch?.fromFuelUsed).toBeCloseTo(65000 / 120, 9);
    expect(curtailedStretch?.toFuelUsed).toBe(900);
    expect(plainRest).toEqual([]);
    expect(plainStretch?.status).toBe('aftOfLimit');
    expect(plainStretch?.fromFuelUsed).toBeCloseTo(75000 / 120, 9);
    expect(plainStretch?.toFuelUsed).toBe(900);
  });
  // 9,100 lb at 212 in and 1,000 lb of fuel at 100 in: a 10,100 lb ramp at
  // 2,029,200 lb-in, held at the 10,000 lb top until takeoff, where the
  // curtailed forward limit is 200 + 10,000 ÷ 10,000 = 201 in.
  // 2,029,200 − 100 u = 201 (10,100 − u) at u = 900 ÷ 101.
  it('holds the curtailed limits at the top before takeoff', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 9100,
      basicEmptyArm: 212,
      maxRampWeight: 10100,
      maxTakeoffWeight: 10000,
      maxLandingWeight: 10000,
      stations: [],
      fuelTanks: [{ id: 'main', arm: 100, capacity: 1000, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 6000, arm: 200 },
            { weight: 10000, arm: 200 },
          ],
          aftLimits: [
            { weight: 6000, arm: 230 },
            { weight: 10000, arm: 230 },
          ],
          curtailment: { forwardMoment: 10000, aftMoment: 0 },
        },
      ],
    };
    const [check] = checkCgPath(profile, {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: 1000, basis: 'usable' }],
      startAndTaxiFuel: 100,
      fuelBurned: 500,
    });
    const [stretch, ...rest] = check?.stretchesOutside ?? [];

    expect(rest).toEqual([]);
    expect(stretch?.status).toBe('forwardOfLimit');
    expect(stretch?.fromFuelUsed).toBe(0);
    expect(stretch?.toFuelUsed).toBeCloseTo(900 / 101, 9);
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

describe('findCgPath with ballast fuel', () => {
  it('reads the moment table at the fuel left plus the ballast fuel', () => {
    // The main tank goes from 222.5 to 147.5 lb with its ballast between
    // takeoff and landing, crossing the 200 lb row at 40 lb used. Without the
    // ballast it crosses the 100 lb row at 66.67 lb used.
    expect(
      findCgPath(ballastTanks, withBallastFuel).map(({ fuelUsed }) => fuelUsed),
    ).toEqual([0, 10, 40, 110]);
    const { ballastFuel: _ballastFuel, ...without } = withBallastFuel;
    const cuts = findCgPath(ballastTanks, without).map(
      ({ fuelUsed }) => fuelUsed,
    );
    expect(cuts).toHaveLength(4);
    expect(cuts[2]).toBeCloseTo(200 / 3, 12);
  });
});

// Ours: 1,800 lb at +43 empty, a 200 lb pilot at +37, and 150 lb of usable
// fuel in each of a nose tank at +20 and a wing tank at +60, burned nose
// first, within +40 to +43.2 at every weight. 10 lb of start and taxi fuel
// and 80 lb burned en route leave 60 lb in the nose tank at landing: 2,210 lb
// at +42.986. Burning on from the nose tank, the CG reaches +43.2 at
// 2,560 ÷ 23.2 = 110.34 lb used; from the wing tank past 150 lb used, it comes
// back at 3,440 ÷ 16.8 = 204.76 lb.
const noseAndWing: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1800,
  basicEmptyArm: 43,
  maxRampWeight: 2600,
  maxTakeoffWeight: 2600,
  maxLandingWeight: 2600,
  stations: [{ type: 'seat', id: 'pilot', arm: 37 }],
  fuelTanks: [
    { id: 'nose', arm: 20, capacity: 150, unusableFuel: 0 },
    { id: 'wing', arm: 60, capacity: 150, unusableFuel: 0 },
  ],
  burnSequence: [{ tankIds: ['nose'] }, { tankIds: ['wing'] }],
  cgEnvelopes: [constantEnvelope('normal', 40, 43.2, 2600)],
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

describe('findCgPath with destination alternates', () => {
  it('runs on to the farthest alternate', () => {
    const path = findCgPath(noseAndWing, {
      ...noseAndWingLoading,
      alternates: [{ alternateFuel: 15 }, { alternateFuel: 50 }],
    });
    expect(path.map(({ fuelUsed }) => fuelUsed)).toEqual([0, 10, 90, 105, 140]);
    expect(path.at(-1)).toEqual(point(140, 2160, 94000));
  });

  it('stops at landing without alternates', () => {
    expect(
      findCgPath(noseAndWing, noseAndWingLoading).map(
        ({ fuelUsed }) => fuelUsed,
      ),
    ).toEqual([0, 10, 90]);
  });
});

describe('checkCgPath with destination alternates', () => {
  it('finds the path outside on the way to an alternate', () => {
    const [check] = checkCgPath(noseAndWing, {
      ...noseAndWingLoading,
      alternates: [{ alternateFuel: 50 }],
    });
    expect(check?.stretchesOutside).toHaveLength(1);
    expect(check?.stretchesOutside[0]?.status).toBe('aftOfLimit');
    expect(check?.stretchesOutside[0]?.fromFuelUsed).toBeCloseTo(
      2560 / 23.2,
      9,
    );
    expect(check?.stretchesOutside[0]?.toFuelUsed).toBe(140);
  });

  it('checks on to fuel exhausted, past a hold the alternate fuel leaves out', () => {
    // The alternate at 105 lb used is within, at +43.1435; 10 lb more in a
    // hold is +43.2494, aft of the limit.
    const loading: Loading = {
      ...noseAndWingLoading,
      alternates: [{ alternateFuel: 15 }],
    };
    expect(checkCgPath(noseAndWing, loading)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
    const [check] = checkCgPath(noseAndWing, loading, {
      toFuelExhausted: true,
    });
    expect(check?.stretchesOutside).toHaveLength(1);
    expect(check?.stretchesOutside[0]?.status).toBe('aftOfLimit');
    expect(check?.stretchesOutside[0]?.fromFuelUsed).toBeCloseTo(
      2560 / 23.2,
      9,
    );
    expect(check?.stretchesOutside[0]?.toFuelUsed).toBeCloseTo(3440 / 16.8, 9);
  });

  it('checks on to fuel exhausted without alternates', () => {
    expect(
      checkCgPath(noseAndWing, noseAndWingLoading, { toFuelExhausted: true }),
    ).toEqual(
      checkCgPath(
        noseAndWing,
        { ...noseAndWingLoading, alternates: [{ alternateFuel: 15 }] },
        { toFuelExhausted: true },
      ),
    );
  });

  // Ours: 10,000 lb at +300 with 600 lb of cargo at +400, within +290 to
  // +310. A wing tank whose moment table starts at 100 lb holds 1,500 lb,
  // and a tail tank at +420 600 lb; the wing burns first. The path is aft
  // of +310 from 1,000 lb used to the table's lowest row at 1,400, and
  // again from the wing empty at 1,500 until the tail has burned to
  // 1,681.82 lb used.
  const wingAndTail: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 10000,
    basicEmptyArm: 300,
    maxRampWeight: 16000,
    maxTakeoffWeight: 16000,
    maxLandingWeight: 16000,
    stations: [{ type: 'cargo', id: 'aft', arm: 400 }],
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
    cgEnvelopes: [constantEnvelope('normal', 290, 310, 16000)],
  };
  const wingAndTailLoading: Loading = {
    installedEquipmentIds: [],
    loads: [{ stationId: 'aft', kind: 'object', weight: 600 }],
    fuelLoads: [
      { tankId: 'wing', weight: 1500, basis: 'usable' },
      { tankId: 'tail', weight: 600, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 400,
  };

  it('checks each run on either side of a moment table gap', () => {
    expect(checkCgPath(wingAndTail, wingAndTailLoading)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
    const [check] = checkCgPath(wingAndTail, wingAndTailLoading, {
      toFuelExhausted: true,
    });
    expect(check?.stretchesOutside.map(({ status }) => status)).toEqual([
      'aftOfLimit',
      'aftOfLimit',
    ]);
    expect(check?.stretchesOutside[0]?.fromFuelUsed).toBeCloseTo(1000, 9);
    expect(check?.stretchesOutside[0]?.toFuelUsed).toBe(1400);
    expect(check?.stretchesOutside[1]?.fromFuelUsed).toBe(1500);
    expect(check?.stretchesOutside[1]?.toFuelUsed).toBeCloseTo(
      1500 + 20000 / 110,
      9,
    );
  });

  it("checks each run past the destination's landing when the path to an alternate goes below a moment table", () => {
    // The alternate at 1,550 lb used has the wing empty and 450 lb in the
    // tail: 11,150 lb at +311.3. The path is aft from 1,000 to 1,400 and from
    // 1,500 to the alternate; findCgPath can't join the two.
    const loading: Loading = {
      ...wingAndTailLoading,
      alternates: [{ alternateFuel: 1150 }],
    };
    expect(() => findCgPath(wingAndTail, loading)).toThrow(RangeError);
    const [check] = checkCgPath(wingAndTail, loading);
    expect(check?.stretchesOutside.map(({ status }) => status)).toEqual([
      'aftOfLimit',
      'aftOfLimit',
    ]);
    expect(check?.stretchesOutside[0]?.fromFuelUsed).toBeCloseTo(1000, 9);
    expect(check?.stretchesOutside[0]?.toFuelUsed).toBe(1400);
    expect(check?.stretchesOutside[1]?.fromFuelUsed).toBe(1500);
    expect(check?.stretchesOutside[1]?.toFuelUsed).toBe(1550);
  });

  it("throws for a tank below its moment table before the destination's landing", () => {
    // Landing at 1,550 lb used, with an alternate past it.
    expect(() =>
      checkCgPath(wingAndTail, {
        ...wingAndTailLoading,
        fuelBurned: 1550,
        alternates: [{ alternateFuel: 100 }],
      }),
    ).toThrow(/below a moment table before landing/);
  });
});

describe('checkCgPath with no CG range', () => {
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

  it('checks against no envelope', () => {
    expect(checkCgPath(trike, crewAndHourOfFuel)).toEqual([]);
    expect(
      checkCgPath(trike, crewAndHourOfFuel, { toFuelExhausted: true }),
    ).toEqual([]);
  });

  it('throws on an aircraft that has a CG range', () => {
    expect(() => checkCgPath(airplane, crewAndHourOfFuel)).toThrow(noRange);
  });
});

// Ours: 2,000 lb at +85 with limits from +80 to +90, a forward tank of 200 lb
// at +50 burned first, then an aft tank of 250 lb at +120, 400 lb burned.
const forwardFirst: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 2000,
  basicEmptyArm: 85,
  maxRampWeight: 3000,
  maxTakeoffWeight: 3000,
  maxLandingWeight: 3000,
  stations: [],
  fuelTanks: [
    { id: 'fwd', arm: 50, capacity: 200, unusableFuel: 0 },
    { id: 'aft', arm: 120, capacity: 250, unusableFuel: 0 },
  ],
  burnSequence: [{ tankIds: ['fwd'] }, { tankIds: ['aft'] }],
  cgEnvelopes: [constantEnvelope('normal', 80, 90, 3000)],
};
const forwardFirstLoading: Loading = {
  installedEquipmentIds: [],
  loads: [],
  fuelLoads: [
    { tankId: 'fwd', weight: 200, basis: 'usable' },
    { tankId: 'aft', weight: 250, basis: 'usable' },
  ],
  startAndTaxiFuel: 0,
  fuelBurned: 400,
};

describe('checkCgPath with the landing gear retracted', () => {
  // Gear up adds 5,000 lb-in: +87.76 at takeoff and +88.29 at landing, both
  // within. With u used from the forward tank, (215,000 − 50u) / (2,450 − u)
  // = 90 at u = 137.5; with v used from the aft tank after it,
  // (205,000 − 120v) / (2,250 − v) = 90 at v = 83 1/3.
  const gearUp: AircraftProfile = {
    ...forwardFirst,
    gearRetractionMomentChange: 5000,
  };

  it('finds the CG aft of the limit in flight, gear up, between two points within', () => {
    const [check] = checkCgPath(gearUp, forwardFirstLoading);
    expect(check?.stretchesOutside).toHaveLength(1);
    const [stretch] = check?.stretchesOutside ?? [];
    expect(stretch?.status).toBe('aftOfLimit');
    expect(stretch?.isGearUp).toBe(true);
    expect(stretch?.fromFuelUsed).toBeCloseTo(137.5, 10);
    expect(stretch?.toFuelUsed).toBeCloseTo(283 + 1 / 3, 10);
  });

  it('finds nothing gear down', () => {
    expect(checkCgPath(forwardFirst, forwardFirstLoading)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
  });

  // With 10 lb of start and taxi fuel the gear-up path starts at takeoff:
  // +90 is reached at 137.5 as before, and the taxi before it stays gear down.
  it('checks gear up from takeoff on only', () => {
    const [check] = checkCgPath(gearUp, {
      ...forwardFirstLoading,
      startAndTaxiFuel: 10,
      fuelBurned: 390,
    });
    const [stretch] = check?.stretchesOutside ?? [];
    expect(check?.stretchesOutside).toHaveLength(1);
    expect(stretch?.fromFuelUsed).toBeCloseTo(137.5, 10);
    expect(stretch?.isBeforeTakeoff).toBeUndefined();
  });

  // A gear moment of +80,000 lb-in puts even the ramp aft of the limit gear
  // up, but the ramp is gear down: the gear-up stretch starts at takeoff.
  it('starts a gear-up stretch at takeoff, not the ramp', () => {
    const [check] = checkCgPath(
      { ...forwardFirst, gearRetractionMomentChange: 80000 },
      { ...forwardFirstLoading, startAndTaxiFuel: 10, fuelBurned: 390 },
    );
    expect(check?.stretchesOutside).toEqual([
      {
        status: 'aftOfLimit',
        fromFuelUsed: 10,
        toFuelUsed: 400,
        isGearUp: true,
      },
    ]);
  });
});

describe('checkCgPath against a lateral envelope', () => {
  // Ours: 2,000 lb at +85 on the centreline, 200 lb tanks at 100 left and
  // right, 150 lb burned from the left, then 150 lb from the right, and
  // lateral limits ±5. The lateral CG is on the centreline at takeoff and
  // landing; with u used from the left, 100u / (2,400 − u) = 5 at
  // u = 12,000 / 105, and with v from the right after it,
  // (15,000 − 100v) / (2,250 − v) = 5 at v = 3,750 / 95.
  const leftThenRight: AircraftProfile = {
    ...forwardFirst,
    basicEmptyLateralArm: 0,
    fuelTanks: [
      { id: 'L', arm: 85, lateralArm: -100, capacity: 200, unusableFuel: 0 },
      { id: 'R', arm: 85, lateralArm: 100, capacity: 200, unusableFuel: 0 },
    ],
    burnSequence: [
      { tankIds: ['L'], weight: 150 },
      { tankIds: ['R'], weight: 150 },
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
  const leftThenRightLoading: Loading = {
    ...forwardFirstLoading,
    fuelLoads: [
      { tankId: 'L', weight: 200, basis: 'usable' },
      { tankId: 'R', weight: 200, basis: 'usable' },
    ],
    fuelBurned: 300,
  };

  it('finds the lateral CG right of the limit in flight, between two points within', () => {
    const phases = findLoadingPhases(leftThenRight, leftThenRightLoading);
    expect(phases.takeoff.lateralArm).toBe(0);
    expect(phases.landing.lateralArm).toBe(0);

    const [check] = checkCgPath(leftThenRight, leftThenRightLoading);
    expect(check?.stretchesOutside).toEqual([]);
    expect(check?.lateralStretchesOutside).toHaveLength(1);
    const [stretch] = check?.lateralStretchesOutside ?? [];
    expect(stretch?.status).toBe('rightOfLimit');
    expect(stretch?.fromFuelUsed).toBeCloseTo(12000 / 105, 9);
    expect(stretch?.toFuelUsed).toBeCloseTo(150 + 3750 / 95, 9);
  });

  it('has no lateral stretches without a lateral envelope', () => {
    const { lateralEnvelopes: _lateral, ...noLateral } = leftThenRight;
    expect(checkCgPath(noLateral, leftThenRightLoading)).toEqual([
      { category: 'normal', stretchesOutside: [] },
    ]);
    expect(
      checkCgPath({ ...noLateral, lateralEnvelopes: [] }, leftThenRightLoading),
    ).toEqual([{ category: 'normal', stretchesOutside: [] }]);
  });

  // A misspelt category must not drop the lateral limits.
  it('checks a lateral envelope in a category no envelope has against every envelope', () => {
    const [stretch] =
      checkCgPath(leftThenRight, leftThenRightLoading)[0]
        ?.lateralStretchesOutside ?? [];
    expect(stretch).toBeDefined();
    const misspelt: AircraftProfile = {
      ...leftThenRight,
      cgEnvelopes: leftThenRight.cgEnvelopes.flatMap((envelope) => [
        envelope,
        { ...envelope, category: 'utility' },
      ]),
      lateralEnvelopes: leftThenRight.lateralEnvelopes?.map((envelope) => ({
        ...envelope,
        category: 'Normal',
      })),
    };
    expect(checkCgPath(misspelt, leftThenRightLoading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [],
        lateralStretchesOutside: [stretch],
      },
      {
        category: 'utility',
        stretchesOutside: [],
        lateralStretchesOutside: [stretch],
      },
    ]);
  });

  // With no CG range there is no envelope to pair it with: the lateral
  // envelope gets its own check, so its limits are not dropped.
  it('checks the lateral envelopes on a profile with no CG envelope', () => {
    const [stretch] =
      checkCgPath(leftThenRight, leftThenRightLoading)[0]
        ?.lateralStretchesOutside ?? [];
    expect(stretch).toBeDefined();
    const noRange: AircraftProfile = {
      ...leftThenRight,
      aircraftCategory: 'weightShiftControl',
      cgEnvelopes: [],
    };
    expect(checkCgPath(noRange, leftThenRightLoading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [],
        lateralStretchesOutside: [stretch],
      },
    ]);
    expect(findCategoryBalances(noRange, leftThenRightLoading)).toEqual([
      { isInBalance: false },
    ]);
    const phases = findLoadingPhases(noRange, leftThenRightLoading);
    expect(
      findCategoryBalances(noRange, phases, leftThenRightLoading.loads),
    ).toEqual([{ isInBalance: true }]);
  });

  it('adds the stretches of a lateral envelope in a category no envelope has after its own', () => {
    const [stretch] =
      checkCgPath(leftThenRight, leftThenRightLoading)[0]
        ?.lateralStretchesOutside ?? [];
    expect(stretch).toBeDefined();
    const both: AircraftProfile = {
      ...leftThenRight,
      lateralEnvelopes: leftThenRight.lateralEnvelopes?.flatMap((envelope) => [
        envelope,
        { ...envelope, category: 'Normal' },
      ]),
    };
    expect(checkCgPath(both, leftThenRightLoading)).toEqual([
      {
        category: 'normal',
        stretchesOutside: [],
        lateralStretchesOutside: [stretch, stretch],
      },
    ]);
  });

  // In one weight band, the right limit runs from +5 at +84 to +3 at +86.
  // The CG arm stays +85, where the limit is +4, until the gear comes up and
  // adds 2,400 lb-in: +86 at 2,400 lb, where it is +3. Gear down, the lateral
  // CG reaches +4 at u = 9,600 / 104; gear up, +3 at u = 7,200 / 103.
  it('checks a lateral envelope in weight bands gear up too', () => {
    const banded: AircraftProfile = {
      ...leftThenRight,
      gearRetractionMomentChange: 2400,
      lateralEnvelopes: [
        {
          category: 'normal',
          bands: [
            {
              maxWeight: 3000,
              leftLimits: [{ arm: 85, lateralArm: -5 }],
              rightLimits: [
                { arm: 84, lateralArm: 5 },
                { arm: 86, lateralArm: 3 },
              ],
            },
          ],
        },
      ],
    };
    const [check] = checkCgPath(banded, leftThenRightLoading);
    const stretches = check?.lateralStretchesOutside ?? [];
    expect(stretches.map(({ isGearUp }) => isGearUp)).toEqual([
      true,
      undefined,
    ]);
    expect(stretches[0]?.fromFuelUsed).toBeCloseTo(7200 / 103, 6);
    expect(stretches[1]?.fromFuelUsed).toBeCloseTo(9600 / 104, 9);
  });

  it('throws on a profile with lateral envelopes but no lateral data', () => {
    const { basicEmptyLateralArm: _arm, ...noData } = leftThenRight;
    expect(() => checkCgPath(noData, leftThenRightLoading)).toThrow(RangeError);
  });
});
