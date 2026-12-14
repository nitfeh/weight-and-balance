import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type Station,
  faaAdverseLoadingDefaults,
  findAdverseLoadings,
  findLoadingPhases,
  findViolations,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 5-1 (p. 5-2): CG range (+40.9) to (+46.0) at 3,100 lb,
// (+33.0) to (+46.0) at 2,250 lb or less, straight line variation between.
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

// FAA-H-8083-1B, Fig. 7-6 (p. 7-6): empty weight 1,876.0 lb at +36.14, Fig.
// 5-1's CG range, two front seats at +34 (the pilot's) and two rear at +74,
// baggage area A 100 lb at +97 and B 60 lb at +116, 160 lb maximum baggage,
// 3,100 lb takeoff and 2,950 lb landing, two 46 gal tanks at +48.2 with 88 gal
// usable, METO horsepower 230. The 276 lb tanks with 12 lb unusable each (92
// and 88 gal at 6 lb/gal) and the ramp limit are ours. Figs. 7-9 and 7-10
// leave the oil out, and so does this profile.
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

const withStations = (
  profile: AircraftProfile,
  ...stations: Station[]
): AircraftProfile => ({
  ...profile,
  stations: [...profile.stations, ...stations],
});

describe('faaAdverseLoadingDefaults', () => {
  it('holds the FAA assumptions (FAA p. 7-7)', () => {
    expect(faaAdverseLoadingDefaults).toEqual({
      weightUnit: 'lb',
      occupantWeight: 170,
      minimumFuelPerMetoHorsepower: 0.5,
      rule: 'limitAtEssentialWeight',
    });
  });
});

