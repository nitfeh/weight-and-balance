import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type ProfileProblem,
  type Station,
  checkCgEnvelopes,
  findProfileProblems,
} from '../weight-and-balance.js';

const lineOf = (problem: ProfileProblem) =>
  'line' in problem ? problem.line : undefined;
const envelopeOf = (problem: ProfileProblem) =>
  'envelopeIndex' in problem ? problem.envelopeIndex : undefined;

// FAA-H-8083-1B, Fig. 5-1 (p. 5-2): CG range (+40.9) to (+46.0) at 3,100 lb,
// (+33.0) to (+46.0) at 2,250 lb or less, straight line variation between.
const fig51AsPrinted: CgEnvelope = {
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

// Fig. 5-1 entered down to its 1,874 lb basic empty weight: "2,250 lb or
// less" gives no minimum weight, so the limits hold to basic empty weight.
const fig51Normal: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 1874, arm: 33.0 },
    { weight: 2250, arm: 33.0 },
    { weight: 3100, arm: 40.9 },
  ],
  aftLimits: [
    { weight: 1874, arm: 46.0 },
    { weight: 3100, arm: 46.0 },
  ],
};

// FAA-H-8083-1B, p. 2-6: Cirrus SR20 CG range, S/N 1148 and on. Profiles with
// SR20 limits use a 2,110 lb basic empty weight, which is ours: the handbook
// prints none.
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
    // Ours: maximum weights at the envelope's 3,000 lb top.
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20]),
      basicEmptyWeight: 2110,
      maxRampWeight: 3000,
      maxTakeoffWeight: 3000,
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('finds a forward and an aft line with one point each', () => {
    expect(
      findProfileProblems(withEnvelopes([singlePoint])).filter(
        ({ code }) => code === 'tooFewLimitPoints',
      ),
    ).toEqual([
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
        { weight: 1874, arm: 33.0 },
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
      {
        code: 'noLimitPointAtEmptyWeight',
        severity: 'warning',
        envelopeIndex: 1,
        category: 'utility',
        line: 'aft',
        basicEmptyWeight: 1874,
        lowestWeight: 2700,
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
      {
        code: 'tooFewLimitPoints',
        envelopeIndex: 1,
        category: 'normal',
        line: 'forward',
      },
      {
        code: 'noLimitPointAtEmptyWeight',
        envelopeIndex: 1,
        category: 'normal',
        line: 'forward',
      },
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
      problems.map((problem) => [
        problem.code,
        envelopeOf(problem),
        lineOf(problem),
      ]),
    ).toEqual([
      ['tooFewLimitPoints', 0, 'forward'],
      ['tooFewLimitPoints', 0, 'aft'],
      ['tooFewLimitPoints', 2, 'forward'],
      ['tooFewLimitPoints', 2, 'aft'],
      ['noLimitPointAtEmptyWeight', 0, 'forward'],
      ['noLimitPointAtEmptyWeight', 0, 'aft'],
      ['noLimitPointAtEmptyWeight', 2, 'forward'],
      ['noLimitPointAtEmptyWeight', 2, 'aft'],
    ]);
  });

  it('leaves a one-point envelope computing', () => {
    const profile = withEnvelopes([singlePoint]);
    expect(findProfileProblems(profile)).toHaveLength(6);
    expect(checkCgEnvelopes(profile, 2400, 40)).toMatchObject([
      { status: 'within' },
    ]);
  });
});

