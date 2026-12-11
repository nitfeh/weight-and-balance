import { describe, expect, it } from 'vitest';

import {
  type FuelMomentIndexTable,
  type VariableArmFuelTank,
  convertMomentIndexTable,
  findArmFromMomentIndex,
  findFuelMoment,
  findMomentFromIndex,
  findMomentIndex,
  fuelMomentTableSchema,
} from '@/weight-and-balance.js';

describe('findMomentIndex', () => {
  it('divides FAA Fig. 5-3’s moment by 1,000, printed 131.8 in Fig. 5-7', () => {
    expect(findMomentIndex(131806.2, 1000)).toBeCloseTo(131.8062, 10);
  });

  it('divides by 100', () => {
    expect(findMomentIndex(429562, 100)).toBe(4295.62);
  });

  it('returns a full moment unchanged with a factor of 1, negative too', () => {
    expect(findMomentIndex(-192.76, 1)).toBe(-192.76);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'throws a RangeError for a moment of %s',
    (moment) => {
      expect(() => findMomentIndex(moment, 100)).toThrow(RangeError);
    },
  );
});

describe('findMomentFromIndex', () => {
  it('multiplies FAA Fig. 7-5’s total index by 100', () => {
    expect(findMomentFromIndex(686.1, 100)).toBeCloseTo(68610, 8);
  });

  it('multiplies by 1,000', () => {
    expect(findMomentFromIndex(67.7, 1000)).toBe(67700);
  });

  it('keeps a negative index negative', () => {
    expect(findMomentFromIndex(-1.93, 100)).toBeCloseTo(-193, 10);
  });

  it.each([Number.NaN, Number.NEGATIVE_INFINITY])(
    'throws a RangeError for an index of %s',
    (momentIndex) => {
      expect(() => findMomentFromIndex(momentIndex, 100)).toThrow(RangeError);
    },
  );
});

describe('findArmFromMomentIndex', () => {
  // FAA-H-8083-1B. Printed indexes are rounded, so each CG is matched to the
  // precision it is printed with.
  it.each([
    ['Fig. 7-5’s altered empty weight, +36.4', 1882.5, 686.1, 100, 36.4],
    ['Fig. 6-6’s takeoff, 113.6 (p. 6-3)', 3781, 4296, 100, 113.6],
    ['Fig. 9-52’s cargo loading, 296.2', 14671, 43452, 100, 296.2],
    ['Fig. 9-56’s takeoff, 298.0', 15471, 46106, 100, 298.0],
    ['Fig. 9-57’s landing, 297.5', 13975, 41571, 100, 297.5],
    ['p. 9-15’s loading, 292.9', 14729, 43139, 100, 292.9],
  ] as const)('finds %s', (_, weight, momentIndex, factor, cg) => {
    expect(findArmFromMomentIndex(weight, momentIndex, factor)).toBeCloseTo(
      cg,
      1,
    );
  });

  it('finds Fig. 5-7’s basic empty weight arm, +36.1 in Fig. 5-3', () => {
    expect(findArmFromMomentIndex(1874, 67.7, 1000)).toBeCloseTo(36.1, 1);
  });

  it('is the index times the factor over the weight, raw', () => {
    expect(findArmFromMomentIndex(3781, 4296, 100)).toBe(429600 / 3781);
  });

  it('gives a negative arm for a negative index', () => {
    expect(findArmFromMomentIndex(12.2, -1.93, 100)).toBeCloseTo(
      -193 / 12.2,
      10,
    );
  });

  it.each([0, -10, Number.NaN, Number.POSITIVE_INFINITY])(
    'throws a RangeError for a weight of %s',
    (weight) => {
      expect(() => findArmFromMomentIndex(weight, 10, 100)).toThrow(RangeError);
    },
  );

  it('throws a RangeError for an index that is not finite', () => {
    expect(() => findArmFromMomentIndex(100, Number.NaN, 100)).toThrow(
      RangeError,
    );
  });
});

// FAA-H-8083-1B, Fig. 6-9 (p. 6-5): usable fuel at arm +117, moment/100, by
// pounds. The zero row is ours; the figure starts at 10 gal.
const fig69: FuelMomentIndexTable = {
  reductionFactor: 100,
  rows: [
    { weight: 0, moment: 0 },
    { weight: 60, moment: 70 },
    { weight: 120, moment: 140 },
    { weight: 180, moment: 211 },
    { weight: 240, moment: 281 },
    { weight: 300, moment: 351 },
    { weight: 360, moment: 421 },
    { weight: 420, moment: 491 },
    { weight: 480, moment: 562 },
    { weight: 540, moment: 632 },
    { weight: 600, moment: 702 },
  ],
};

describe('convertMomentIndexTable', () => {
  it('turns Fig. 6-9’s moment/100 rows into full moments', () => {
    expect(convertMomentIndexTable(fig69)).toEqual([
      { weight: 0, moment: 0 },
      { weight: 60, moment: 7000 },
      { weight: 120, moment: 14000 },
      { weight: 180, moment: 21100 },
      { weight: 240, moment: 28100 },
      { weight: 300, moment: 35100 },
      { weight: 360, moment: 42100 },
      { weight: 420, moment: 49100 },
      { weight: 480, moment: 56200 },
      { weight: 540, moment: 63200 },
      { weight: 600, moment: 70200 },
    ]);
  });

  it('gives a table the moment table schema accepts', () => {
    const table = convertMomentIndexTable(fig69);

    expect(fuelMomentTableSchema.parse(table)).toEqual(table);
  });

  it('keeps the rows in their order and multiplies by 1,000', () => {
    expect(
      convertMomentIndexTable({
        reductionFactor: 1000,
        rows: [
          { weight: 20, moment: 0.9 },
          { weight: 10, moment: -0.45 },
        ],
      }),
    ).toEqual([
      { weight: 20, moment: 900 },
      { weight: 10, moment: -450 },
    ]);
  });

  it('reads Fig. 6-6’s fuel back through a tank', () => {
    const tank: VariableArmFuelTank = {
      id: 'main',
      capacity: 600,
      unusableFuel: 0,
      momentTable: convertMomentIndexTable(fig69),
    };

    // Ramp fuel 480 lb, printed 562. Takeoff fuel is 24 lb less, printed
    // 562 − 28 = 534; landing fuel is 210 lb less again, 534 − 246 = 288.
    expect(findFuelMoment(tank, 480)).toBe(56200);
    expect(findMomentIndex(findFuelMoment(tank, 456), 100)).toBeCloseTo(
      533.6,
      10,
    );
    expect(findMomentIndex(findFuelMoment(tank, 246), 100)).toBeCloseTo(
      288,
      10,
    );
  });
});
