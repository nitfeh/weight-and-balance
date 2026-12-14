import { describe, expect, it } from 'vitest';

import {
  type MaxLandingWeightLine,
  maxLandingWeightLineSchema,
  maxLandingWeightPointSchema,
} from '@/weight-and-balance.js';

// Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15 (p. 2-10):
// the maximum landing weight runs from 3,210 lb at 141.4 in to 3,400 lb at
// 142.7 in.
const line: MaxLandingWeightLine = [
  { arm: 141.4, weight: 3210 },
  { arm: 142.7, weight: 3400 },
];

describe('maxLandingWeightPointSchema', () => {
  it.each([
    ['a point', { arm: 141.4, weight: 3210 }],
    ['a negative arm', { arm: -4, weight: 3210 }],
  ])('accepts %s', (_, point) => {
    expect(maxLandingWeightPointSchema.parse(point)).toEqual(point);
  });

  it.each([
    ['a zero weight', { arm: 141.4, weight: 0 }],
    ['a negative weight', { arm: 141.4, weight: -3210 }],
    ['an arm of NaN', { arm: Number.NaN, weight: 3210 }],
    ['a missing arm', { weight: 3210 }],
    ['a misspelled key', { arm: 141.4, wieght: 3210 }],
  ])('rejects %s', (_, point) => {
    expect(maxLandingWeightPointSchema.safeParse(point).success).toBe(false);
  });
});

describe('maxLandingWeightLineSchema', () => {
  it('accepts a line', () => {
    expect(maxLandingWeightLineSchema.parse(line)).toEqual(line);
  });

  it('accepts points in any order', () => {
    const reversed = [...line].reverse();
    expect(maxLandingWeightLineSchema.parse(reversed)).toEqual(reversed);
  });

  it('accepts a line falling aft', () => {
    // Ours.
    const falling = [
      { arm: 146, weight: 3400 },
      { arm: 147.3, weight: 3210 },
    ];
    expect(maxLandingWeightLineSchema.parse(falling)).toEqual(falling);
  });

  it.each([
    ['no points', []],
    ['one point', [{ arm: 141.4, weight: 3210 }]],
    [
      'two points at one arm',
      [
        { arm: 141.4, weight: 3210 },
        { arm: 141.4, weight: 3400 },
      ],
    ],
  ])('rejects %s', (_, points) => {
    expect(maxLandingWeightLineSchema.safeParse(points).success).toBe(false);
  });
});