describe('findProfileProblems: no limit point at maximum weight', () => {
  // FAA-H-8083-1B, p. 2-6: SR20 S/N 1005 through 1147, before SB 20-01-00.
  const sr20BeforeBulletin: CgEnvelope = {
    category: 'normal',
    forwardLimits: [
      { weight: 2110, arm: 138.7 },
      { weight: 2694, arm: 141.0 },
      { weight: 2900, arm: 143.0 },
    ],
    aftLimits: [
      { weight: 2110, arm: 144.6 },
      { weight: 2570, arm: 147.4 },
      { weight: 2745, arm: 147.9 },
      { weight: 2900, arm: 148.2 },
    ],
  };

  it('finds both lines of the SR20 envelope from before the bulletin short of 3,000 lb', () => {
    // Ours: 3,000 lb is the top of the envelope after the bulletin; the
    // handbook text prints no maximum weight.
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20BeforeBulletin]),
      basicEmptyWeight: 2110,
      maxRampWeight: 3000,
      maxTakeoffWeight: 3000,
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'noLimitPointAtMaxWeight',
        severity: 'error',
        envelopeIndex: 0,
        category: 'normal',
        line: 'forward',
        phase: 'takeoff',
        maxWeight: 3000,
        highestWeight: 2900,
      },
      {
        code: 'noLimitPointAtMaxWeight',
        severity: 'error',
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        phase: 'takeoff',
        maxWeight: 3000,
        highestWeight: 2900,
      },
    ]);
  });

  it('passes lines that end exactly at maximum takeoff and ramp weight', () => {
    expect(findProfileProblems(withEnvelopes([fig51Normal]))).toEqual([]);
  });

  it('warns when the lines end at maximum takeoff weight but below maximum ramp weight', () => {
    // Ours: a 3,110 lb ramp limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxRampWeight: 3110,
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'noLimitPointAtMaxWeight',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        line: 'forward',
        phase: 'ramp',
        maxWeight: 3110,
        highestWeight: 3100,
      },
      {
        code: 'noLimitPointAtMaxWeight',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        phase: 'ramp',
        maxWeight: 3110,
        highestWeight: 3100,
      },
    ]);
  });

  it('finds only the line that stops short', () => {
    // Ours: the Fig. 5-1 aft line ending at 3,000 lb.
    const shortAft: CgEnvelope = {
      ...fig51Normal,
      aftLimits: [
        { weight: 1874, arm: 46.0 },
        { weight: 3000, arm: 46.0 },
      ],
    };
    expect(findProfileProblems(withEnvelopes([shortAft]))).toEqual([
      {
        code: 'noLimitPointAtMaxWeight',
        severity: 'error',
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        phase: 'takeoff',
        maxWeight: 3100,
        highestWeight: 3000,
      },
    ]);
  });

  it('gives each line one problem, the takeoff error before the ramp warning', () => {
    // Ours: the aft line ends at 3,000 lb and the ramp limit is 3,110 lb.
    const profile: AircraftProfile = {
      ...withEnvelopes([
        {
          ...fig51Normal,
          aftLimits: [
            { weight: 1874, arm: 46.0 },
            { weight: 3000, arm: 46.0 },
          ],
        },
      ]),
      maxRampWeight: 3110,
    };
    expect(findProfileProblems(profile)).toMatchObject([
      { line: 'forward', severity: 'warning', phase: 'ramp' },
      { line: 'aft', severity: 'error', phase: 'takeoff' },
    ]);
  });

  it('leaves a lower utility envelope alone', () => {
    // Ours: a utility envelope that ends at 2,700 lb.
    const utility: CgEnvelope = {
      category: 'utility',
      forwardLimits: [
        { weight: 1874, arm: 33.0 },
        { weight: 2700, arm: 37.2 },
      ],
      aftLimits: [
        { weight: 1874, arm: 42.0 },
        { weight: 2700, arm: 42.0 },
      ],
    };
    expect(findProfileProblems(withEnvelopes([fig51Normal, utility]))).toEqual(
      [],
    );
  });

  it('checks only the highest envelope when none reaches maximum weight', () => {
    // Ours: a utility envelope that ends at 2,700 lb, below the SR20's 2,900.
    const utility: CgEnvelope = {
      category: 'utility',
      forwardLimits: [
        { weight: 2110, arm: 138.7 },
        { weight: 2700, arm: 141.0 },
      ],
      aftLimits: [
        { weight: 2110, arm: 144.6 },
        { weight: 2700, arm: 147.0 },
      ],
    };
    const profile: AircraftProfile = {
      ...withEnvelopes([utility, sr20BeforeBulletin]),
      basicEmptyWeight: 2110,
      maxRampWeight: 3000,
      maxTakeoffWeight: 3000,
    };
    expect(
      findProfileProblems(profile).map((problem) => [
        envelopeOf(problem),
        lineOf(problem),
      ]),
    ).toEqual([
      [1, 'forward'],
      [1, 'aft'],
    ]);
  });

  it('names every envelope tied for highest', () => {
    const profile: AircraftProfile = {
      ...withEnvelopes([
        sr20BeforeBulletin,
        { ...sr20BeforeBulletin, category: 'acrobatic' },
      ]),
      basicEmptyWeight: 2110,
      maxRampWeight: 3000,
      maxTakeoffWeight: 3000,
    };
    expect(
      findProfileProblems(profile).map((problem) => [
        envelopeOf(problem),
        lineOf(problem),
      ]),
    ).toEqual([
      [0, 'forward'],
      [0, 'aft'],
      [1, 'forward'],
      [1, 'aft'],
    ]);
  });

  it('lists lines with too few points before lines short of maximum weight', () => {
    expect(
      findProfileProblems(withEnvelopes([singlePoint])).map((problem) => [
        problem.code,
        lineOf(problem),
      ]),
    ).toEqual([
      ['tooFewLimitPoints', 'forward'],
      ['tooFewLimitPoints', 'aft'],
      ['noLimitPointAtMaxWeight', 'forward'],
      ['noLimitPointAtMaxWeight', 'aft'],
      ['noLimitPointAtEmptyWeight', 'forward'],
      ['noLimitPointAtEmptyWeight', 'aft'],
    ]);
  });

  it('finds no short line when a one-point line sits at maximum weight', () => {
    const short: CgEnvelope = {
      ...fig51Normal,
      forwardLimits: [{ weight: 3100, arm: 40.9 }],
    };
    expect(
      findProfileProblems(withEnvelopes([short])).map(({ code }) => code),
    ).toEqual(['tooFewLimitPoints', 'noLimitPointAtEmptyWeight']);
  });
});

