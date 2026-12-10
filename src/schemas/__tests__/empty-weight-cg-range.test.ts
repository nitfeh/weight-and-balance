import { describe, expect, it } from 'vitest';

import {
  type EmptyWeightCgRange,
  emptyWeightCgRangeSchema,
} from '../../weight-and-balance.js';

// TCDS A-675, Rev. 7, p. 1: Model 50-C, empty weight C.G. range (+14.3) to
// (+20.5) with standard fuel tank only.
const range: EmptyWeightCgRange = { forwardArm: 14.3, aftArm: 20.5 };

describe('emptyWeightCgRangeSchema', () => {
  it('accepts a range', () => {
    expect(emptyWeightCgRangeSchema.parse(range)).toEqual(range);
  });

  it('accepts negative arms', () => {
    const negative = { forwardArm: -4, aftArm: -1.5 };
    expect(emptyWeightCgRangeSchema.parse(negative)).toEqual(negative);
  });

  it('accepts a range of one arm', () => {
    const single = { forwardArm: 14.3, aftArm: 14.3 };
    expect(emptyWeightCgRangeSchema.parse(single)).toEqual(single);
  });

  it.each([
    ['a forward arm aft of the aft arm', { forwardArm: 20.5, aftArm: 14.3 }],
    ['a missing aft arm', { forwardArm: 14.3 }],
    ['a missing forward arm', { aftArm: 20.5 }],
    ['an infinite arm', { ...range, aftArm: Number.POSITIVE_INFINITY }],
    ['an arm of NaN', { ...range, forwardArm: Number.NaN }],
    ['a misspelled key', { forwardArm: 14.3, aftArn: 20.5 }],
  ])('rejects %s', (_, value) => {
    expect(emptyWeightCgRangeSchema.safeParse(value).success).toBe(false);
  });
});
