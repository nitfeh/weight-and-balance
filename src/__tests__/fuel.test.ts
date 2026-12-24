import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type BurnSequence,
  type FixedArmFuelTank,
  type FuelLoad,
  type Loading,
  type VariableArmFuelTank,
  findBallastFuelProblems,
  findBurnSequenceProblems,
  findFuelMoment,
  findFuelProblems,
  findFuelUsedProblems,
  findRemainingFuel,
  fuelLoadSchema,
  hasMomentTable,
  isWithinMomentTable,
  resolveUsableFuel,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 6-1 (p. 6-2): two wing tanks of 105.0 gal, 103.0 gal
// usable, at +61.0. At 6 lb/gal (Fig. 6-3 loads 140 gal as 840 lb), each
// holds 630 lb, 12 lb of it unusable. Empty weight is Fig. 6-3's; the other
// weights only fill the profile. The envelope is ours.
const twin: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 3404,
  basicEmptyArm: 35.28,
  maxRampWeight: 5200,
  maxTakeoffWeight: 5200,
  maxLandingWeight: 5200,
  stations: [],
  fuelTanks: [
    { id: 'left', arm: 61, capacity: 630, unusableFuel: 12 },
    { id: 'right', arm: 61, capacity: 630, unusableFuel: 12 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 5200, arm: 32 }],
      aftLimits: [{ weight: 5200, arm: 43.6 }],
    },
  ],
};

const usable = (tankId: string, weight: number): FuelLoad => ({
  tankId,
  weight,
  basis: 'usable',
});
const total = (tankId: string, weight: number): FuelLoad => ({
  tankId,
  weight,
  basis: 'total',
});

describe('findFuelProblems', () => {
  // Fig. 6-3's 840 lb, split evenly between the tanks.
  it('finds no problems when every load fits its tank', () => {
    expect(
      findFuelProblems(twin, [usable('left', 420), usable('right', 420)]),
    ).toEqual([]);
  });

  it('finds no problems with no fuel loads', () => {
    expect(findFuelProblems(twin, [])).toEqual([]);
  });

  it.each([
    ['full usable fuel', usable('left', 618)],
    ['full total fuel', total('left', 630)],
    ['total fuel equal to the unusable fuel', total('left', 12)],
    ['no usable fuel', usable('left', 0)],
    [
      'parsed zero fuel with no basis',
      fuelLoadSchema.parse({ tankId: 'left', weight: 0 }),
    ],
  ])('accepts %s', (_, fuelLoad) => {
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([]);
  });

  it('reports a tank id that names no tank', () => {
    expect(findFuelProblems(twin, [usable('tip', 100)])).toEqual([
      { code: 'unknownTank', loadIndex: 0, tankId: 'tip' },
    ]);
  });

  it('reports every load after the first in the same tank', () => {
    expect(
      findFuelProblems(twin, [
        usable('left', 100),
        usable('left', 100),
        total('left', 100),
      ]),
    ).toEqual([
      { code: 'tankListedTwice', loadIndex: 1, tankId: 'left' },
      { code: 'tankListedTwice', loadIndex: 2, tankId: 'left' },
    ]);
  });

  it.each([
    ['usable fuel above usable capacity', usable('left', 618.0001)],
    ['total fuel above capacity', total('left', 630.0001)],
    [
      'parsed fuel with no basis above usable capacity',
      fuelLoadSchema.parse({ tankId: 'left', weight: 619 }),
    ],
  ])('reports %s', (_, fuelLoad) => {
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([
      { code: 'overCapacity', loadIndex: 0, tankId: 'left' },
    ]);
  });

  it.each([
    ['total fuel below the unusable fuel', total('left', 11.9)],
    ['zero total fuel', total('left', 0)],
  ])('reports %s', (_, fuelLoad) => {
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([
      { code: 'belowUnusableFuel', loadIndex: 0, tankId: 'left' },
    ]);
  });

  it('reports problems in load order, one for each load', () => {
    expect(
      findFuelProblems(twin, [
        total('right', 700),
        usable('left', 420),
        total('right', 0),
        usable('tip', 50),
      ]),
    ).toEqual([
      { code: 'overCapacity', loadIndex: 0, tankId: 'right' },
      { code: 'tankListedTwice', loadIndex: 2, tankId: 'right' },
      { code: 'unknownTank', loadIndex: 3, tankId: 'tip' },
    ]);
  });
});

