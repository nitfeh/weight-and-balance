import { describe, expect, it } from 'vitest';

import {
  type CautionThresholds,
  cautionThresholdsSchema,
} from '@/weight-and-balance.js';

const thresholds: CautionThresholds = {
  cgArm: 1,
  phaseWeight: 50,
  stationWeight: 10,
  floorLoad: 5,
};

describe('cautionThresholdsSchema', () => {
  it('accepts every threshold', () => {
    expect(cautionThresholdsSchema.parse(thresholds)).toEqual(thresholds);
  });

  it('accepts no thresholds', () => {
    expect(cautionThresholdsSchema.parse({})).toEqual({});
  });

  it('accepts a zero threshold', () => {
    expect(cautionThresholdsSchema.parse({ cgArm: 0 })).toEqual({ cgArm: 0 });
  });

  it.each([
    ['a negative CG threshold', { cgArm: -1 }],
    ['a CG threshold that is not a number', { cgArm: Number.NaN }],
    ['an infinite CG threshold', { cgArm: Number.POSITIVE_INFINITY }],
    ['a negative phase weight threshold', { phaseWeight: -50 }],
    ['a station weight threshold given as text', { stationWeight: '10' }],
    ['a negative floor load threshold', { floorLoad: -1 }],
    ['an unknown key', { cg: 1 }],
  ])('rejects %s', (_, change) => {
    expect(
      cautionThresholdsSchema.safeParse({ ...thresholds, ...change }).success,
    ).toBe(false);
  });
});
