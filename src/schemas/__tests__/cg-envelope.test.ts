import { describe, expect, it } from 'vitest';

import {
  type CgEnvelope,
  type CgMomentLimits,
  cgEnvelopeSchema,
  cgMomentLimitsSchema,
  standardEnvelopeCategorySchema,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, p. 2-6: Cirrus SR20 CG range, S/N 1148 and on.
const sr20: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 2110, arm: 138.7 },
    { weight: 2694, arm: 141.0 },
    { weight: 3000, arm: 144.1 },
  ],
  aftLimits: [
    { weight: 2110, arm: 144.6 },
    { weight: 2570, arm: 147.4 },
    { weight: 2900, arm: 148.1 },
    { weight: 3000, arm: 148.0 },
  ],
};

describe('cgEnvelopeSchema', () => {
  it('accepts an envelope', () => {
    expect(cgEnvelopeSchema.parse(sr20)).toEqual(sr20);
  });

  it('accepts points in any order', () => {
    const envelope = {
      ...sr20,
      forwardLimits: [...sr20.forwardLimits].reverse(),
    };
    expect(cgEnvelopeSchema.parse(envelope)).toEqual(envelope);
  });

  it('accepts one point on a line', () => {
    const envelope = {
      ...sr20,
      forwardLimits: [{ weight: 3000, arm: 144.1 }],
    };
    expect(cgEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });

  it('accepts a category of its own', () => {
    const envelope = { ...sr20, category: 'aerobatic' };
    expect(cgEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });

  it('accepts a negative arm', () => {
    const envelope = {
      ...sr20,
      forwardLimits: [{ weight: 3000, arm: -4 }],
    };
    expect(cgEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });

  it.each([
    ['an empty category', { category: '' }],
    ['no forward points', { forwardLimits: [] }],
    ['no aft points', { aftLimits: [] }],
    [
      'a weight listed twice on a line',
      {
        aftLimits: [
          { weight: 3000, arm: 148.0 },
          { weight: 3000, arm: 148.1 },
        ],
      },
    ],
    ['a zero weight', { forwardLimits: [{ weight: 0, arm: 138.7 }] }],
    ['an arm of NaN', { aftLimits: [{ weight: 3000, arm: Number.NaN }] }],
    [
      'a misspelled point key',
      { forwardLimits: [{ weight: 3000, amr: 144.1 }] },
    ],
    ['a misspelled key', { aftLimit: sr20.aftLimits }],
    ['an unknown interpolation', { interpolation: 'index' }],
  ])('rejects %s', (_, change) => {
    const envelope = { ...sr20, ...change };
    expect(cgEnvelopeSchema.safeParse(envelope).success).toBe(false);
  });

  it.each(['arm', 'moment'])(
    'accepts lines straight in %s',
    (interpolation) => {
      const envelope = { ...sr20, interpolation };
      expect(cgEnvelopeSchema.parse(envelope)).toEqual(envelope);
    },
  );
});

// FF §2.5.3.4 (p. 32): 88.2 (moment/1,000) at 2,300 lb. The aft point is ours.
const ffMoments: CgMomentLimits = {
  category: 'normal',
  reductionFactor: 1000,
  forwardLimits: [{ weight: 2300, moment: 88.2 }],
  aftLimits: [{ weight: 2300, moment: 108.1 }],
};

describe('cgMomentLimitsSchema', () => {
  it('accepts moment limits', () => {
    expect(cgMomentLimitsSchema.parse(ffMoments)).toEqual(ffMoments);
  });

  it('accepts full moments with no reduction factor, and a negative moment', () => {
    const { reductionFactor: _factor, ...full } = ffMoments;
    const limits = {
      ...full,
      forwardLimits: [{ weight: 2300, moment: -4600 }],
    };
    expect(cgMomentLimitsSchema.parse(limits)).toEqual(limits);
  });

  it.each([
    ['no forward points', { forwardLimits: [] }],
    [
      'a weight listed twice on a line',
      {
        aftLimits: [
          { weight: 2300, moment: 108.1 },
          { weight: 2300, moment: 108.2 },
        ],
      },
    ],
    ['a zero weight', { forwardLimits: [{ weight: 0, moment: 88.2 }] }],
    ['an arm for a moment', { forwardLimits: [{ weight: 2300, arm: 38.35 }] }],
    ['a reduction factor of 10', { reductionFactor: 10 }],
    ['an interpolation', { interpolation: 'moment' }],
  ])('rejects %s', (_, change) => {
    const limits = { ...ffMoments, ...change };
    expect(cgMomentLimitsSchema.safeParse(limits).success).toBe(false);
  });
});

describe('standardEnvelopeCategorySchema', () => {
  it('lists the three categories 14 CFR names', () => {
    expect(standardEnvelopeCategorySchema.options).toEqual([
      'normal',
      'utility',
      'acrobatic',
    ]);
  });
});
