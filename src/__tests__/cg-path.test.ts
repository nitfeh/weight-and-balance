import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type Loading,
  checkCgPath,
  checkLoadingPhases,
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