describe('findAdverseLoadings: FAA Figs. 7-9 and 7-10', () => {
  const result = findAdverseLoadings(fig76, {
    pilotStationId: 'front',
    metoHorsepower: 230,
  });
  const [normal] = result.envelopes;

  it('echoes the FAA defaults it assumed', () => {
    expect(result).toMatchObject({
      occupantWeight: 170,
      minimumFuel: 115,
      rule: 'limitAtEssentialWeight',
    });
    expect(normal).toMatchObject({ envelopeIndex: 0, category: 'normal' });
  });

  it('loads only the pilot and minimum fuel for the forward check', () => {
    // Fig. 7-9: 2,161 lb, CG +36.6 behind +33.0. The figure's 79,098.6 lb-in
    // puts the minimum fuel at +48; the tanks are at +48.2.
    const forward = normal?.forward;
    expect(forward?.loading).toEqual({
      installedEquipmentIds: [],
      loads: [{ stationId: 'front', kind: 'person', weight: 170 }],
      fuelLoads: [
        { tankId: 'left', weight: 57.5, basis: 'usable' },
        { tankId: 'right', weight: 57.5, basis: 'usable' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });
    expect(forward?.weight).toBe(2161);
    expect(forward?.moment).toBeCloseTo(79121.64, 6);
    expect(forward?.arm.toFixed(1)).toBe('36.6');
    expect(forward?.check.status).toBe('within');
    expect(forward?.check.cgMargins?.forward).toBeCloseTo(3.6134, 4);
    expect(forward?.unboundedStationIds).toEqual([]);
  });

  it('loads everything behind the aft limit for the aft check', () => {
    // Fig. 7-10: 3,074 lb, 140,848.2 lb-in, CG +45.8 ahead of +46.0.
    const aft = normal?.aft;
    expect(aft?.loading.loads).toEqual([
      { stationId: 'front', kind: 'person', weight: 170 },
      { stationId: 'rear', kind: 'person', weight: 170 },
      { stationId: 'rear', kind: 'person', weight: 170 },
      { stationId: 'baggage-a', kind: 'object', weight: 100 },
      { stationId: 'baggage-b', kind: 'object', weight: 60 },
    ]);
    expect(aft?.loading.fuelLoads).toEqual([
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 264, basis: 'usable' },
    ]);
    expect(aft?.weight).toBe(3074);
    expect(aft?.moment).toBeCloseTo(140848.24, 6);
    expect(aft?.arm.toFixed(1)).toBe('45.8');
    expect(aft?.check.status).toBe('within');
    expect(aft?.check.cgMargins?.aft).toBeCloseTo(0.1808, 4);
  });

  it('returns loadings the phases accept', () => {
    for (const loading of [normal?.forward.loading, normal?.aft.loading]) {
      if (loading === undefined) {
        throw new Error('No adverse loading');
      }
      expect(() => findLoadingPhases(fig76, loading)).not.toThrow();
    }
  });
});

describe('findAdverseLoadings: every combination', () => {
  it('finds a legal loading nearer Fig. 5-1 than the FAA rule does', () => {
    // Ours from Fig. 7-6: a front passenger and full fuel bring 2,744 lb to
    // +38.20, 0.60 in behind the sloped forward limit of +37.59.
    const [normal] = findAdverseLoadings(fig76, {
      pilotStationId: 'front',
      metoHorsepower: 230,
      rule: 'everyCombination',
    }).envelopes;

    expect(normal?.forward.loading.loads).toEqual([
      { stationId: 'front', kind: 'person', weight: 170 },
      { stationId: 'front', kind: 'person', weight: 170 },
    ]);
    expect(normal?.forward.loading.fuelLoads).toEqual([
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 264, basis: 'usable' },
    ]);
    expect(normal?.forward.weight).toBe(2744);
    expect(normal?.forward.moment).toBeCloseTo(104808.24, 6);
    expect(normal?.forward.arm).toBeCloseTo(38.1954, 4);
    expect(normal?.forward.check.status).toBe('within');
    expect(normal?.forward.check.cgMargins?.forward).toBeCloseTo(0.6041, 4);

    expect(normal?.aft.weight).toBe(3074);
    expect(normal?.aft.check.cgMargins?.aft).toBeCloseTo(0.1808, 4);
  });

  // Hand-worked: a forward line from 30 at 1,000 lb to 40 at 2,000 lb. The
  // nose at +34 is behind the 32 limit at the essentials' 1,200 lb, but full it
  // puts 2,000 lb at 34.6, forward of 40.
  const sloped: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1000,
    basicEmptyArm: 35,
    maxRampWeight: 2000,
    maxTakeoffWeight: 2000,
    maxLandingWeight: 2000,
    stations: [
      { type: 'seat', id: 'pilot', arm: 35 },
      { type: 'cargo', id: 'nose', arm: 34, maxWeight: 800 },
    ],
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1000, arm: 30 },
          { weight: 2000, arm: 40 },
        ],
        aftLimits: [
          { weight: 1000, arm: 50 },
          { weight: 2000, arm: 50 },
        ],
      },
    ],
  };
  const options = {
    pilotStationId: 'pilot',
    occupantWeight: 200,
    minimumFuel: 0,
  };

  it('keeps the FAA rule to the limit at the essentials’ weight', () => {
    const [normal] = findAdverseLoadings(sloped, options).envelopes;
    expect(normal?.forward.weight).toBe(1200);
    expect(normal?.forward.arm).toBe(35);
    expect(normal?.forward.check).toEqual({
      category: 'normal',
      status: 'within',
      weightMargin: 800,
      cgMargins: { forward: 3, aft: 15 },
    });
  });

  it('finds the loading forward of a sloped limit', () => {
    const [normal] = findAdverseLoadings(sloped, {
      ...options,
      rule: 'everyCombination',
    }).envelopes;
    expect(normal?.forward.loading.loads).toEqual([
      { stationId: 'pilot', kind: 'person', weight: 200 },
      { stationId: 'nose', kind: 'object', weight: 800 },
    ]);
    expect(normal?.forward.weight).toBe(2000);
    expect(normal?.forward.moment).toBe(69200);
    expect(normal?.forward.arm).toBe(34.6);
    expect(normal?.forward.check.status).toBe('forwardOfLimit');
    expect(normal?.forward.check.cgMargins?.forward).toBeCloseTo(-5.4, 10);
    expect(normal?.aft.weight).toBe(1200);
  });

  it('throws past 20 items to try', () => {
    const cargo = Array.from({ length: 21 }, (_, index): Station => ({
      type: 'cargo',
      id: `cargo-${index}`,
      arm: 40,
      maxWeight: 1,
    }));
    expect(() =>
      findAdverseLoadings(withStations(sloped, ...cargo), {
        ...options,
        rule: 'everyCombination',
      }),
    ).toThrow(RangeError);
  });
});