describe('findProfileProblems: limit point above maximum weight', () => {
  const aboveMaxWeight = {
    code: 'limitPointAboveMaxWeight',
    severity: 'warning',
    envelopeIndex: 0,
    category: 'normal',
  } as const;

  it('warns when the SR20 envelope goes above maximum ramp weight', () => {
    // Ours: 2,900 lb is the top of the envelope from before the bulletin; the
    // handbook text prints no maximum weight.
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20]),
      basicEmptyWeight: 2110,
      maxRampWeight: 2900,
      maxTakeoffWeight: 2900,
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        ...aboveMaxWeight,
        line: 'forward',
        phase: 'ramp',
        maxWeight: 2900,
        highestWeight: 3000,
      },
      {
        ...aboveMaxWeight,
        line: 'aft',
        phase: 'ramp',
        maxWeight: 2900,
        highestWeight: 3000,
      },
    ]);
  });

  it('warns when the lines end at maximum ramp weight but above maximum takeoff weight', () => {
    // Ours: a 3,050 lb takeoff limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxTakeoffWeight: 3050,
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        ...aboveMaxWeight,
        line: 'forward',
        phase: 'takeoff',
        maxWeight: 3050,
        highestWeight: 3100,
      },
      {
        ...aboveMaxWeight,
        line: 'aft',
        phase: 'takeoff',
        maxWeight: 3050,
        highestWeight: 3100,
      },
    ]);
  });

  it('gives each line one problem, ramp before takeoff', () => {
    // Ours: a 3,050 lb takeoff limit and a 3,080 lb ramp limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxRampWeight: 3080,
      maxTakeoffWeight: 3050,
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        ...aboveMaxWeight,
        line: 'forward',
        phase: 'ramp',
        maxWeight: 3080,
        highestWeight: 3100,
      },
      {
        ...aboveMaxWeight,
        line: 'aft',
        phase: 'ramp',
        maxWeight: 3080,
        highestWeight: 3100,
      },
    ]);
  });

  it('finds only the line that goes above', () => {
    // Ours: the Fig. 5-1 forward line extended to 3,200 lb.
    const tallForward: CgEnvelope = {
      ...fig51Normal,
      forwardLimits: [
        ...fig51Normal.forwardLimits,
        { weight: 3200, arm: 41.8 },
      ],
    };
    expect(findProfileProblems(withEnvelopes([tallForward]))).toEqual([
      {
        ...aboveMaxWeight,
        line: 'forward',
        phase: 'ramp',
        maxWeight: 3100,
        highestWeight: 3200,
      },
    ]);
  });

  it('lists lines short of ramp weight before lines above takeoff weight', () => {
    // Ours: a 3,050 lb takeoff limit and a 3,110 lb ramp limit, with the
    // Fig. 5-1 lines ending between them.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxRampWeight: 3110,
      maxTakeoffWeight: 3050,
    };
    expect(
      findProfileProblems(profile).map((problem) => [
        problem.code,
        lineOf(problem),
      ]),
    ).toEqual([
      ['noLimitPointAtMaxWeight', 'forward'],
      ['noLimitPointAtMaxWeight', 'aft'],
      ['limitPointAboveMaxWeight', 'forward'],
      ['limitPointAboveMaxWeight', 'aft'],
    ]);
    expect(findProfileProblems(profile)).toMatchObject([
      { severity: 'warning', phase: 'ramp', maxWeight: 3110 },
      { severity: 'warning', phase: 'ramp', maxWeight: 3110 },
      { severity: 'warning', phase: 'takeoff', maxWeight: 3050 },
      { severity: 'warning', phase: 'takeoff', maxWeight: 3050 },
    ]);
  });
});

