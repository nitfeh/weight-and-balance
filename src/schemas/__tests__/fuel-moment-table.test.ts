import { describe, expect, it } from 'vitest';

import {
  type FuelMomentTable,
  fuelMomentTableSchema,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 9-5 (p. 9-4): the first rows of the fuel loading table
// for tanks 1 and 3, moments printed divided by 1,000.
const table: FuelMomentTable = [
  { weight: 8500, moment: 8_433_000 },
  { weight: 9000, moment: 8_937_000 },
  { weight: 9500, moment: 9_442_000 },
];

describe('fuelMomentTableSchema', () => {
  it.each([
    ['a table', table],
    ['rows in any order', [...table].reverse()],
    [
      'a row at zero weight with zero moment',
      [{ weight: 0, moment: 0 }, ...table],
    ],
    [
      'negative moments',
      [
        { weight: 10, moment: -140 },
        { weight: 20, moment: -280 },
      ],
    ],
  ])('accepts %s', (_, rows) => {
    expect(fuelMomentTableSchema.parse(rows)).toEqual(rows);
  });

  it.each([
    ['no rows', []],
    ['one row', [{ weight: 8500, moment: 8_433_000 }]],
    ['a weight given twice', [...table, { weight: 9000, moment: 8_940_000 }]],
    ['a negative weight', [...table, { weight: -10, moment: -9920 }]],
    ['a moment at zero weight', [{ weight: 0, moment: 10 }, ...table]],
    [
      'an infinite moment',
      [...table, { weight: 10_000, moment: Number.POSITIVE_INFINITY }],
    ],
    ['a weight of NaN', [...table, { weight: Number.NaN, moment: 0 }]],
    ['a misspelled key', [...table, { weight: 10_000, momnet: 9_947_000 }]],
  ])('rejects %s', (_, rows) => {
    expect(fuelMomentTableSchema.safeParse(rows).success).toBe(false);
  });
});