describe('findAdverseLoadings: weight cap and limits', () => {
  it('leaves a cargo hook empty', () => {
    // Ours: a hook aft of everything would be the aft loading's first pick.
    const options = { pilotStationId: 'front', metoHorsepower: 230 };
    const withHook = withStations(fig76, {
      type: 'cargoHook',
      id: 'hook',
      arm: 150,
      maxWeight: 500,
    });

    expect(findAdverseLoadings(withHook, options)).toEqual(
      findAdverseLoadings(fig76, options),
    );
  });

  it('stops at maximum takeoff weight, the last item partly filled', () => {
    // Ours: Fig. 7-6 with 200 lb occupants is 3,164 lb in full, so the fuel
    // stops at 464 lb and 3,100 lb sits 0.2 in aft of +46.0.
    const [normal] = findAdverseLoadings(fig76, {
      pilotStationId: 'front',
      occupantWeight: 200,
      metoHorsepower: 230,
    }).envelopes;
    const aft = normal?.aft;

    expect(aft?.loading.fuelLoads).toEqual([
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 200, basis: 'usable' },
    ]);
    expect(aft?.weight).toBe(3100);
    expect(aft?.moment).toBeCloseTo(143223.44, 6);
    expect(aft?.arm).toBeCloseTo(46.2011, 4);
    expect(aft?.check.status).toBe('aftOfLimit');
    expect(aft?.check.cgMargins?.aft).toBeCloseTo(-0.2011, 4);
  });

  it('fills the aftmost station first under a combined limit', () => {
    // Ours: a 120 lb baggage limit fills area B's 60 lb, then 60 of area A's.
    const [normal] = findAdverseLoadings(
      {
        ...fig76,
        combinedLimits: [
          {
            id: 'baggage',
            stationIds: ['baggage-a', 'baggage-b'],
            maxWeight: 120,
          },
        ],
      },
      { pilotStationId: 'front', metoHorsepower: 230 },
    ).envelopes;

    expect(normal?.aft.loading.loads).toContainEqual({
      stationId: 'baggage-a',
      kind: 'object',
      weight: 60,
    });
    expect(normal?.aft.loading.loads).toContainEqual({
      stationId: 'baggage-b',
      kind: 'object',
      weight: 60,
    });
    expect(normal?.aft.weight).toBe(3034);
  });

  it('shows an envelope below the essentials as above it', () => {
    // Ours: a utility envelope ending at 2,100 lb, under the essentials' 2,161.
    const utility: CgEnvelope = {
      category: 'utility',
      forwardLimits: [{ weight: 2100, arm: 33 }],
      aftLimits: [{ weight: 2100, arm: 40 }],
    };
    const [, envelope] = findAdverseLoadings(
      { ...fig76, cgEnvelopes: [fig51, utility] },
      { pilotStationId: 'front', metoHorsepower: 230 },
    ).envelopes;

    expect(envelope?.category).toBe('utility');
    for (const loading of [envelope?.forward, envelope?.aft]) {
      expect(loading?.weight).toBe(2161);
      expect(loading?.check).toEqual({
        category: 'utility',
        status: 'aboveEnvelope',
        weightMargin: -61,
      });
    }
  });

  it('lists a station with no maximum weight on the adverse side', () => {
    const [normal] = findAdverseLoadings(
      withStations(fig76, { type: 'cargo', id: 'shelf', arm: 130 }),
      { pilotStationId: 'front', metoHorsepower: 230 },
    ).envelopes;
    expect(normal?.aft.unboundedStationIds).toEqual(['shelf']);
    expect(normal?.aft.weight).toBe(3074);
    expect(normal?.forward.unboundedStationIds).toEqual([]);
  });
});