describe('findProfileProblems: no limit point at basic empty weight', () => {
  const atEmptyWeight = {
    code: 'noLimitPointAtEmptyWeight',
    severity: 'warning',
    basicEmptyWeight: 1874,
  } as const;

  it('warns when the Fig. 5-1 lines as printed start at 2,250 lb', () => {
    expect(findProfileProblems(withEnvelopes([fig51AsPrinted]))).toEqual([
      {
        ...atEmptyWeight,
        envelopeIndex: 0,
        category: 'normal',
        line: 'forward',
        lowestWeight: 2250,
      },
      {
        ...atEmptyWeight,
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        lowestWeight: 2250,
      },
    ]);
  });

  it('passes lines that start exactly at basic empty weight', () => {
    expect(findProfileProblems(withEnvelopes([fig51Normal]))).toEqual([]);
  });

  it('passes a line that starts below basic empty weight', () => {
    // Ours: the aft line extended to 1,800 lb.
    const lowAft: CgEnvelope = {
      ...fig51Normal,
      aftLimits: [
        { weight: 1800, arm: 46.0 },
        { weight: 3100, arm: 46.0 },
      ],
    };
    expect(findProfileProblems(withEnvelopes([lowAft]))).toEqual([]);
  });

  it('finds only the line that starts above', () => {
    // Ours: the forward line entered to basic empty weight, the aft line as
    // printed.
    const printedAft: CgEnvelope = {
      ...fig51Normal,
      aftLimits: fig51AsPrinted.aftLimits,
    };
    expect(findProfileProblems(withEnvelopes([printedAft]))).toEqual([
      {
        ...atEmptyWeight,
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        lowestWeight: 2250,
      },
    ]);
  });

  it('checks every envelope, not only the highest', () => {
    // Ours: a utility envelope from 2,250 to 2,700 lb.
    const utility: CgEnvelope = {
      category: 'utility',
      forwardLimits: [
        { weight: 2250, arm: 33.0 },
        { weight: 2700, arm: 37.2 },
      ],
      aftLimits: [
        { weight: 2250, arm: 42.0 },
        { weight: 2700, arm: 42.0 },
      ],
    };
    expect(findProfileProblems(withEnvelopes([fig51Normal, utility]))).toEqual([
      {
        ...atEmptyWeight,
        envelopeIndex: 1,
        category: 'utility',
        line: 'forward',
        lowestWeight: 2250,
      },
      {
        ...atEmptyWeight,
        envelopeIndex: 1,
        category: 'utility',
        line: 'aft',
        lowestWeight: 2250,
      },
    ]);
  });

  it('lists lines above maximum weight before lines above basic empty weight', () => {
    // Ours: a 3,050 lb takeoff limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51AsPrinted]),
      maxTakeoffWeight: 3050,
    };
    expect(
      findProfileProblems(profile).map((problem) => [
        problem.code,
        lineOf(problem),
      ]),
    ).toEqual([
      ['limitPointAboveMaxWeight', 'forward'],
      ['limitPointAboveMaxWeight', 'aft'],
      ['noLimitPointAtEmptyWeight', 'forward'],
      ['noLimitPointAtEmptyWeight', 'aft'],
    ]);
  });

  it('still checks a loading below the lowest point against its arms', () => {
    // FAA-H-8083-1B, p. 7-8: 1,876 lb at +32.2, 0.8 in forward of +33.
    const profile = withEnvelopes([fig51AsPrinted]);
    expect(findProfileProblems(profile)).toHaveLength(2);
    expect(checkCgEnvelopes(profile, 1876, 32.2)).toMatchObject([
      { status: 'forwardOfLimit' },
    ]);
  });
});