describe('resolveUsableFuel', () => {
  it('keeps usable fuel as it is', () => {
    expect(
      resolveUsableFuel(twin, [usable('left', 420), usable('right', 420)]),
    ).toEqual([
      { tankId: 'left', weight: 420, unusableSubtracted: 0 },
      { tankId: 'right', weight: 420, unusableSubtracted: 0 },
    ]);
  });

  it('subtracts the unusable fuel from total fuel and reports it', () => {
    expect(
      resolveUsableFuel(twin, [total('left', 432), total('right', 432)]),
    ).toEqual([
      { tankId: 'left', weight: 420, unusableSubtracted: 12 },
      { tankId: 'right', weight: 420, unusableSubtracted: 12 },
    ]);
  });

  it('treats parsed fuel with no basis as usable fuel', () => {
    const fuelLoad = fuelLoadSchema.parse({ tankId: 'left', weight: 432 });
    expect(resolveUsableFuel(twin, [fuelLoad])).toEqual([
      { tankId: 'left', weight: 432, unusableSubtracted: 0 },
    ]);
  });

  it('treats unparsed fuel with no basis as usable fuel', () => {
    const fuelLoad = { tankId: 'left', weight: 618 } as FuelLoad;
    expect(findFuelProblems(twin, [fuelLoad])).toEqual([]);
    expect(resolveUsableFuel(twin, [fuelLoad])).toEqual([
      { tankId: 'left', weight: 618, unusableSubtracted: 0 },
    ]);
  });

  it('finds the problems of unparsed fuel with no basis as usable fuel', () => {
    const find = (weight: number, profile = twin) =>
      findFuelProblems(profile, [{ tankId: 'left', weight } as FuelLoad]).map(
        ({ code }) => code,
      );
    expect(find(619)).toEqual(['overCapacity']);
    expect(find(0)).toEqual([]);

    // A moment table that stops at 200 lb of usable fuel.
    const shortTable: AircraftProfile = {
      ...twin,
      fuelTanks: [
        {
          id: 'left',
          capacity: 630,
          unusableFuel: 12,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 200, moment: 12200 },
          ],
        },
      ],
    };
    expect(find(200, shortTable)).toEqual([]);
    expect(find(205, shortTable)).toEqual(['outsideMomentTable']);
  });

  it('gives no usable fuel for total fuel equal to the unusable fuel', () => {
    expect(resolveUsableFuel(twin, [total('left', 12)])).toEqual([
      { tankId: 'left', weight: 0, unusableSubtracted: 12 },
    ]);
  });

  it('returns nothing for no fuel loads', () => {
    expect(resolveUsableFuel(twin, [])).toEqual([]);
  });

  it('throws a RangeError for the first problem', () => {
    const fuelLoads = [
      usable('left', 420),
      usable('tip', 50),
      total('right', 0),
    ];
    expect(() => resolveUsableFuel(twin, fuelLoads)).toThrow(RangeError);
    expect(() => resolveUsableFuel(twin, fuelLoads)).toThrow(
      'Fuel load 1 in tank "tip": unknownTank',
    );
  });
});

