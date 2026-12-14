import { describe, expect, it } from 'vitest';

import {
  type CgEnvelope,
  type CgMomentLimits,
  type CgPercentMacLimits,
  cgEnvelopeSchema,
  cgMomentLimitsSchema,
  cgPercentMacLimitsSchema,
  standardEnvelopeCategorySchema,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 2-15, p. 2-8: Cirrus SR20 CG range, S/N 1148 through
// 1877 and 1879 through 1885, and S/N 1005 through 1147 with SB 20-01-00.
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

// Ours: 88.2 (moment/1,000) and 108.1 at 2,300 lb.
const reducedMoments: CgMomentLimits = {
  category: 'normal',
  reductionFactor: 1000,
  forwardLimits: [{ weight: 2300, moment: 88.2 }],
  aftLimits: [{ weight: 2300, moment: 108.1 }],
};

describe('cgMomentLimitsSchema', () => {
  it('accepts moment limits', () => {
    expect(cgMomentLimitsSchema.parse(reducedMoments)).toEqual(reducedMoments);
  });

  it('accepts full moments with no reduction factor, and a negative moment', () => {
    const { reductionFactor: _factor, ...full } = reducedMoments;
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
    const limits = { ...reducedMoments, ...change };
    expect(cgMomentLimitsSchema.safeParse(limits).success).toBe(false);
  });
});

// Ours: FAA-H-8083-1B, Fig. 7-6's limits (p. 7-6) in percent MAC, with
// LEMAC 25.98 and MAC 58.00.
const fig76PercentMac: CgPercentMacLimits = {
  category: 'normal',
  forwardLimits: [
    { weight: 3100, percentMac: (14.92 * 100) / 58 },
    { weight: 2250, percentMac: (7.02 * 100) / 58 },
  ],
  aftLimits: [
    { weight: 3100, percentMac: (20.02 * 100) / 58 },
    { weight: 2250, percentMac: (20.02 * 100) / 58 },
  ],
};

describe('cgPercentMacLimitsSchema', () => {
  it('accepts percent MAC limits', () => {
    expect(cgPercentMacLimitsSchema.parse(fig76PercentMac)).toEqual(
      fig76PercentMac,
    );
  });

  it('accepts a negative percent MAC and one above 100', () => {
    const limits = {
      ...fig76PercentMac,
      forwardLimits: [{ weight: 3100, percentMac: -2 }],
      aftLimits: [{ weight: 3100, percentMac: 104 }],
    };
    expect(cgPercentMacLimitsSchema.parse(limits)).toEqual(limits);
  });

  it.each([
    ['no aft points', { aftLimits: [] }],
    [
      'a weight listed twice on a line',
      {
        forwardLimits: [
          { weight: 3100, percentMac: 25 },
          { weight: 3100, percentMac: 26 },
        ],
      },
    ],
    ['a zero weight', { forwardLimits: [{ weight: 0, percentMac: 25 }] }],
    [
      'an arm for a percentage',
      { forwardLimits: [{ weight: 3100, arm: 40.9 }] },
    ],
    ['an interpolation', { interpolation: 'arm' }],
  ])('rejects %s', (_, change) => {
    const limits = { ...fig76PercentMac, ...change };
    expect(cgPercentMacLimitsSchema.safeParse(limits).success).toBe(false);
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