describe('findAdverseLoadings: inputs', () => {
  const kg: AircraftProfile = { ...fig76, weightUnit: 'kg' };

  it.each([
    [
      'an unknown pilot station',
      fig76,
      { pilotStationId: 'cockpit', metoHorsepower: 230 },
    ],
    [
      'a pilot station that is not a seat',
      fig76,
      { pilotStationId: 'baggage-a', metoHorsepower: 230 },
    ],
    [
      'a pilot seat with a fixed weight',
      withStations(fig76, {
        type: 'seat',
        id: 'jump',
        arm: 34,
        fixedWeight: 170,
      }),
      { pilotStationId: 'jump', metoHorsepower: 230 },
    ],
    [
      'no occupant weight on a profile in kg',
      kg,
      { pilotStationId: 'front', minimumFuel: 52 },
    ],
    [
      'METO horsepower on a profile in kg',
      kg,
      { pilotStationId: 'front', occupantWeight: 77, metoHorsepower: 230 },
    ],
    [
      'neither minimum fuel nor METO horsepower',
      fig76,
      { pilotStationId: 'front' },
    ],
    [
      'more minimum fuel than usable fuel',
      fig76,
      { pilotStationId: 'front', minimumFuel: 600 },
    ],
  ])('throws for %s', (_, profile, options) => {
    expect(() => findAdverseLoadings(profile, options)).toThrow(RangeError);
  });

  it('takes a kg profile with every weight given', () => {
    const result = findAdverseLoadings(kg, {
      pilotStationId: 'front',
      occupantWeight: 77,
      minimumFuel: 52,
    });
    expect(result.occupantWeight).toBe(77);
    expect(result.minimumFuel).toBe(52);
  });
});

describe('findAdverseLoadings with moment tables', () => {
  const withTanks = (
    left: AircraftProfile['fuelTanks'][number],
    right: AircraftProfile['fuelTanks'][number],
  ): AircraftProfile => ({ ...fig76, fuelTanks: [left, right] });
  const tabled = (
    id: string,
    momentTable: { weight: number; moment: number }[],
  ) => ({ id, capacity: 276, unusableFuel: 12, momentTable });
  const options = { pilotStationId: 'front', metoHorsepower: 230 };

  it('matches fixed arms when the table holds the same arm', () => {
    // Ours: Fig. 7-6's tanks at +48.2 entered as tables.
    const rows = [
      { weight: 0, moment: 0 },
      { weight: 264, moment: 264 * 48.2 },
    ];
    const fixed = findAdverseLoadings(fig76, options).envelopes[0];
    const table = findAdverseLoadings(
      withTanks(tabled('left', rows), tabled('right', rows)),
      options,
    ).envelopes[0];

    for (const line of ['forward', 'aft'] as const) {
      expect(table?.[line].loading).toEqual(fixed?.[line].loading);
      expect(table?.[line].weight).toBe(fixed?.[line].weight);
      expect(table?.[line].moment).toBeCloseTo(fixed?.[line].moment ?? 0, 6);
    }
  });

  it('moves the aft loading with the arm of the fuel it adds', () => {
    // Ours: each tank's fuel at +46 up to 132 lb and +50 on average when full,
    // so full fuel adds 2 x 13,200 instead of 528 x 48.2 to Fig. 7-10's
    // 3,074 lb at 140,848.24 lb-in.
    const rows = [
      { weight: 0, moment: 0 },
      { weight: 132, moment: 132 * 46 },
      { weight: 264, moment: 13200 },
    ];
    const [normal] = findAdverseLoadings(
      withTanks(tabled('left', rows), tabled('right', rows)),
      options,
    ).envelopes;

    expect(normal?.aft.weight).toBe(3074);
    expect(normal?.aft.moment).toBeCloseTo(140848.24 - 25449.6 + 26400, 6);
    expect(normal?.aft.check.status).toBe('aftOfLimit');
  });

  it('throws when the minimum fuel share is below a table', () => {
    // Ours: 115 lb of minimum fuel splits as 57.5 lb a tank, below a table that
    // starts at 60 lb.
    const rows = [
      { weight: 60, moment: 60 * 48.2 },
      { weight: 264, moment: 264 * 48.2 },
    ];
    expect(() =>
      findAdverseLoadings(
        withTanks(tabled('left', rows), tabled('right', rows)),
        options,
      ),
    ).toThrow(
      new RangeError(
        'Usable fuel 57.5 in tank "left" is outside its moment table',
      ),
    );
  });
});