describe('findFuelUsedProblems', () => {
  const loading = (
    fuelLoads: FuelLoad[],
    startAndTaxiFuel: number,
    fuelBurned: number,
  ): Loading => ({
    installedEquipmentIds: [],
    loads: [],
    fuelLoads,
    startAndTaxiFuel,
    fuelBurned,
  });
  const both = [usable('left', 420), total('right', 432)];

  it('finds no problem when the fuel used is less than the usable fuel', () => {
    expect(findFuelUsedProblems(twin, loading(both, 24, 600))).toEqual([]);
  });

  it('finds no problem when every bit of usable fuel is used', () => {
    expect(findFuelUsedProblems(twin, loading(both, 40, 800))).toEqual([]);
  });

  it('finds no problem with no fuel and no fuel used', () => {
    expect(findFuelUsedProblems(twin, loading([], 0, 0))).toEqual([]);
  });

  it('reports start and taxi fuel above the usable fuel', () => {
    expect(findFuelUsedProblems(twin, loading(both, 840.5, 0))).toEqual([
      { code: 'startAndTaxiFuelOverUsableFuel' },
    ]);
  });

  it('reports fuel burned above what is left after start and taxi', () => {
    expect(findFuelUsedProblems(twin, loading(both, 40, 800.5))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });

  it('reports any fuel used when no fuel is loaded', () => {
    expect(findFuelUsedProblems(twin, loading([], 0, 1))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });

  it('counts only the fuel loads with no problem', () => {
    const fuelLoads = [
      usable('left', 420),
      usable('left', 100),
      usable('tip', 100),
      total('right', 700),
    ];
    expect(findFuelUsedProblems(twin, loading(fuelLoads, 0, 420))).toEqual([]);
    expect(findFuelUsedProblems(twin, loading(fuelLoads, 0, 421))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });
});

describe('findFuelUsedProblems with destination alternates', () => {
  const loading = (alternateFuels: number[], fuelBurned = 600): Loading => ({
    installedEquipmentIds: [],
    loads: [],
    fuelLoads: [usable('left', 420), total('right', 432)],
    startAndTaxiFuel: 24,
    fuelBurned,
    alternates: alternateFuels.map((alternateFuel) => ({ alternateFuel })),
  });

  it('finds no problem when every alternate fuel is left at landing', () => {
    // 840 lb usable: 24 + 600 leaves 216 at landing.
    expect(findFuelUsedProblems(twin, loading([100, 216]))).toEqual([]);
  });

  it('reports the first alternate whose fuel is more than is left at landing', () => {
    expect(findFuelUsedProblems(twin, loading([100, 216.5, 300]))).toEqual([
      { code: 'alternateFuelOverRemainingFuel', alternateIndex: 1 },
    ]);
  });

  it('reports fuel burned first when the destination already runs dry', () => {
    expect(findFuelUsedProblems(twin, loading([300], 816.5))).toEqual([
      { code: 'fuelBurnedOverRemainingFuel' },
    ]);
  });
});

// FAA-H-8083-1B, Fig. 9-5 (p. 9-4): the fuel loading tables of a three-tank
// transport airplane. Moments are printed divided by 1,000. Tanks 1 and 3 share
// a table up to their full capacity of 12,000 lb. Tank 2 runs from 18,500 lb to
// its full capacity of 30,000 lb; its 8,500-12,000 lb rows aren't used, since
// the figure leaves out 12,500-18,000 lb, and its 26,500 lb row is left out
// because it prints 24,244 where 26,500 x 914.1 = 24,224. The figure prints
// 24,000 lb as "24.000". No unusable fuel is ours.
const fig95Wing = (id: string): VariableArmFuelTank => ({
  id,
  capacity: 12000,
  unusableFuel: 0,
  momentTable: [
    { weight: 8500, moment: 8_433_000 },
    { weight: 9000, moment: 8_937_000 },
    { weight: 9500, moment: 9_442_000 },
    { weight: 10000, moment: 9_947_000 },
    { weight: 10500, moment: 10_451_000 },
    { weight: 11000, moment: 10_957_000 },
    { weight: 11500, moment: 11_463_000 },
    { weight: 12000, moment: 11_970_000 },
  ],
});
const fig95Center: VariableArmFuelTank = {
  id: 'tank2',
  capacity: 30000,
  unusableFuel: 0,
  momentTable: [
    { weight: 18500, moment: 16_929_000 },
    { weight: 19000, moment: 17_385_000 },
    { weight: 19500, moment: 17_841_000 },
    { weight: 20000, moment: 18_298_000 },
    { weight: 20500, moment: 18_753_000 },
    { weight: 21000, moment: 19_209_000 },
    { weight: 21500, moment: 19_664_000 },
    { weight: 22000, moment: 20_121_000 },
    { weight: 22500, moment: 20_576_000 },
    { weight: 23000, moment: 21_034_000 },
    { weight: 23500, moment: 21_488_000 },
    { weight: 24000, moment: 21_943_000 },
    { weight: 24500, moment: 22_400_000 },
    { weight: 25000, moment: 22_855_000 },
    { weight: 25500, moment: 23_312_000 },
    { weight: 26000, moment: 23_767_000 },
    { weight: 27000, moment: 24_678_000 },
    { weight: 27500, moment: 25_132_000 },
    { weight: 28000, moment: 25_589_000 },
    { weight: 28500, moment: 26_043_000 },
    { weight: 29000, moment: 26_497_000 },
    { weight: 29500, moment: 26_954_000 },
    { weight: 30000, moment: 27_408_000 },
  ],
};
const tank1 = fig95Wing('tank1');
const fig61Left: FixedArmFuelTank = {
  id: 'left',
  arm: 61,
  capacity: 630,
  unusableFuel: 12,
};

// Fig. 9-5's tanks on Fig. 6-1's profile, which only fills the other fields.
const fig95: AircraftProfile = {
  ...twin,
  fuelTanks: [tank1, fig95Center, fig95Wing('tank3')],
};

describe('hasMomentTable', () => {
  it('tells a moment table from a fixed arm', () => {
    expect(hasMomentTable(tank1)).toBe(true);
    expect(hasMomentTable(fig61Left)).toBe(false);
  });
});

describe('findFuelMoment', () => {
  it('reads a row as printed', () => {
    expect(findFuelMoment(tank1, 10500)).toBe(10_451_000);
    expect(findFuelMoment(fig95Center, 28000)).toBe(25_589_000);
  });

  it('interpolates in a straight line between rows', () => {
    expect(findFuelMoment(tank1, 10250)).toBe(10_199_000);
  });

  it('interpolates across a row left out', () => {
    expect(findFuelMoment(fig95Center, 26500)).toBe(24_222_500);
  });

  it('reads the lowest and highest rows', () => {
    expect(findFuelMoment(tank1, 8500)).toBe(8_433_000);
    expect(findFuelMoment(tank1, 12000)).toBe(11_970_000);
  });

  it('reads rows given in any order', () => {
    const reversed = {
      ...tank1,
      momentTable: [...tank1.momentTable].reverse(),
    };
    expect(findFuelMoment(reversed, 10250)).toBe(10_199_000);
  });

  it('gives no fuel no moment, below the lowest row', () => {
    expect(findFuelMoment(tank1, 0)).toBe(0);
  });

  it.each([
    ['below the lowest row', 8000],
    ['above the highest row', 12000.5],
  ])('throws for a weight %s', (_, weight) => {
    expect(() => findFuelMoment(tank1, weight)).toThrow(RangeError);
  });

  it('multiplies a fixed arm', () => {
    expect(findFuelMoment(fig61Left, 420)).toBe(25_620);
  });
});

describe('isWithinMomentTable', () => {
  it.each([
    [0, true],
    [8499, false],
    [8500, true],
    [12000, true],
    [12001, false],
  ])('at %d lb is %s', (weight, expected) => {
    expect(isWithinMomentTable(tank1, weight)).toBe(expected);
  });

  it('is always within for a fixed arm', () => {
    expect(isWithinMomentTable(fig61Left, 1)).toBe(true);
  });
});

describe('findFuelProblems with a moment table', () => {
  it('accepts fuel within the table, and no fuel', () => {
    expect(
      findFuelProblems(fig95, [
        usable('tank1', 10500),
        usable('tank2', 28000),
        usable('tank3', 0),
      ]),
    ).toEqual([]);
  });

  it('reports usable fuel below the table', () => {
    expect(findFuelProblems(fig95, [usable('tank1', 8000)])).toEqual([
      { code: 'outsideMomentTable', loadIndex: 0, tankId: 'tank1' },
    ]);
  });

  it('checks total fuel once its unusable fuel is taken off', () => {
    const withUnusable: AircraftProfile = {
      ...fig95,
      fuelTanks: [{ ...tank1, capacity: 12100, unusableFuel: 100 }],
    };
    expect(findFuelProblems(withUnusable, [total('tank1', 8600)])).toEqual([]);
    expect(findFuelProblems(withUnusable, [total('tank1', 8550)])).toEqual([
      { code: 'outsideMomentTable', loadIndex: 0, tankId: 'tank1' },
    ]);
  });

  it('reports usable fuel above a table that stops below capacity', () => {
    const roomy: AircraftProfile = {
      ...fig95,
      fuelTanks: [{ ...fig95Center, capacity: 32000 }],
    };
    expect(findFuelProblems(roomy, [usable('tank2', 31000)])).toEqual([
      { code: 'outsideMomentTable', loadIndex: 0, tankId: 'tank2' },
    ]);
  });

  it('reports over capacity before the table', () => {
    expect(findFuelProblems(fig95, [usable('tank1', 13000)])).toEqual([
      { code: 'overCapacity', loadIndex: 0, tankId: 'tank1' },
    ]);
  });
});

describe('findFuelUsedProblems at destination alternates with a moment table', () => {
  it("reports an alternate's fuel left below the table after the destination's", () => {
    // 28,000 lb in tank 2 and 9,000 used leaves 19,000 at landing, and
    // 1,000 more for the alternate leaves 18,000, below the 18,500 lb row.
    expect(
      findFuelUsedProblems(fig95, {
        installedEquipmentIds: [],
        loads: [],
        fuelLoads: [usable('tank2', 28000)],
        startAndTaxiFuel: 0,
        fuelBurned: 9000,
        alternates: [{ alternateFuel: 500 }, { alternateFuel: 1000 }],
      }),
    ).toEqual([
      {
        code: 'remainingFuelBelowMomentTable',
        phase: 'landing',
        alternateIndex: 1,
        tankId: 'tank2',
        weight: 18000,
        lowestWeight: 18500,
      },
    ]);
  });
});

describe('findRemainingFuel', () => {
  const usableFuel = [
    { tankId: 'main', weight: 120, unusableSubtracted: 10 },
    { tankId: 'aux', weight: 60, unusableSubtracted: 0 },
  ];

  it('takes fuel used from every tank in proportion to its usable fuel', () => {
    expect(findRemainingFuel(usableFuel, 6)).toEqual([
      { tankId: 'main', weight: 116 },
      { tankId: 'aux', weight: 58 },
    ]);
  });

  it('keeps every tank full with no fuel used', () => {
    expect(findRemainingFuel(usableFuel, 0)).toEqual([
      { tankId: 'main', weight: 120 },
      { tankId: 'aux', weight: 60 },
    ]);
  });

  it('empties every tank when all the usable fuel is used', () => {
    expect(findRemainingFuel(usableFuel, 180)).toEqual([
      { tankId: 'main', weight: 0 },
      { tankId: 'aux', weight: 0 },
    ]);
  });
});

describe('findFuelUsedProblems with a moment table', () => {
  const loading = (
    fuelLoads: FuelLoad[],
    startAndTaxiFuel: number,
    fuelBurned: number,
  ): Loading => ({
    installedEquipmentIds: [],
    loads: [],
    fuelLoads,
    startAndTaxiFuel,
    fuelBurned,
  });
  const center = [usable('tank2', 28000)];

  it('finds no problem while the fuel left stays within the table', () => {
    expect(findFuelUsedProblems(fig95, loading(center, 500, 9000))).toEqual([]);
  });

  it('reports fuel at landing below the table', () => {
    expect(findFuelUsedProblems(fig95, loading(center, 0, 10000))).toEqual([
      {
        code: 'remainingFuelBelowMomentTable',
        phase: 'landing',
        tankId: 'tank2',
        weight: 18000,
        lowestWeight: 18500,
      },
    ]);
  });

  it('reports takeoff and then landing', () => {
    expect(findFuelUsedProblems(fig95, loading(center, 10000, 0))).toEqual([
      {
        code: 'remainingFuelBelowMomentTable',
        phase: 'takeoff',
        tankId: 'tank2',
        weight: 18000,
        lowestWeight: 18500,
      },
      {
        code: 'remainingFuelBelowMomentTable',
        phase: 'landing',
        tankId: 'tank2',
        weight: 18000,
        lowestWeight: 18500,
      },
    ]);
  });

  it('accepts every bit of usable fuel used', () => {
    expect(findFuelUsedProblems(fig95, loading(center, 0, 28000))).toEqual([]);
  });

  it('reports only the tanks that fall below their table', () => {
    // 3,100 lb used of 31,000 leaves 10,800 lb in tank 1 and 17,100 lb in tank 2.
    const fuelLoads = [usable('tank1', 12000), usable('tank2', 19000)];
    expect(findFuelUsedProblems(fig95, loading(fuelLoads, 0, 3100))).toEqual([
      {
        code: 'remainingFuelBelowMomentTable',
        phase: 'landing',
        tankId: 'tank2',
        weight: 17100,
        lowestWeight: 18500,
      },
    ]);
  });
});

// Hand-worked, the two-tank profile of the loading-phase tests: main 120 lb
// usable at +48 (130 lb with 10 lb unusable), aux 60 lb at +60.
const mainAndAux: AircraftProfile = {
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
      forwardLimits: [{ weight: 2000, arm: 35 }],
      aftLimits: [{ weight: 2000, arm: 50 }],
    },
  ],
};
const auxThenMain: BurnSequence = [{ tankIds: ['aux'] }, { tankIds: ['main'] }];
const mainAuxMain: BurnSequence = [
  { tankIds: ['main'], weight: 10 },
  { tankIds: ['aux'] },
  { tankIds: ['main'] },
];

describe('findRemainingFuel with a burn sequence', () => {
  const usableFuel = [
    { tankId: 'main', weight: 120, unusableSubtracted: 10 },
    { tankId: 'aux', weight: 60, unusableSubtracted: 0 },
  ];

  it('burns the first step’s tanks before the next', () => {
    expect(findRemainingFuel(usableFuel, 6, auxThenMain)).toEqual([
      { tankId: 'main', weight: 120 },
      { tankId: 'aux', weight: 54 },
    ]);
    expect(findRemainingFuel(usableFuel, 96, auxThenMain)).toEqual([
      { tankId: 'main', weight: 84 },
      { tankId: 'aux', weight: 0 },
    ]);
  });

  it('stops a step at its weight and comes back to a tank', () => {
    expect(findRemainingFuel(usableFuel, 6, mainAuxMain)).toEqual([
      { tankId: 'main', weight: 114 },
      { tankId: 'aux', weight: 60 },
    ]);
    expect(findRemainingFuel(usableFuel, 10, mainAuxMain)).toEqual([
      { tankId: 'main', weight: 110 },
      { tankId: 'aux', weight: 60 },
    ]);
    expect(findRemainingFuel(usableFuel, 96, mainAuxMain)).toEqual([
      { tankId: 'main', weight: 84 },
      { tankId: 'aux', weight: 0 },
    ]);
  });

  it('burns tanks in one step in proportion to the fuel in each', () => {
    const both: BurnSequence = [{ tankIds: ['main', 'aux'] }];
    for (const fuelUsed of [0, 6, 96, 180]) {
      expect(findRemainingFuel(usableFuel, fuelUsed, both)).toEqual(
        findRemainingFuel(usableFuel, fuelUsed),
      );
    }
  });

  it('splits a step in proportion to the fuel left when it starts', () => {
    // 20 lb from main leaves 100 and 60; the next 32 lb come out 20 and 12.
    const sequence: BurnSequence = [
      { tankIds: ['main'], weight: 20 },
      { tankIds: ['main', 'aux'] },
    ];
    expect(findRemainingFuel(usableFuel, 52, sequence)).toEqual([
      { tankId: 'main', weight: 80 },
      { tankId: 'aux', weight: 48 },
    ]);
  });

  it('keeps every tank full with no fuel used', () => {
    expect(findRemainingFuel(usableFuel, 0, auxThenMain)).toEqual([
      { tankId: 'main', weight: 120 },
      { tankId: 'aux', weight: 60 },
    ]);
  });

  it('empties every tank when all the usable fuel is used', () => {
    expect(findRemainingFuel(usableFuel, 180, mainAuxMain)).toEqual([
      { tankId: 'main', weight: 0 },
      { tankId: 'aux', weight: 0 },
    ]);
  });

  it('treats a tank with no fuel given as empty', () => {
    expect(
      findRemainingFuel(
        [{ tankId: 'main', weight: 120, unusableSubtracted: 10 }],
        30,
        [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
      ),
    ).toEqual([{ tankId: 'main', weight: 90 }]);
  });

  it('throws a RangeError for a step asking more than its tanks hold', () => {
    const sequence: BurnSequence = [
      { tankIds: ['aux'], weight: 70 },
      { tankIds: ['main'] },
    ];
    expect(findRemainingFuel(usableFuel, 60, sequence)).toEqual([
      { tankId: 'main', weight: 120 },
      { tankId: 'aux', weight: 0 },
    ]);
    expect(() => findRemainingFuel(usableFuel, 61, sequence)).toThrow(
      new RangeError('Burn sequence step 0: burnStepOverFuel'),
    );
  });

  it('throws a RangeError for fuel used beyond the sequence', () => {
    const sequence: BurnSequence = [
      { tankIds: ['main'], weight: 10 },
      { tankIds: ['aux'] },
    ];
    expect(findRemainingFuel(usableFuel, 70, sequence)).toEqual([
      { tankId: 'main', weight: 110 },
      { tankId: 'aux', weight: 0 },
    ]);
    expect(() => findRemainingFuel(usableFuel, 71, sequence)).toThrow(
      new RangeError('Burn sequence: fuelUsedBeyondBurnSequence'),
    );
  });
});

describe('findBurnSequenceProblems', () => {
  it('finds nothing when the sequence names every tank and nothing else', () => {
    expect(findBurnSequenceProblems(mainAndAux, auxThenMain)).toEqual([]);
    expect(findBurnSequenceProblems(mainAndAux, mainAuxMain)).toEqual([]);
  });

  it('finds nothing with no sequence', () => {
    expect(findBurnSequenceProblems(mainAndAux, undefined)).toEqual([]);
  });

  it('finds unknown tanks, then tanks left out', () => {
    expect(
      findBurnSequenceProblems(mainAndAux, [
        { tankIds: ['tip', 'aux'] },
        { tankIds: ['mian'] },
      ]),
    ).toEqual([
      { code: 'unknownTank', stepIndex: 0, tankId: 'tip' },
      { code: 'unknownTank', stepIndex: 1, tankId: 'mian' },
      { code: 'tankNotInBurnSequence', tankId: 'main' },
    ]);
  });

  it('compares ids exactly', () => {
    expect(
      findBurnSequenceProblems(mainAndAux, [
        { tankIds: ['Aux'] },
        { tankIds: ['main'] },
      ]),
    ).toEqual([
      { code: 'unknownTank', stepIndex: 0, tankId: 'Aux' },
      { code: 'tankNotInBurnSequence', tankId: 'aux' },
    ]);
  });
});

describe('findFuelUsedProblems with a burn sequence', () => {
  const loading = (
    burnSequence: BurnSequence | undefined,
    startAndTaxiFuel = 6,
    fuelBurned = 90,
  ): Loading => ({
    installedEquipmentIds: [],
    loads: [],
    fuelLoads: [total('main', 130), usable('aux', 60)],
    startAndTaxiFuel,
    fuelBurned,
    ...(burnSequence === undefined ? {} : { burnSequence }),
  });

  it('finds no problem when the sequence supplies the fuel used', () => {
    expect(findFuelUsedProblems(mainAndAux, loading(auxThenMain))).toEqual([]);
    expect(findFuelUsedProblems(mainAndAux, loading(mainAuxMain))).toEqual([]);
    expect(
      findFuelUsedProblems(mainAndAux, loading(mainAuxMain, 0, 180)),
    ).toEqual([]);
  });

  it('reports a step asking more than its tanks hold where it is reached', () => {
    expect(
      findFuelUsedProblems(
        mainAndAux,
        loading([{ tankIds: ['aux'], weight: 70 }, { tankIds: ['main'] }]),
      ),
    ).toEqual([
      {
        code: 'burnStepOverFuel',
        phase: 'landing',
        stepIndex: 0,
        weight: 70,
        fuelInTanks: 60,
      },
    ]);
  });

  it('reports fuel used beyond the sequence', () => {
    expect(
      findFuelUsedProblems(
        mainAndAux,
        loading([{ tankIds: ['main'], weight: 10 }, { tankIds: ['aux'] }]),
      ),
    ).toEqual([
      {
        code: 'fuelUsedBeyondBurnSequence',
        phase: 'landing',
        fuelUsed: 96,
        sequenceFuel: 70,
      },
    ]);
  });

  it('reports fuel used beyond the sequence at an alternate', () => {
    // The sequence supplies 70 lb: landing at 60 lb used is inside it, the
    // alternate at 84 is not.
    expect(
      findFuelUsedProblems(mainAndAux, {
        ...loading(
          [{ tankIds: ['main'], weight: 10 }, { tankIds: ['aux'] }],
          6,
          54,
        ),
        alternates: [{ alternateFuel: 10 }, { alternateFuel: 24 }],
      }),
    ).toEqual([
      {
        code: 'fuelUsedBeyondBurnSequence',
        phase: 'landing',
        alternateIndex: 1,
        fuelUsed: 84,
        sequenceFuel: 70,
      },
    ]);
  });

  it('reports takeoff alone when the sequence already fails there', () => {
    expect(
      findFuelUsedProblems(
        mainAndAux,
        loading([{ tankIds: ['main'], weight: 10 }, { tankIds: ['aux'] }], 80),
      ),
    ).toEqual([
      {
        code: 'fuelUsedBeyondBurnSequence',
        phase: 'takeoff',
        fuelUsed: 80,
        sequenceFuel: 70,
      },
    ]);
  });

  it('reports unknown and left-out tanks before walking the sequence', () => {
    expect(
      findFuelUsedProblems(
        mainAndAux,
        loading([{ tankIds: ['aux'], weight: 70 }, { tankIds: ['mian'] }]),
      ),
    ).toEqual([
      { code: 'unknownTank', stepIndex: 1, tankId: 'mian' },
      { code: 'tankNotInBurnSequence', tankId: 'main' },
    ]);
  });

  it('checks the sequence only when fuel is used', () => {
    expect(
      findFuelUsedProblems(mainAndAux, loading([{ tankIds: ['aux'] }], 0, 0)),
    ).toEqual([]);
  });

  it('uses the profile’s sequence, and the loading’s over it', () => {
    const profile: AircraftProfile = {
      ...mainAndAux,
      burnSequence: [{ tankIds: ['aux'] }],
    };
    expect(findFuelUsedProblems(profile, loading(undefined))).toEqual([
      { code: 'tankNotInBurnSequence', tankId: 'main' },
    ]);
    expect(findFuelUsedProblems(profile, loading(auxThenMain))).toEqual([]);
  });

  it('reports fuel used beyond the usable fuel first', () => {
    expect(
      findFuelUsedProblems(mainAndAux, loading([{ tankIds: ['aux'] }], 0, 181)),
    ).toEqual([{ code: 'fuelBurnedOverRemainingFuel' }]);
  });

  describe('with a moment table', () => {
    // Ours: the aux tank as a table from 30 lb at +50 to 60 lb at +60.
    const tabled: AircraftProfile = {
      ...mainAndAux,
      fuelTanks: [
        { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
        {
          id: 'aux',
          capacity: 60,
          unusableFuel: 0,
          momentTable: [
            { weight: 30, moment: 1500 },
            { weight: 60, moment: 3600 },
          ],
        },
      ],
    };

    it('reports fuel left below the table when burned in proportion', () => {
      expect(findFuelUsedProblems(tabled, loading(undefined))).toEqual([
        {
          code: 'remainingFuelBelowMomentTable',
          phase: 'landing',
          tankId: 'aux',
          weight: 28,
          lowestWeight: 30,
        },
      ]);
    });

    it('finds none when the sequence burns the tank empty', () => {
      expect(findFuelUsedProblems(tabled, loading(auxThenMain))).toEqual([]);
    });

    it('reports fuel the sequence leaves below the table', () => {
      expect(
        findFuelUsedProblems(
          tabled,
          loading([
            { tankIds: ['aux'], weight: 40 },
            { tankIds: ['main'] },
            { tankIds: ['aux'] },
          ]),
        ),
      ).toEqual([
        {
          code: 'remainingFuelBelowMomentTable',
          phase: 'landing',
          tankId: 'aux',
          weight: 20,
          lowestWeight: 30,
        },
      ]);
    });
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

describe('findBallastFuelProblems', () => {
  it('finds none for ballast fuel that fits', () => {
    expect(findBallastFuelProblems(ballastTanks, withBallastFuel)).toEqual([]);
  });

  it('finds unknown tanks, tanks listed twice and fuel over capacity, in list order', () => {
    expect(
      findBallastFuelProblems(ballastTanks, {
        ...withBallastFuel,
        ballastFuel: [
          { tankId: 'ghost', weight: 1 },
          { tankId: 'main', weight: 80 },
          { tankId: 'main', weight: 10 },
          { tankId: 'aux', weight: 60 },
        ],
      }),
    ).toEqual([
      { code: 'unknownTank', ballastIndex: 0, tankId: 'ghost' },
      { code: 'tankListedTwice', ballastIndex: 2, tankId: 'main' },
      { code: 'overCapacity', ballastIndex: 3, tankId: 'aux' },
    ]);
  });

  it('finds ballast fuel outside the moment table, alone or with the fuel load', () => {
    const fromHundred: AircraftProfile = {
      ...ballastTanks,
      fuelTanks: [
        {
          id: 'main',
          capacity: 350,
          unusableFuel: 0,
          momentTable: [
            { weight: 100, moment: 2000 },
            { weight: 300, moment: 9000 },
          ],
        },
      ],
    };
    const loading = (weight: number): Loading => ({
      ...withBallastFuel,
      fuelLoads: [{ tankId: 'main', weight: 150, basis: 'usable' }],
      ballastFuel: [{ tankId: 'main', weight }],
    });
    expect(findBallastFuelProblems(fromHundred, loading(50))).toEqual([
      { code: 'outsideMomentTable', ballastIndex: 0, tankId: 'main' },
    ]);
    expect(findBallastFuelProblems(fromHundred, loading(160))).toEqual([
      { code: 'outsideMomentTable', ballastIndex: 0, tankId: 'main' },
    ]);
    expect(findBallastFuelProblems(fromHundred, loading(100))).toEqual([]);
    // The fuel left plus the ballast stays in the table where the fuel alone
    // would fall below it.
    const burned = { ...loading(100), fuelBurned: 130 };
    expect(findFuelUsedProblems(fromHundred, burned)).toEqual([]);
    const { ballastFuel: _ballastFuel, ...without } = burned;
    expect(findFuelUsedProblems(fromHundred, without)).toMatchObject([
      { code: 'remainingFuelBelowMomentTable', phase: 'landing' },
    ]);
  });
});
