import { describe, expect, it } from 'vitest';

import {
  type CgEnvelope,
  cgEnvelopeSchema,
  standardEnvelopeCategorySchema,
} from '../../weight-and-balance.js';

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
  ])('rejects %s', (_, change) => {
    const envelope = { ...sr20, ...change };
    expect(cgEnvelopeSchema.safeParse(envelope).success).toBe(false);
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