describe('findProfileProblems: envelope out of reach', () => {
  // FAA-H-8083-1B, Fig. 5-1 (p. 5-2) with its stations and tanks, as in the
  // violations tests; the ramp limit is ours.
  const withStations = (cgEnvelopes: CgEnvelope[]): AircraftProfile => ({
    ...withEnvelopes(cgEnvelopes),
    stations: [
      { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
      { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
      { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
      { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
    ],
    fuelTanks: [
      { id: 'left', arm: 46.6, capacity: 276, unusableFuel: 12 },
      { id: 'right', arm: 46.6, capacity: 276, unusableFuel: 12 },
    ],
  });

  // Ours: Fig. 5-1's limits entered down to basic empty weight, typed as
  // moments (arm × weight) divided by a reduction factor.
  const fig51TypedAsMoments = (reductionFactor: number): CgEnvelope => ({
    category: 'normal',
    forwardLimits: [
      { weight: 1874, arm: 61842 / reductionFactor },
      { weight: 2250, arm: 74250 / reductionFactor },
      { weight: 3100, arm: 126790 / reductionFactor },
    ],
    aftLimits: [
      { weight: 1874, arm: 86204 / reductionFactor },
      { weight: 3100, arm: 142600 / reductionFactor },
    ],
  });

  // At 2,250 lb, any loading of Fig. 5-1 lies between
  // (1,874 × 36.1 + 376 × 37) ÷ 2,250 and (1,874 × 36.1 + 376 × 116) ÷ 2,250.
  const outOfReachAt2250 = (forwardArm: number, aftArm: number) => ({
    code: 'envelopeOutOfReach',
    severity: 'warning',
    envelopeIndex: 0,
    category: 'normal',
    weight: 2250,
    forwardArm: expect.closeTo(forwardArm, 9) as number,
    aftArm: expect.closeTo(aftArm, 9) as number,
    foremostArm: expect.closeTo(81563.4 / 2250, 9) as number,
    aftmostArm: expect.closeTo(111267.4 / 2250, 9) as number,
  });

  it('passes the Fig. 5-1 envelope with its stations', () => {
    expect(findProfileProblems(withStations([fig51Normal]))).toEqual([]);
  });

  it('finds Fig. 5-1 typed as moments divided by 1,000', () => {
    expect(
      findProfileProblems(withStations([fig51TypedAsMoments(1000)])),
    ).toEqual([{ ...outOfReachAt2250(74.25, 103.5), reductionFactor: 1000 }]);
  });

  it('finds Fig. 5-1 typed as moments divided by 100', () => {
    expect(
      findProfileProblems(withStations([fig51TypedAsMoments(100)])),
    ).toEqual([{ ...outOfReachAt2250(742.5, 1035), reductionFactor: 100 }]);
  });

  it('finds Fig. 5-1 typed as full moments', () => {
    expect(findProfileProblems(withStations([fig51TypedAsMoments(1)]))).toEqual(
      [{ ...outOfReachAt2250(74250, 103500), reductionFactor: 1 }],
    );
  });

  it('finds a forward line typed as moments, with no reduction factor', () => {
    const envelope: CgEnvelope = {
      ...fig51Normal,
      forwardLimits: fig51TypedAsMoments(1000).forwardLimits,
    };
    expect(findProfileProblems(withStations([envelope]))).toEqual([
      outOfReachAt2250(74.25, 46),
    ]);
  });

  it('misses an aft line typed as moments, which only widens the envelope', () => {
    const envelope: CgEnvelope = {
      ...fig51Normal,
      aftLimits: fig51TypedAsMoments(1000).aftLimits,
    };
    expect(findProfileProblems(withStations([envelope]))).toEqual([]);
  });

  it('checks nothing when the profile takes no loads', () => {
    expect(
      findProfileProblems(withEnvelopes([fig51TypedAsMoments(1000)])),
    ).toEqual([]);
  });

  it('lists lines above basic empty weight before envelopes out of reach', () => {
    const printedTypedAsMoments: CgEnvelope = {
      category: 'normal',
      forwardLimits: [
        { weight: 2250, arm: 74.25 },
        { weight: 3100, arm: 126.79 },
      ],
      aftLimits: [
        { weight: 2250, arm: 103.5 },
        { weight: 3100, arm: 142.6 },
      ],
    };
    expect(
      findProfileProblems(
        withStations([fig51Normal, printedTypedAsMoments]),
      ).map((problem) => [problem.code, envelopeOf(problem), lineOf(problem)]),
    ).toEqual([
      ['noLimitPointAtEmptyWeight', 1, 'forward'],
      ['noLimitPointAtEmptyWeight', 1, 'aft'],
      ['envelopeOutOfReach', 1, undefined],
    ]);
  });

  // Hand-worked: 2,000 lb at +40 with one seat at +60. At 2,500 lb every
  // loading's CG is (80,000 + 500 × 60) ÷ 2,500 = 44.
  const handWorked = (forwardArm: number, aftArm: number): AircraftProfile => ({
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2000,
    basicEmptyArm: 40,
    maxRampWeight: 2500,
    maxTakeoffWeight: 2500,
    maxLandingWeight: 2500,
    stations: [{ type: 'seat', id: 'seat', arm: 60 }],
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 2000, arm: forwardArm },
          { weight: 2500, arm: forwardArm },
        ],
        aftLimits: [
          { weight: 2000, arm: aftArm },
          { weight: 2500, arm: aftArm },
        ],
      },
    ],
  });

  it('passes a limit that touches the reach, skipping basic operating weight', () => {
    expect(findProfileProblems(handWorked(44, 50))).toEqual([]);
  });

  it('finds a forward limit just past the reach', () => {
    expect(findProfileProblems(handWorked(44.5, 50))).toEqual([
      {
        code: 'envelopeOutOfReach',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        weight: 2500,
        forwardArm: 44.5,
        aftArm: 50,
        foremostArm: 44,
        aftmostArm: 44,
      },
    ]);
  });

  it('counts a tank as a place a load goes', () => {
    const profile: AircraftProfile = {
      ...handWorked(44, 50),
      stations: [],
      fuelTanks: [{ id: 'main', arm: 60, capacity: 600, unusableFuel: 0 }],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('measures from basic operating weight', () => {
    // A 100 lb fixed item at +20: (82,000 + 400 × 60) ÷ 2,500 = 42.4.
    const base = handWorked(42.4, 43);
    const profile: AircraftProfile = {
      ...base,
      stations: [
        ...base.stations,
        { type: 'aircraftItem', id: 'kit', arm: 20, fixedWeight: 100 },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
    expect(findProfileProblems(base)).toMatchObject([
      { code: 'envelopeOutOfReach', foremostArm: 44 },
    ]);
  });

  it('keeps optional equipment as weighed', () => {
    // Removing the 100 lb item at +20 would give (78,000 + 600 × 60) ÷ 2,500
    // = 45.6.
    const profile: AircraftProfile = {
      ...handWorked(44, 45),
      optionalEquipment: [
        { id: 'radio', weight: 100, arm: 20, inBasicEmptyWeight: true },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });
});

describe('findProfileProblems: oil or unusable fuel counted twice', () => {
  // FAA-H-8083-1B, Fig. 7-6 (p. 7-6): empty weight 1,876.0 lb at +36.14,
  // Fig. 5-1's CG range, seats at +34 and +74, baggage at +97 and +116, two
  // 46 gal tanks at +48.2 and oil 12 qt at (-15). Note 1: empty weight
  // includes unusable fuel of 30 lb (+46) and undrainable oil of 0 lb. The
  // 276 lb tanks at 6 lb/gal, with the 30 lb split 15 and 15, and the ramp
  // limit are ours.
  const fig76: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1876,
    basicEmptyArm: 36.14,
    oilInEmptyWeight: 'undrainable',
    maxRampWeight: 3100,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 2950,
    stations: [
      { type: 'seatRow', id: 'front', arm: 34, seats: 2 },
      { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
      { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
      { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
      { type: 'aircraftItem', id: 'oil', arm: -15, contents: 'oil' },
    ],
    fuelTanks: [
      { id: 'left', arm: 48.2, capacity: 276, unusableFuel: 15 },
      { id: 'right', arm: 48.2, capacity: 276, unusableFuel: 15 },
    ],
    cgEnvelopes: [fig51Normal],
  };

  // Note 1's unusable fuel, added again as a station.
  const unusableFuel: Station = {
    type: 'aircraftItem',
    id: 'unusable-fuel',
    arm: 46,
    fixedWeight: 30,
    contents: 'unusableFuel',
  };

  // FAA-H-8083-1B, Fig. 6-1 (p. 6-2): weighed "with fuel drained and oil
  // full", empty weight 3,404 lb at +35.28 (Fig. 6-3), seats at +37 and +75,
  // baggage at -15 and +113, two tanks of 105.0 gal (103.0 usable) at +61.0,
  // oil 24 quarts at -3.3. CG range (+38) to (+43.1) at 5,200 lb, (+43.6) at
  // 4,800 lb, (+32) to (+43.6) at 4,300 lb or less. The 5,200 lb maximum is
  // Fig. 6-3's; using it for ramp and landing is ours.
  const fig61: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 3404,
    basicEmptyArm: 35.28,
    oilInEmptyWeight: 'full',
    maxRampWeight: 5200,
    maxTakeoffWeight: 5200,
    maxLandingWeight: 5200,
    stations: [
      { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
      { type: 'seatRow', id: 'row-2', arm: 75, seats: 2 },
      { type: 'cargo', id: 'forward-baggage', arm: -15, maxWeight: 100 },
      { type: 'cargo', id: 'aft-baggage', arm: 113, maxWeight: 200 },
    ],
    fuelTanks: [
      { id: 'left', arm: 61, capacity: 630, unusableFuel: 12 },
      { id: 'right', arm: 61, capacity: 630, unusableFuel: 12 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 3404, arm: 32 },
          { weight: 4300, arm: 32 },
          { weight: 5200, arm: 38 },
        ],
        aftLimits: [
          { weight: 3404, arm: 43.6 },
          { weight: 4800, arm: 43.6 },
          { weight: 5200, arm: 43.1 },
        ],
      },
    ],
  };

  // Fig. 6-1's 24 quarts at 7.5 lb/gal (FAA p. 3-4): 45 lb.
  const oil: Station = {
    type: 'aircraftItem',
    id: 'oil',
    arm: -3.3,
    fixedWeight: 45,
    contents: 'oil',
  };

  const withStations = (
    profile: AircraftProfile,
    ...stations: Station[]
  ): AircraftProfile => ({
    ...profile,
    stations: [...profile.stations, ...stations],
  });

  it('passes an oil station when empty weight has only undrainable oil', () => {
    expect(findProfileProblems(fig76)).toEqual([]);
  });

  it('finds unusable fuel that empty weight already includes', () => {
    expect(findProfileProblems(withStations(fig76, unusableFuel))).toEqual([
      {
        code: 'countedTwice',
        severity: 'error',
        stationId: 'unusable-fuel',
        contents: 'unusableFuel',
      },
    ]);
  });

  it('passes Fig. 6-1 with no oil station', () => {
    expect(findProfileProblems(fig61)).toEqual([]);
  });

  it('finds oil when empty weight has full oil', () => {
    expect(findProfileProblems(withStations(fig61, oil))).toEqual([
      {
        code: 'countedTwice',
        severity: 'error',
        stationId: 'oil',
        contents: 'oil',
      },
    ]);
  });

  it('finds an oil station that takes a load', () => {
    const loadable: Station = {
      type: 'aircraftItem',
      id: 'oil',
      arm: -3.3,
      contents: 'oil',
    };
    expect(findProfileProblems(withStations(fig61, loadable))).toMatchObject([
      { code: 'countedTwice', stationId: 'oil' },
    ]);
  });

  it('passes oil when the profile does not say what empty weight holds', () => {
    const { oilInEmptyWeight: _, ...profile } = fig61;
    expect(findProfileProblems(withStations(profile, oil))).toEqual([]);
  });

  it('passes unusable fuel when no tank has any in empty weight', () => {
    // A licensed empty weight that leaves unusable fuel out.
    const profile: AircraftProfile = {
      ...withStations(fig76, unusableFuel),
      fuelTanks: fig76.fuelTanks.map((tank) => ({ ...tank, unusableFuel: 0 })),
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('passes unusable fuel on a profile with no tanks', () => {
    const profile: AircraftProfile = {
      ...withStations(fig76, unusableFuel),
      fuelTanks: [],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('passes an aircraft item that says nothing of its contents', () => {
    const item: Station = {
      type: 'aircraftItem',
      id: 'oil',
      arm: -3.3,
      fixedWeight: 45,
    };
    expect(findProfileProblems(withStations(fig61, item))).toEqual([]);
  });

  it('lists envelopes out of reach before stations counted twice', () => {
    const profile: AircraftProfile = {
      ...withStations(fig61, unusableFuel, oil),
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 3404, arm: 70 },
            { weight: 5200, arm: 70 },
          ],
          aftLimits: [
            { weight: 3404, arm: 80 },
            { weight: 5200, arm: 80 },
          ],
        },
      ],
    };
    expect(
      findProfileProblems(profile).map((problem) => [
        problem.code,
        'stationId' in problem ? problem.stationId : undefined,
      ]),
    ).toEqual([
      ['envelopeOutOfReach', undefined],
      ['countedTwice', 'unusable-fuel'],
      ['countedTwice', 'oil'],
    ]);
  });
});

describe('findProfileProblems with an empty-weight CG range', () => {
  // TCDS A-675, Rev. 7 (Aeronca), p. 1: Model 50-C, C.G. range (+13.4) to
  // (+20.7), empty weight C.G. range (+14.3) to (+20.5) with standard fuel
  // tank only, maximum weight 1,150 lb, 2 seats at +21, 40 lb of baggage at
  // +45, 12 gal of fuel at -10. The 640 lb empty weight, the empty CGs, the
  // envelope's lowest weight and the tank's 72 lb with none unusable are ours.
  const a675: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 640,
    basicEmptyArm: 17,
    emptyWeightCgRange: { forwardArm: 14.3, aftArm: 20.5 },
    maxRampWeight: 1150,
    maxTakeoffWeight: 1150,
    maxLandingWeight: 1150,
    stations: [
      { type: 'seatRow', id: 'seats', arm: 21, seats: 2 },
      { type: 'cargo', id: 'baggage', arm: 45, maxWeight: 40 },
    ],
    fuelTanks: [{ id: 'main', arm: -10, capacity: 72, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 640, arm: 13.4 },
          { weight: 1150, arm: 13.4 },
        ],
        aftLimits: [
          { weight: 640, arm: 20.7 },
          { weight: 1150, arm: 20.7 },
        ],
      },
    ],
  };

  // TCDS A-675, pp. 1 and 4: with Item 312(a), a 5 gal aux tank at +48, the
  // range is (+14.3) to (+17.6).
  const withAuxTank: AircraftProfile = {
    ...a675,
    emptyWeightCgRange: { forwardArm: 14.3, aftArm: 17.6 },
    fuelTanks: [
      ...a675.fuelTanks,
      { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 },
    ],
  };

  it('passes an empty CG within the range', () => {
    expect(findProfileProblems(a675)).toEqual([]);
  });

  it.each([14.3, 20.5])('passes an empty CG on a limit at +%s', (arm) => {
    expect(findProfileProblems({ ...a675, basicEmptyArm: arm })).toEqual([]);
  });

  it('finds an empty CG aft of the range with the aux tank installed', () => {
    expect(findProfileProblems({ ...a675, basicEmptyArm: 18 })).toEqual([]);
    expect(findProfileProblems({ ...withAuxTank, basicEmptyArm: 18 })).toEqual([
      {
        code: 'emptyWeightCgOutsideRange',
        severity: 'warning',
        line: 'aft',
        forwardArm: 14.3,
        aftArm: 17.6,
        arm: 18,
      },
    ]);
  });

  it('finds an empty CG forward of the range', () => {
    expect(findProfileProblems({ ...a675, basicEmptyArm: 14 })).toEqual([
      {
        code: 'emptyWeightCgOutsideRange',
        severity: 'warning',
        line: 'forward',
        forwardArm: 14.3,
        aftArm: 20.5,
        arm: 14,
      },
    ]);
  });

  it('checks the empty CG as weighed, not with equipment changes', () => {
    // Ours: 640 lb at +14.4 with an uninstalled 4 lb oil filter at -19
    // (Item 106(a), p. 4) passes, though installing it gives +14.19.
    const profile: AircraftProfile = {
      ...a675,
      basicEmptyArm: 14.4,
      optionalEquipment: [
        { id: 'oil-filter', weight: 4, arm: -19, inBasicEmptyWeight: false },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('passes a profile with no range', () => {
    const { emptyWeightCgRange: _, ...profile } = a675;
    expect(findProfileProblems({ ...profile, basicEmptyArm: 30 })).toEqual([]);
  });

  it('lists an empty CG outside the range after stations counted twice', () => {
    const profile: AircraftProfile = {
      ...a675,
      basicEmptyArm: 14,
      oilInEmptyWeight: 'full',
      stations: [
        ...a675.stations,
        {
          type: 'aircraftItem',
          id: 'oil',
          arm: -21,
          fixedWeight: 7.5,
          contents: 'oil',
        },
      ],
    };
    expect(findProfileProblems(profile).map(({ code }) => code)).toEqual([
      'countedTwice',
      'emptyWeightCgOutsideRange',
    ]);
  });
});
