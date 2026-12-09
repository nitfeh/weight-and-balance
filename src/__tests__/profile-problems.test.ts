import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  checkCgEnvelopes,
  findProfileProblems,
} from '../weight-and-balance.js';

// FAA-H-8083-1B, Fig. 5-1 (p. 5-2): CG range (+40.9) to (+46.0) at 3,100 lb,
// (+33.0) to (+46.0) at 2,250 lb or less, straight line variation between.
const fig51Normal: CgEnvelope = {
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

// FAA-H-8083-1B, Fig. 5-1 (p. 5-2): empty weight, arm and maximum weights;
// the ramp limit is ours.
const withEnvelopes = (cgEnvelopes: CgEnvelope[]): AircraftProfile => ({
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1874,
  basicEmptyArm: 36.1,
  maxRampWeight: 3100,
  maxTakeoffWeight: 3100,
  maxLandingWeight: 2950,
  stations: [],
  fuelTanks: [],
  cgEnvelopes,
});

// Ours: a single forward and aft limit, as a manual might give one range.
const singlePoint: CgEnvelope = {
  category: 'normal',
  forwardLimits: [{ weight: 2550, arm: 35 }],
  aftLimits: [{ weight: 2550, arm: 47.3 }],
};

describe('findProfileProblems', () => {
  it('finds no problems with the Fig. 5-1 envelope', () => {
    expect(findProfileProblems(withEnvelopes([fig51Normal]))).toEqual([]);
  });

  it('finds no problems with lines of three and four points', () => {
    expect(findProfileProblems(withEnvelopes([sr20]))).toEqual([]);
  });

  it('finds a forward and an aft line with one point each', () => {
    expect(findProfileProblems(withEnvelopes([singlePoint]))).toEqual([
      {
        code: 'tooFewLimitPoints',
        severity: 'error',
        envelopeIndex: 0,
        category: 'normal',
        line: 'forward',
        pointCount: 1,
      },
      {
        code: 'tooFewLimitPoints',
        severity: 'error',
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        pointCount: 1,
      },
    ]);
  });

  it('names the envelope with the short line', () => {
    // Ours: a utility envelope whose aft line has one point.
    const utility: CgEnvelope = {
      category: 'utility',
      forwardLimits: [
        { weight: 2250, arm: 33.0 },
        { weight: 2700, arm: 37.2 },
      ],
      aftLimits: [{ weight: 2700, arm: 42.0 }],
    };
    expect(findProfileProblems(withEnvelopes([fig51Normal, utility]))).toEqual([
      {
        code: 'tooFewLimitPoints',
        severity: 'error',
        envelopeIndex: 1,
        category: 'utility',
        line: 'aft',
        pointCount: 1,
      },
    ]);
  });

  it('tells envelopes of the same category apart by index', () => {
    const short: CgEnvelope = {
      ...fig51Normal,
      forwardLimits: [{ weight: 3100, arm: 40.9 }],
    };
    expect(
      findProfileProblems(withEnvelopes([fig51Normal, short])),
    ).toMatchObject([
      { envelopeIndex: 1, category: 'normal', line: 'forward' },
    ]);
  });

  it('lists envelopes in profile order, forward before aft', () => {
    const problems = findProfileProblems(
      withEnvelopes([
        singlePoint,
        fig51Normal,
        { ...singlePoint, category: 'utility' },
      ]),
    );
    expect(
      problems.map(({ envelopeIndex, line }) => [envelopeIndex, line]),
    ).toEqual([
      [0, 'forward'],
      [0, 'aft'],
      [2, 'forward'],
      [2, 'aft'],
    ]);
  });

  it('leaves a one-point envelope computing', () => {
    const profile = withEnvelopes([singlePoint]);
    expect(findProfileProblems(profile)).toHaveLength(2);
    expect(checkCgEnvelopes(profile, 2400, 40)).toMatchObject([
      { status: 'within' },
    ]);
  });
});