describe('findAdverseLoadings: floor loads', () => {
  // Ours: 1,700 lb at +40, the pilot at +37, 50 lb of minimum fuel at +40 and
  // a cargo area at +120 whose floor holds 50 lb/ft² on 2 ft², 100 lb, below
  // its 200 lb maximum. +35 to +45.
  const pod: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    areaUnit: 'ft2',
    basicEmptyWeight: 1700,
    basicEmptyArm: 40,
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
          { weight: 1500, arm: 45 },
          { weight: 2400, arm: 45 },
        ],
      },
    ],
  };
  const options = { pilotStationId: 'pilot', minimumFuel: 50 };
  const withAft = (aft: Station): AircraftProfile => ({
    ...pod,
    stations: [{ type: 'seat', id: 'pilot', arm: 37 }, aft],
  });

  it('fills a cargo area to its floor load times its floor area', () => {
    // 1,920 lb at 76,290 lb-in, plus 100 lb at +120: 2,020 lb at +43.708.
    const [normal] = findAdverseLoadings(pod, options).envelopes;
    const aft = normal?.aft;
    expect(aft?.loading.loads).toEqual([
      { stationId: 'pilot', kind: 'person', weight: 170 },
      { stationId: 'aft', kind: 'object', weight: 100 },
    ]);
    expect(aft?.weight).toBe(2020);
    expect(aft?.moment).toBe(88290);
    expect(aft?.check.status).toBe('within');
    expect(aft?.unboundedStationIds).toEqual([]);
    if (aft === undefined) {
      return;
    }
    const phases = findLoadingPhases(pod, aft.loading);
    expect(findViolations(pod, phases, aft.loading.loads)).toEqual([]);
  });

  it('keeps a maximum weight below the floor’s', () => {
    const [normal] = findAdverseLoadings(
      withAft({
        type: 'cargo',
        id: 'aft',
        arm: 120,
        maxWeight: 80,
        maxFloorLoad: 50,
        floorArea: 2,
      }),
      options,
    ).envelopes;
    expect(normal?.aft.loading.loads).toContainEqual({
      stationId: 'aft',
      kind: 'object',
      weight: 80,
    });
  });

  it('fills a cargo area bounded only by its floor', () => {
    // 60 lb/ft² on 2 ft²: 120 lb.
    const [normal] = findAdverseLoadings(
      withAft({
        type: 'cargo',
        id: 'aft',
        arm: 120,
        maxFloorLoad: 60,
        floorArea: 2,
      }),
      options,
    ).envelopes;
    expect(normal?.aft.loading.loads).toContainEqual({
      stationId: 'aft',
      kind: 'object',
      weight: 120,
    });
    expect(normal?.aft.unboundedStationIds).toEqual([]);
  });

  it('leaves a cargo area with a floor load and no floor area unbounded', () => {
    const [normal] = findAdverseLoadings(
      withAft({ type: 'cargo', id: 'aft', arm: 120, maxFloorLoad: 60 }),
      options,
    ).envelopes;
    expect(normal?.aft.unboundedStationIds).toEqual(['aft']);
    expect(normal?.aft.weight).toBe(1920);
  });

  it('fills to the product, which the average can judge an ulp over', () => {
    // 100 × 0.69 = 69, and 69 ÷ 0.69 = 100.00000000000001.
    const profile = withAft({
      type: 'cargo',
      id: 'aft',
      arm: 120,
      maxFloorLoad: 100,
      floorArea: 0.69,
    });
    const [normal] = findAdverseLoadings(profile, options).envelopes;
    const aft = normal?.aft;
    expect(aft?.loading.loads).toContainEqual({
      stationId: 'aft',
      kind: 'object',
      weight: 69,
    });
    if (aft === undefined) {
      return;
    }
    const phases = findLoadingPhases(profile, aft.loading);
    expect(findViolations(profile, phases, aft.loading.loads)).toEqual([
      {
        code: 'overMaxAverageFloorLoad',
        severity: 'error',
        stationId: 'aft',
        limit: 100,
        actual: 100.00000000000001,
        excess: 1.4210854715202004e-14,
      },
    ]);
  });
});
