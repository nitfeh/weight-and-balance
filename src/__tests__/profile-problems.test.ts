import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  checkCgEnvelopes,
  findProfileProblems,
} from '../weight-and-balance.js';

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
      problems.map(({ code, envelopeIndex, line }) => [
        code,
        envelopeIndex,
        line,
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
      findProfileProblems(profile).map(({ envelopeIndex, line }) => [
        envelopeIndex,
        line,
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
      findProfileProblems(profile).map(({ envelopeIndex, line }) => [
        envelopeIndex,
        line,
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
      findProfileProblems(withEnvelopes([singlePoint])).map(
        ({ code, line }) => [code, line],
      ),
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
      findProfileProblems(profile).map(({ code, line }) => [code, line]),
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
      findProfileProblems(profile).map(({ code, line }) => [code, line]),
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
