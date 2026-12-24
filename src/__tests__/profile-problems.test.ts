import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type CombinedLimit,
  type FuelTank,
  type ProfileProblem,
  type Station,
  checkCgEnvelopes,
  convertProfile,
  findLoadingPhases,
  findProfileProblems,
  findViolations,
  hasProfileErrors,
} from '@/weight-and-balance.js';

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

// FAA-H-8083-1B, Fig. 2-15, p. 2-8: Cirrus SR20 CG range, S/N 1148 through
// 1877 and 1879 through 1885, and S/N 1005 through 1147 with SB 20-01-00.
// Profiles with SR20 limits use a 2,110 lb basic empty weight, which is ours:
// the handbook prints none.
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

// Most fixtures below leave stations or tanks empty on purpose, so that the
// reach check has nothing to measure. Empty lists have their own tests.
const findProblemsBesideEmptyLists = (profile: AircraftProfile) =>
  findProfileProblems(profile).filter(({ code }) => code !== 'emptyList');

describe('findProfileProblems', () => {
  it('finds no problems with the Fig. 5-1 envelope', () => {
    expect(findProblemsBesideEmptyLists(withEnvelopes([fig51Normal]))).toEqual(
      [],
    );
  });

  it('finds no problems with lines of three and four points', () => {
    // Ours: maximum weights at the envelope's 3,000 lb top.
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20]),
      basicEmptyWeight: 2110,
      maxRampWeight: 3000,
      maxTakeoffWeight: 3000,
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
  });

  it('finds a forward and an aft line with one point each', () => {
    expect(
      findProblemsBesideEmptyLists(withEnvelopes([singlePoint])).filter(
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
    expect(
      findProblemsBesideEmptyLists(withEnvelopes([fig51Normal, utility])),
    ).toEqual([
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
      findProblemsBesideEmptyLists(withEnvelopes([fig51Normal, short])),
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
      {
        code: 'duplicateCategory',
        category: 'normal',
        envelopeIndexes: [0, 1],
      },
    ]);
  });

  it('lists envelopes in profile order, forward before aft', () => {
    const problems = findProblemsBesideEmptyLists(
      withEnvelopes([
        { ...singlePoint, category: 'acrobatic' },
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
    expect(findProblemsBesideEmptyLists(profile)).toHaveLength(6);
    expect(checkCgEnvelopes(profile, 2400, 40)).toMatchObject([
      { status: 'within' },
    ]);
  });
});

describe('findProfileProblems: no limit point at maximum weight', () => {
  // FAA-H-8083-1B, p. 2-8: SR20 S/N 1005 through 1147, before SB 20-01-00.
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
    expect(findProblemsBesideEmptyLists(profile)).toEqual([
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
    expect(findProblemsBesideEmptyLists(withEnvelopes([fig51Normal]))).toEqual(
      [],
    );
  });

  it('passes lines that end at maximum takeoff weight below maximum ramp weight', () => {
    // Ours: a 3,110 lb ramp limit. The ramp CG is checked at the top.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxRampWeight: 3110,
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
  });

  it('warns when the lines end between maximum takeoff and maximum ramp weight', () => {
    // Ours: a 3,090 lb takeoff limit and a 3,110 lb ramp limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxRampWeight: 3110,
      maxTakeoffWeight: 3090,
    };
    expect(
      findProblemsBesideEmptyLists(profile).map(({ code }) => code),
    ).toEqual([
      'noLimitPointAtMaxWeight',
      'noLimitPointAtMaxWeight',
      'limitPointAboveMaxWeight',
      'limitPointAboveMaxWeight',
    ]);
    expect(findProblemsBesideEmptyLists(profile)[0]).toEqual({
      code: 'noLimitPointAtMaxWeight',
      severity: 'warning',
      envelopeIndex: 0,
      category: 'normal',
      line: 'forward',
      phase: 'ramp',
      maxWeight: 3110,
      highestWeight: 3100,
    });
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
    expect(findProblemsBesideEmptyLists(withEnvelopes([shortAft]))).toEqual([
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
    // Ours: the aft line ends at 3,000 lb, the takeoff limit is 3,090 lb and
    // the ramp limit 3,110 lb.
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
      maxTakeoffWeight: 3090,
    };
    expect(
      findProblemsBesideEmptyLists(profile).filter(
        ({ code }) => code === 'noLimitPointAtMaxWeight',
      ),
    ).toMatchObject([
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
    expect(
      findProblemsBesideEmptyLists(withEnvelopes([fig51Normal, utility])),
    ).toEqual([]);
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
      findProblemsBesideEmptyLists(profile).map((problem) => [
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
      findProblemsBesideEmptyLists(profile).map((problem) => [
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
      findProblemsBesideEmptyLists(withEnvelopes([singlePoint])).map(
        (problem) => [problem.code, lineOf(problem)],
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
      findProblemsBesideEmptyLists(withEnvelopes([short])).map(
        ({ code }) => code,
      ),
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
    expect(findProblemsBesideEmptyLists(profile)).toEqual([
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

  it('leaves lines up to the maximum external-load gross weight alone', () => {
    // Ours: the SR20 lines with a 3,000 lb rotorcraft-load-style maximum and
    // a cargo hook.
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20]),
      basicEmptyWeight: 2110,
      maxRampWeight: 2900,
      maxTakeoffWeight: 2900,
      maxExternalLoadGrossWeight: 3000,
      stations: [{ type: 'cargoHook', id: 'hook', arm: 40, maxWeight: 1800 }],
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) => code === 'limitPointAboveMaxWeight',
      ),
    ).toEqual([]);
  });

  it('warns for lines up to the maximum external-load gross weight without a cargo hook', () => {
    // Ours: as above with no hook, so no loading reaches the lines' top.
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20]),
      basicEmptyWeight: 2110,
      maxRampWeight: 2900,
      maxTakeoffWeight: 2900,
      maxExternalLoadGrossWeight: 3000,
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) =>
          code === 'limitPointAboveMaxWeight' ||
          code === 'externalLoadGrossWeightWithoutHook',
      ),
    ).toEqual([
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
      { code: 'externalLoadGrossWeightWithoutHook', severity: 'warning' },
    ]);
  });

  it('warns for lines above the maximum external-load gross weight', () => {
    const profile: AircraftProfile = {
      ...withEnvelopes([sr20]),
      basicEmptyWeight: 2110,
      maxRampWeight: 2900,
      maxTakeoffWeight: 2900,
      maxExternalLoadGrossWeight: 2950,
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) => code === 'limitPointAboveMaxWeight',
      ),
    ).toEqual([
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

  it('passes lines that end at maximum ramp weight above maximum takeoff weight', () => {
    // Ours: a 3,050 lb takeoff limit. A takeoff above it is over it anyway.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxTakeoffWeight: 3050,
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
  });

  it('gives each line one problem, ramp before takeoff', () => {
    // Ours: a 3,050 lb takeoff limit and a 3,080 lb ramp limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51Normal]),
      maxRampWeight: 3080,
      maxTakeoffWeight: 3050,
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([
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
    expect(findProblemsBesideEmptyLists(withEnvelopes([tallForward]))).toEqual([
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
      findProblemsBesideEmptyLists(profile).map((problem) => [
        problem.code,
        lineOf(problem),
      ]),
    ).toEqual([
      ['noLimitPointAtMaxWeight', 'forward'],
      ['noLimitPointAtMaxWeight', 'aft'],
      ['limitPointAboveMaxWeight', 'forward'],
      ['limitPointAboveMaxWeight', 'aft'],
    ]);
    expect(findProblemsBesideEmptyLists(profile)).toMatchObject([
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
    expect(
      findProblemsBesideEmptyLists(withEnvelopes([fig51AsPrinted])),
    ).toEqual([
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
    expect(findProblemsBesideEmptyLists(withEnvelopes([fig51Normal]))).toEqual(
      [],
    );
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
    expect(findProblemsBesideEmptyLists(withEnvelopes([lowAft]))).toEqual([]);
  });

  it('finds only the line that starts above', () => {
    // Ours: the forward line entered to basic empty weight, the aft line as
    // printed.
    const printedAft: CgEnvelope = {
      ...fig51Normal,
      aftLimits: fig51AsPrinted.aftLimits,
    };
    expect(findProblemsBesideEmptyLists(withEnvelopes([printedAft]))).toEqual([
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
    expect(
      findProblemsBesideEmptyLists(withEnvelopes([fig51Normal, utility])),
    ).toEqual([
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
    // Ours: a 3,050 lb takeoff limit and a 3,080 lb ramp limit.
    const profile: AircraftProfile = {
      ...withEnvelopes([fig51AsPrinted]),
      maxRampWeight: 3080,
      maxTakeoffWeight: 3050,
    };
    expect(
      findProblemsBesideEmptyLists(profile).map((problem) => [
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
    expect(findProblemsBesideEmptyLists(profile)).toHaveLength(2);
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

  // Baggage area B at +116 is the aftmost arm a loading can reach.
  const beyondEveryArm = (weight: number, arm: number) => ({
    code: 'aftLimitBeyondEveryArm',
    severity: 'warning',
    envelopeIndex: 0,
    category: 'normal',
    weight,
    arm,
    aftmostArm: 116,
  });

  it('passes the Fig. 5-1 envelope with its stations', () => {
    expect(findProblemsBesideEmptyLists(withStations([fig51Normal]))).toEqual(
      [],
    );
  });

  it('finds Fig. 5-1 typed as moments divided by 1,000', () => {
    expect(
      findProblemsBesideEmptyLists(withStations([fig51TypedAsMoments(1000)])),
    ).toEqual([
      { ...outOfReachAt2250(74.25, 103.5), reductionFactor: 1000 },
      beyondEveryArm(3100, 142.6),
    ]);
  });

  it('finds Fig. 5-1 typed as moments divided by 100', () => {
    expect(
      findProblemsBesideEmptyLists(withStations([fig51TypedAsMoments(100)])),
    ).toEqual([
      { ...outOfReachAt2250(742.5, 1035), reductionFactor: 100 },
      beyondEveryArm(1874, 862.04),
      beyondEveryArm(3100, 1426),
    ]);
  });

  it('finds Fig. 5-1 typed as full moments', () => {
    expect(
      findProblemsBesideEmptyLists(withStations([fig51TypedAsMoments(1)])),
    ).toEqual([
      { ...outOfReachAt2250(74250, 103500), reductionFactor: 1 },
      beyondEveryArm(1874, 86204),
      beyondEveryArm(3100, 142600),
    ]);
  });

  it('finds a forward line typed as moments, with no reduction factor', () => {
    const envelope: CgEnvelope = {
      ...fig51Normal,
      forwardLimits: fig51TypedAsMoments(1000).forwardLimits,
    };
    expect(findProblemsBesideEmptyLists(withStations([envelope]))).toEqual([
      outOfReachAt2250(74.25, 46),
    ]);
  });

  it('finds an aft line typed as moments, which only widens the envelope, beyond every arm', () => {
    const envelope: CgEnvelope = {
      ...fig51Normal,
      aftLimits: fig51TypedAsMoments(1000).aftLimits,
    };
    expect(findProblemsBesideEmptyLists(withStations([envelope]))).toEqual([
      beyondEveryArm(3100, 142.6),
    ]);
  });

  it('checks nothing when the profile takes no loads', () => {
    expect(
      findProblemsBesideEmptyLists(withEnvelopes([fig51TypedAsMoments(1000)])),
    ).toEqual([]);
  });

  it('lists lines above basic empty weight before envelopes out of reach', () => {
    const printedTypedAsMoments: CgEnvelope = {
      category: 'utility',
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
      findProblemsBesideEmptyLists(
        withStations([fig51Normal, printedTypedAsMoments]),
      ).map((problem) => [problem.code, envelopeOf(problem), lineOf(problem)]),
    ).toEqual([
      ['noLimitPointAtEmptyWeight', 1, 'forward'],
      ['noLimitPointAtEmptyWeight', 1, 'aft'],
      ['envelopeOutOfReach', 1, undefined],
      ['aftLimitBeyondEveryArm', 1, undefined],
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
    expect(findProblemsBesideEmptyLists(handWorked(44, 50))).toEqual([]);
  });

  it('finds a forward limit just past the reach', () => {
    expect(findProblemsBesideEmptyLists(handWorked(44.5, 50))).toEqual([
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
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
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
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
    expect(findProblemsBesideEmptyLists(base)).toMatchObject([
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
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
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
    expect(findProblemsBesideEmptyLists(fig76)).toEqual([]);
  });

  it('finds unusable fuel that empty weight already includes', () => {
    expect(
      findProblemsBesideEmptyLists(withStations(fig76, unusableFuel)),
    ).toEqual([
      {
        code: 'countedTwice',
        severity: 'error',
        stationId: 'unusable-fuel',
        contents: 'unusableFuel',
      },
    ]);
  });

  it('passes Fig. 6-1 with no oil station', () => {
    expect(findProblemsBesideEmptyLists(fig61)).toEqual([]);
  });

  it('finds oil when empty weight has full oil', () => {
    expect(findProblemsBesideEmptyLists(withStations(fig61, oil))).toEqual([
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
    expect(
      findProblemsBesideEmptyLists(withStations(fig61, loadable)),
    ).toMatchObject([{ code: 'countedTwice', stationId: 'oil' }]);
  });

  it('passes oil when the profile does not say what empty weight holds', () => {
    const { oilInEmptyWeight: _, ...profile } = fig61;
    expect(findProblemsBesideEmptyLists(withStations(profile, oil))).toEqual(
      [],
    );
  });

  it('passes unusable fuel when no tank has any in empty weight', () => {
    // A licensed empty weight that leaves unusable fuel out.
    const profile: AircraftProfile = {
      ...withStations(fig76, unusableFuel),
      fuelTanks: fig76.fuelTanks.map((tank) => ({ ...tank, unusableFuel: 0 })),
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
  });

  it('passes unusable fuel on a profile with no tanks', () => {
    const profile: AircraftProfile = {
      ...withStations(fig76, unusableFuel),
      fuelTanks: [],
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([]);
  });

  it('passes an aircraft item that says nothing of its contents', () => {
    const item: Station = {
      type: 'aircraftItem',
      id: 'oil',
      arm: -3.3,
      fixedWeight: 45,
    };
    expect(findProblemsBesideEmptyLists(withStations(fig61, item))).toEqual([]);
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
      findProblemsBesideEmptyLists(profile).map((problem) => [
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

// TCDS A-675, Rev. 7 (Aeronca), p. 1: Model 50-C, C.G. range (+13.4) to
// (+20.7), empty weight C.G. range (+14.3) to (+20.5) with standard fuel
// tank only, maximum weight 1,150 lb, 2 seats at +21, 40 lb of baggage at
// +45, 12 gal of fuel at -10. The 640 lb empty weight, the empty CGs, the
// envelope's lowest weight and the tank's 72 lb with none unusable are ours.
const a675Seats: Station = { type: 'seatRow', id: 'seats', arm: 21, seats: 2 };
const a675Baggage: Station = {
  type: 'cargo',
  id: 'baggage',
  arm: 45,
  maxWeight: 40,
};
const a675Main: FuelTank = {
  id: 'main',
  arm: -10,
  capacity: 72,
  unusableFuel: 0,
};
const a675Normal: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 640, arm: 13.4 },
    { weight: 1150, arm: 13.4 },
  ],
  aftLimits: [
    { weight: 640, arm: 20.7 },
    { weight: 1150, arm: 20.7 },
  ],
};
const a675: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 640,
  basicEmptyArm: 17,
  emptyWeightCgRange: { forwardArm: 14.3, aftArm: 20.5 },
  maxRampWeight: 1150,
  maxTakeoffWeight: 1150,
  maxLandingWeight: 1150,
  stations: [a675Seats, a675Baggage],
  fuelTanks: [a675Main],
  cgEnvelopes: [a675Normal],
};

describe('findProfileProblems with an empty-weight CG range', () => {
  // TCDS A-675, pp. 1 and 4: with Item 312(a), a 5 gal aux tank at +48, the
  // range is (+14.3) to (+17.6).
  const withAuxTank: AircraftProfile = {
    ...a675,
    emptyWeightCgRange: { forwardArm: 14.3, aftArm: 17.6 },
    fuelTanks: [
      ...a675.fuelTanks,
      { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 },
    ],
    // Ours: the aux tank burned first.
    burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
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

describe('findProfileProblems: duplicate ids', () => {
  // TCDS A-675, p. 4: Item 312(a), a 5 gal aux tank at +48; 30 lb is ours.
  const aux: FuelTank = { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 };
  // Ours: the aux tank burned first.
  const twoTanks: AircraftProfile = {
    ...a675,
    fuelTanks: [a675Main, aux],
    burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
  };

  it('passes A-675 with every id once', () => {
    expect(findProfileProblems(twoTanks)).toEqual([]);
  });

  it('finds a station id given twice', () => {
    // Ours: the seats typed with the baggage area's id.
    const profile: AircraftProfile = {
      ...a675,
      stations: [
        { type: 'seatRow', id: 'baggage', arm: 21, seats: 2 },
        { type: 'cargo', id: 'baggage', arm: 45, maxWeight: 40 },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'duplicateId',
        severity: 'error',
        list: 'stations',
        id: 'baggage',
        indexes: [0, 1],
      },
    ]);
  });

  it('gives an id once with every index it is at', () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [a675Main, aux, { ...aux, id: 'main' }, a675Main],
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'duplicateId',
        severity: 'error',
        list: 'fuelTanks',
        id: 'main',
        indexes: [0, 2, 3],
      },
    ]);
  });

  it('finds optional equipment and combined limits given the same id', () => {
    // TCDS A-675, p. 4: Item 106(a), an oil filter, 4 lb at -19. The second
    // item and the combined limits are ours.
    const filter = {
      id: 'filter',
      weight: 4,
      arm: -19,
      inBasicEmptyWeight: false,
    };
    const limit = {
      id: 'cabin',
      stationIds: ['seats', 'baggage'],
      maxWeight: 400,
    };
    const profile: AircraftProfile = {
      ...a675,
      optionalEquipment: [filter, { ...filter, weight: 3 }],
      combinedLimits: [limit, { ...limit, maxWeight: 380 }],
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'duplicateId',
        severity: 'error',
        list: 'optionalEquipment',
        id: 'filter',
        indexes: [0, 1],
      },
      {
        code: 'duplicateId',
        severity: 'error',
        list: 'combinedLimits',
        id: 'cabin',
        indexes: [0, 1],
      },
    ]);
  });

  it('passes a station and a tank with the same id', () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      stations: [
        ...a675.stations,
        { type: 'cargo', id: 'aux', arm: 48, maxWeight: 30 },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('compares ids exactly', () => {
    const profile: AircraftProfile = {
      ...a675,
      stations: [
        ...a675.stations,
        { type: 'cargo', id: 'Baggage', arm: 45, maxWeight: 40 },
        { type: 'cargo', id: 'baggage ', arm: 45, maxWeight: 40 },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('lists each id in order of first appearance, list by list', () => {
    const filter = {
      id: 'filter',
      weight: 4,
      arm: -19,
      inBasicEmptyWeight: false,
    };
    const limit = {
      id: 'cabin',
      stationIds: ['seats', 'baggage'],
      maxWeight: 400,
    };
    const profile: AircraftProfile = {
      ...a675,
      stations: [a675Baggage, a675Seats, a675Seats, a675Baggage],
      fuelTanks: [aux, a675Main, aux],
      burnSequence: twoTanks.burnSequence,
      optionalEquipment: [filter, filter],
      combinedLimits: [limit, limit],
    };
    expect(
      findProfileProblems(profile).map((problem) =>
        problem.code === 'duplicateId' ? [problem.list, problem.id] : [],
      ),
    ).toEqual([
      ['stations', 'baggage'],
      ['stations', 'seats'],
      ['fuelTanks', 'aux'],
      ['optionalEquipment', 'filter'],
      ['combinedLimits', 'cabin'],
    ]);
  });
});

describe('findProfileProblems: duplicate envelope categories', () => {
  // Ours: a narrower utility envelope.
  const utility: CgEnvelope = {
    category: 'utility',
    forwardLimits: [
      { weight: 640, arm: 14 },
      { weight: 1000, arm: 14 },
    ],
    aftLimits: [
      { weight: 640, arm: 18 },
      { weight: 1000, arm: 18 },
    ],
  };

  it('passes one envelope for each category', () => {
    expect(
      findProfileProblems({ ...a675, cgEnvelopes: [a675Normal, utility] }),
    ).toEqual([]);
  });

  it('finds a category given to two envelopes', () => {
    const profile = { ...a675, cgEnvelopes: [a675Normal, utility, a675Normal] };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'duplicateCategory',
        severity: 'error',
        category: 'normal',
        envelopeIndexes: [0, 2],
      },
    ]);
  });

  it('lists categories in order of first appearance', () => {
    const profile = {
      ...a675,
      cgEnvelopes: [utility, a675Normal, a675Normal, utility],
    };
    expect(
      findProfileProblems(profile).map((problem) =>
        problem.code === 'duplicateCategory' ? problem.envelopeIndexes : [],
      ),
    ).toEqual([
      [0, 3],
      [1, 2],
    ]);
  });
});

describe('findProfileProblems: empty lists', () => {
  // Ours: A-675's limits with one seat and no tanks, as a glider might have.
  const seatOnly: AircraftProfile = {
    ...a675,
    stations: [{ type: 'seat', id: 'pilot', arm: 21 }],
    fuelTanks: [],
  };

  it('finds no stations as an error and no tanks as a warning', () => {
    const profile = { ...a675, stations: [], fuelTanks: [] };
    expect(findProfileProblems(profile)).toEqual([
      { code: 'emptyList', severity: 'error', list: 'stations' },
      { code: 'emptyList', severity: 'warning', list: 'fuelTanks' },
    ]);
  });

  it.each(['glider', 'lighterThanAir'] as const)(
    'passes no tanks on a %s, but not no stations',
    (aircraftCategory) => {
      expect(findProfileProblems({ ...seatOnly, aircraftCategory })).toEqual(
        [],
      );
      expect(
        findProfileProblems({ ...seatOnly, aircraftCategory, stations: [] }),
      ).toEqual([{ code: 'emptyList', severity: 'error', list: 'stations' }]);
    },
  );

  it.each([
    'airplane',
    'rotorcraft',
    'poweredLift',
    'poweredParachute',
    'weightShiftControl',
  ] as const)('warns of no tanks on a %s', (aircraftCategory) => {
    expect(findProfileProblems({ ...seatOnly, aircraftCategory })).toEqual([
      { code: 'emptyList', severity: 'warning', list: 'fuelTanks' },
    ]);
  });

  it('warns of no tanks when the aircraft category is left out', () => {
    expect(findProfileProblems(seatOnly)).toEqual([
      { code: 'emptyList', severity: 'warning', list: 'fuelTanks' },
    ]);
  });

  it('passes a glider with tanks', () => {
    expect(
      findProfileProblems({ ...a675, aircraftCategory: 'glider' }),
    ).toEqual([]);
  });

  it('passes empty optional equipment and combined limits', () => {
    const profile = { ...a675, optionalEquipment: [], combinedLimits: [] };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('lists duplicates after an empty CG outside the range, and empty lists last', () => {
    const profile: AircraftProfile = {
      ...a675,
      basicEmptyArm: 14,
      stations: [a675Seats, a675Seats],
      fuelTanks: [],
      cgEnvelopes: [a675Normal, a675Normal],
    };
    expect(findProfileProblems(profile).map(({ code }) => code)).toEqual([
      'emptyWeightCgOutsideRange',
      'duplicateId',
      'duplicateCategory',
      'emptyList',
    ]);
  });
});

describe('findProfileProblems: combined limits naming an unknown station', () => {
  // Ours: a cabin limit on A-675's seats and baggage, and the typos in it.
  const cabin: CombinedLimit = {
    id: 'cabin',
    stationIds: ['seats', 'baggage'],
    maxWeight: 400,
  };

  it('passes a limit that names only known stations', () => {
    expect(findProfileProblems({ ...a675, combinedLimits: [cabin] })).toEqual(
      [],
    );
  });

  it('finds a misspelled station', () => {
    const profile: AircraftProfile = {
      ...a675,
      combinedLimits: [{ ...cabin, stationIds: ['seats', 'bagage'] }],
    };
    expect(findProfileProblems(profile)).toEqual([
      {
        code: 'unknownStation',
        severity: 'error',
        combinedLimitIndex: 0,
        combinedLimitId: 'cabin',
        stationId: 'bagage',
      },
    ]);
  });

  it('gives each unknown station in the limit’s order, limit by limit', () => {
    const profile: AircraftProfile = {
      ...a675,
      combinedLimits: [
        cabin,
        { id: 'aft', stationIds: ['rear', 'baggage', 'shelf'], maxWeight: 60 },
      ],
    };
    expect(
      findProfileProblems(profile).map((problem) =>
        problem.code === 'unknownStation'
          ? [
              problem.combinedLimitIndex,
              problem.combinedLimitId,
              problem.stationId,
            ]
          : [],
      ),
    ).toEqual([
      [1, 'aft', 'rear'],
      [1, 'aft', 'shelf'],
    ]);
  });

  it('compares ids exactly', () => {
    const profile: AircraftProfile = {
      ...a675,
      combinedLimits: [{ ...cabin, stationIds: ['seats', 'Baggage'] }],
    };
    expect(findProfileProblems(profile)).toMatchObject([
      { code: 'unknownStation', stationId: 'Baggage' },
    ]);
  });

  it('finds a fuel tank id, which is not a station', () => {
    const profile: AircraftProfile = {
      ...a675,
      combinedLimits: [{ ...cabin, stationIds: ['seats', 'main'] }],
    };
    expect(findProfileProblems(profile)).toMatchObject([
      { code: 'unknownStation', stationId: 'main' },
    ]);
  });

  it('lists unknown stations after repeated categories and before empty lists', () => {
    const profile: AircraftProfile = {
      ...a675,
      stations: [a675Seats, a675Seats],
      fuelTanks: [],
      cgEnvelopes: [a675Normal, a675Normal],
      combinedLimits: [{ ...cabin, stationIds: ['seats', 'bagage'] }],
    };
    expect(findProfileProblems(profile).map(({ code }) => code)).toEqual([
      'duplicateId',
      'duplicateCategory',
      'unknownStation',
      'emptyList',
    ]);
  });
});

describe('findProfileProblems: burn sequence', () => {
  // TCDS A-675, p. 4: Item 312(a), a 5 gal aux tank at +48; 30 lb and the
  // sequences are ours.
  const aux: FuelTank = { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 };
  const twoTanks: AircraftProfile = { ...a675, fuelTanks: [a675Main, aux] };

  it('passes a sequence that names every tank, one coming back', () => {
    expect(
      findProfileProblems({
        ...twoTanks,
        burnSequence: [
          { tankIds: ['main'], weight: 6 },
          { tankIds: ['aux'] },
          { tankIds: ['main'] },
        ],
      }),
    ).toEqual([]);
  });

  it('finds an unknown tank and a tank left out', () => {
    expect(
      findProfileProblems({
        ...twoTanks,
        burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['mian'] }],
      }),
    ).toEqual([
      { code: 'unknownTank', severity: 'error', stepIndex: 1, tankId: 'mian' },
      { code: 'tankNotInBurnSequence', severity: 'error', tankId: 'main' },
    ]);
  });

  it('lists them after unknown stations and before short tables', () => {
    const profile: AircraftProfile = {
      ...twoTanks,
      fuelTanks: [
        {
          id: 'main',
          capacity: 72,
          unusableFuel: 0,
          momentTable: [
            { weight: 30, moment: -300 },
            { weight: 60, moment: -600 },
          ],
        },
        aux,
      ],
      combinedLimits: [
        { id: 'cabin', stationIds: ['seats', 'bagage'], maxWeight: 400 },
      ],
      burnSequence: [{ tankIds: ['tip'] }, { tankIds: ['aux'] }],
    };
    expect(findProfileProblems(profile).map(({ code }) => code)).toEqual([
      'unknownStation',
      'unknownTank',
      'tankNotInBurnSequence',
      'momentTableBelowCapacity',
    ]);
  });
});

describe('findProfileProblems: moment tables', () => {
  // Ours: TCDS A-675's tank entered as a table at its arm of -10.
  const tabled = (
    capacity: number,
    unusableFuel: number,
    highestWeight: number,
  ): FuelTank => ({
    id: 'main',
    capacity,
    unusableFuel,
    momentTable: [
      { weight: 30, moment: -300 },
      { weight: highestWeight, moment: highestWeight * -10 },
    ],
  });

  it('passes a table that reaches usable capacity', () => {
    expect(
      findProfileProblems({ ...a675, fuelTanks: [tabled(72, 0, 72)] }),
    ).toEqual([]);
    expect(
      findProfileProblems({ ...a675, fuelTanks: [tabled(74, 2, 72)] }),
    ).toEqual([]);
  });

  it('warns about a table that stops below usable capacity', () => {
    expect(
      findProfileProblems({ ...a675, fuelTanks: [tabled(72, 0, 60)] }),
    ).toEqual([
      {
        code: 'momentTableBelowCapacity',
        severity: 'warning',
        tankId: 'main',
        usableCapacity: 72,
        highestWeight: 60,
      },
    ]);
  });

  it('lists a short table after unknown stations and before empty lists', () => {
    // With no stations, only the tank at -10 is left to reach the envelope.
    const profile: AircraftProfile = {
      ...a675,
      stations: [],
      fuelTanks: [tabled(72, 0, 60)],
      combinedLimits: [
        { id: 'cabin', stationIds: ['seats', 'baggage'], maxWeight: 400 },
      ],
    };
    expect(findProfileProblems(profile).map(({ code }) => code)).toEqual([
      'envelopeOutOfReach',
      'aftLimitBeyondEveryArm',
      'aftLimitBeyondEveryArm',
      'unknownStation',
      'unknownStation',
      'momentTableBelowCapacity',
      'emptyList',
    ]);
  });

  it('reaches with the foremost and aftmost row arms', () => {
    // Hand-worked: A-675's 640 lb at +17 with only a tank whose rows sit at +30
    // and +40. At 1,150 lb any loading lies between (10,880 + 510 x 30) / 1,150
    // and (10,880 + 510 x 40) / 1,150, aft of the +20.7 limit. The row at
    // zero weight has no arm and is skipped.
    const profile: AircraftProfile = {
      ...a675,
      stations: [],
      fuelTanks: [
        {
          id: 'main',
          capacity: 72,
          unusableFuel: 0,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 30, moment: 900 },
            { weight: 72, moment: 2880 },
          ],
        },
      ],
    };
    expect(findProblemsBesideEmptyLists(profile)).toEqual([
      {
        code: 'envelopeOutOfReach',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        weight: 1150,
        forwardArm: 13.4,
        aftArm: 20.7,
        foremostArm: expect.closeTo(26180 / 1150, 9) as number,
        aftmostArm: expect.closeTo(31280 / 1150, 9) as number,
      },
    ]);
  });
});

describe('findProfileProblems: lateral arms', () => {
  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2).
  const helicopter: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    maxRampWeight: 2250,
    maxTakeoffWeight: 2250,
    maxLandingWeight: 2250,
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1600, arm: 92 },
          { weight: 2250, arm: 92 },
        ],
        aftLimits: [
          { weight: 1600, arm: 98 },
          { weight: 2250, arm: 95 },
        ],
      },
    ],
    basicEmptyWeight: 1545,
    basicEmptyArm: 101.4,
    basicEmptyLateralArm: 0.2,
    stations: [
      { type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 },
      { type: 'seat', id: 'passenger', arm: 64, lateralArm: -13.5 },
    ],
    fuelTanks: [
      {
        id: 'main',
        arm: 96,
        lateralArm: -8.4,
        capacity: 300,
        unusableFuel: 12,
      },
    ],
  };
  const lateralProblems = (profile: AircraftProfile) =>
    findProfileProblems(profile).filter(({ code }) =>
      ['missingLateralArm', 'missingEmptyLateralArm'].includes(code),
    );

  it('finds none when every part has a lateral arm', () => {
    expect(lateralProblems(helicopter)).toEqual([]);
  });

  it('finds none without any lateral data', () => {
    expect(lateralProblems(withEnvelopes([fig51Normal]))).toEqual([]);
  });

  it('flags each part with no lateral arm on a profile with lateral data', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      stations: [
        { type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 },
        { type: 'seat', id: 'passenger', arm: 64 },
      ],
      fuelTanks: [{ id: 'main', arm: 96, capacity: 300, unusableFuel: 12 }],
      optionalEquipment: [
        { id: 'hoist', weight: 50, arm: 90, inBasicEmptyWeight: false },
      ],
    };
    expect(lateralProblems(profile)).toEqual([
      {
        code: 'missingLateralArm',
        severity: 'error',
        list: 'stations',
        id: 'passenger',
      },
      {
        code: 'missingLateralArm',
        severity: 'error',
        list: 'fuelTanks',
        id: 'main',
      },
      {
        code: 'missingLateralArm',
        severity: 'error',
        list: 'optionalEquipment',
        id: 'hoist',
      },
    ]);
  });

  it('flags lateral arms with no basic empty lateral arm, once', () => {
    const { basicEmptyLateralArm: _lateral, ...profile } = helicopter;
    expect(lateralProblems(profile)).toEqual([
      { code: 'missingEmptyLateralArm', severity: 'error' },
    ]);
  });

  it('still checks the envelopes when a lateral arm is missing', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      stations: [{ type: 'seat', id: 'pilot', arm: 64 }],
    };
    expect(() => findProfileProblems(profile)).not.toThrow();
  });
});

describe('findProfileProblems: lateral envelopes', () => {
  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2); the lateral envelope is ours.
  const helicopter: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1545,
    basicEmptyArm: 101.4,
    basicEmptyLateralArm: 0.2,
    maxRampWeight: 2250,
    maxTakeoffWeight: 2250,
    maxLandingWeight: 2250,
    stations: [{ type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 }],
    fuelTanks: [
      {
        id: 'main',
        arm: 96,
        lateralArm: -8.4,
        capacity: 300,
        unusableFuel: 12,
      },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1600, arm: 92 },
          { weight: 2250, arm: 92 },
        ],
        aftLimits: [
          { weight: 1600, arm: 98 },
          { weight: 2250, arm: 95 },
        ],
      },
    ],
    lateralEnvelopes: [
      {
        category: 'normal',
        leftLimits: [
          { weight: 1600, lateralArm: -2 },
          { weight: 2250, lateralArm: -2 },
        ],
        rightLimits: [
          { weight: 1600, lateralArm: 2 },
          { weight: 2250, lateralArm: 2 },
        ],
      },
    ],
  };
  const lateralProblems = (profile: AircraftProfile) =>
    findProfileProblems(profile).filter(({ code }) =>
      [
        'tooFewLateralLimitPoints',
        'duplicateLateralCategory',
        'unknownLateralCategory',
        'lateralEnvelopeBelowCgEnvelope',
        'missingLateralEnvelope',
        'noLateralLimitPointAtLowestWeight',
        'lateralEnvelopeWithoutLateralData',
      ].includes(code),
    );

  it('finds no problems with a lateral envelope that covers its CG envelope', () => {
    expect(lateralProblems(helicopter)).toEqual([]);
  });

  it('finds a line by weight with one point, but not a band line', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      lateralEnvelopes: [
        {
          category: 'normal',
          leftLimits: [{ weight: 2250, lateralArm: -2 }],
          rightLimits: [
            { weight: 1600, lateralArm: 2 },
            { weight: 2250, lateralArm: 2 },
          ],
        },
        {
          category: 'normal',
          bands: [
            {
              maxWeight: 2250,
              leftLimits: [{ arm: 95, lateralArm: -2 }],
              rightLimits: [{ arm: 95, lateralArm: 2 }],
            },
          ],
        },
      ],
    };
    expect(lateralProblems(profile)).toEqual([
      {
        code: 'tooFewLateralLimitPoints',
        severity: 'error',
        lateralEnvelopeIndex: 0,
        category: 'normal',
        line: 'left',
        pointCount: 1,
      },
      {
        code: 'duplicateLateralCategory',
        severity: 'error',
        category: 'normal',
        lateralEnvelopeIndexes: [0, 1],
      },
      {
        code: 'noLateralLimitPointAtLowestWeight',
        severity: 'warning',
        lateralEnvelopeIndex: 0,
        category: 'normal',
        line: 'left',
        lowestWeight: 2250,
        cgLowestWeight: 1600,
      },
    ]);
  });

  it('finds a category no CG envelope has', () => {
    const [envelope] = helicopter.lateralEnvelopes ?? [];
    if (envelope === undefined) {
      throw new Error('missing fixture');
    }
    const profile: AircraftProfile = {
      ...helicopter,
      lateralEnvelopes: [envelope, { ...envelope, category: 'restricted' }],
    };
    expect(lateralProblems(profile)).toEqual([
      {
        code: 'unknownLateralCategory',
        severity: 'error',
        lateralEnvelopeIndex: 1,
        category: 'restricted',
      },
    ]);
  });

  it('finds a lateral envelope that stops below its CG envelope', () => {
    const profile: AircraftProfile = {
      ...helicopter,
      lateralEnvelopes: [
        {
          category: 'normal',
          bands: [
            {
              maxWeight: 2200,
              leftLimits: [{ arm: 95, lateralArm: -2 }],
              rightLimits: [{ arm: 95, lateralArm: 2 }],
            },
          ],
        },
      ],
    };
    expect(lateralProblems(profile)).toEqual([
      {
        code: 'lateralEnvelopeBelowCgEnvelope',
        severity: 'error',
        lateralEnvelopeIndex: 0,
        category: 'normal',
        lateralMaxWeight: 2200,
        cgMaxWeight: 2250,
      },
    ]);
  });

  it('finds a CG envelope with no lateral envelope in its category', () => {
    const [cgEnvelope] = helicopter.cgEnvelopes;
    if (cgEnvelope === undefined) {
      throw new Error('missing fixture');
    }
    const profile: AircraftProfile = {
      ...helicopter,
      cgEnvelopes: [cgEnvelope, { ...cgEnvelope, category: 'utility' }],
    };
    expect(lateralProblems(profile)).toEqual([
      {
        code: 'missingLateralEnvelope',
        severity: 'error',
        envelopeIndex: 1,
        category: 'utility',
      },
    ]);
  });

  it('finds nothing with an empty list of lateral envelopes', () => {
    expect(lateralProblems({ ...helicopter, lateralEnvelopes: [] })).toEqual(
      [],
    );
  });

  it('warns of a lateral line that starts above its CG envelope', () => {
    // Ours: the left line starting at 1,800 lb, where the CG envelope starts
    // at 1,600 lb.
    const profile: AircraftProfile = {
      ...helicopter,
      lateralEnvelopes: [
        {
          category: 'normal',
          leftLimits: [
            { weight: 1800, lateralArm: -2 },
            { weight: 2250, lateralArm: -2 },
          ],
          rightLimits: [
            { weight: 1600, lateralArm: 2 },
            { weight: 2250, lateralArm: 2 },
          ],
        },
      ],
    };
    expect(lateralProblems(profile)).toEqual([
      {
        code: 'noLateralLimitPointAtLowestWeight',
        severity: 'warning',
        lateralEnvelopeIndex: 0,
        category: 'normal',
        line: 'left',
        lowestWeight: 1800,
        cgLowestWeight: 1600,
      },
    ]);
  });

  it('passes a lateral line that starts at basic empty weight', () => {
    // Ours: the CG envelope from 1,500 lb, the lateral lines from the
    // 1,545 lb basic empty weight.
    const [cgEnvelope] = helicopter.cgEnvelopes;
    if (cgEnvelope === undefined) {
      throw new Error('missing fixture');
    }
    const profile: AircraftProfile = {
      ...helicopter,
      cgEnvelopes: [
        {
          ...cgEnvelope,
          forwardLimits: [
            { weight: 1500, arm: 92 },
            ...cgEnvelope.forwardLimits,
          ],
        },
      ],
      lateralEnvelopes: [
        {
          category: 'normal',
          leftLimits: [
            { weight: 1545, lateralArm: -2 },
            { weight: 2250, lateralArm: -2 },
          ],
          rightLimits: [
            { weight: 1545, lateralArm: 2 },
            { weight: 2250, lateralArm: 2 },
          ],
        },
      ],
    };
    expect(lateralProblems(profile)).toEqual([]);
  });

  it('finds lateral envelopes on a profile without lateral data, once', () => {
    const {
      basicEmptyLateralArm: _,
      lateralEnvelopes = [],
      ...longitudinal
    } = helicopter;
    const profile: AircraftProfile = {
      ...longitudinal,
      stations: [{ type: 'seat', id: 'pilot', arm: 64 }],
      fuelTanks: [{ id: 'main', arm: 96, capacity: 300, unusableFuel: 12 }],
      lateralEnvelopes: [...lateralEnvelopes, ...lateralEnvelopes].map(
        (envelope, index) =>
          index === 0 ? envelope : { ...envelope, category: 'normal' },
      ),
    };
    expect(
      lateralProblems(profile).filter(
        ({ code }) => code === 'lateralEnvelopeWithoutLateralData',
      ),
    ).toEqual([
      { code: 'lateralEnvelopeWithoutLateralData', severity: 'error' },
    ]);
  });

  it('lists lateral problems after repeated envelope categories', () => {
    const [cgEnvelope] = helicopter.cgEnvelopes;
    if (cgEnvelope === undefined) {
      throw new Error('missing fixture');
    }
    const profile: AircraftProfile = {
      ...helicopter,
      cgEnvelopes: [cgEnvelope, cgEnvelope],
      lateralEnvelopes: (helicopter.lateralEnvelopes ?? []).map((envelope) => ({
        ...envelope,
        category: 'restricted',
      })),
    };
    expect(
      findProfileProblems(profile)
        .map(({ code }) => code)
        .filter((code) => code.endsWith('Category')),
    ).toEqual(['duplicateCategory', 'unknownLateralCategory']);
  });
});

describe('findProfileProblems: external-load gross weight', () => {
  // MD 500 RFM, CSP-HE/HS-1, p. 9-6: 3,000 lb with the cargo hook kit.
  const withRelief: AircraftProfile = {
    ...withEnvelopes([singlePoint]),
    maxRampWeight: 2550,
    maxTakeoffWeight: 2550,
    maxLandingWeight: 2550,
    maxExternalLoadGrossWeight: 3000,
  };

  it('warns about a maximum external-load gross weight with no cargo hook', () => {
    expect(
      findProfileProblems(withRelief).filter(
        ({ code }) => code === 'externalLoadGrossWeightWithoutHook',
      ),
    ).toEqual([
      { code: 'externalLoadGrossWeightWithoutHook', severity: 'warning' },
    ]);
  });

  it('finds nothing with a cargo hook station', () => {
    const profile: AircraftProfile = {
      ...withRelief,
      stations: [{ type: 'cargoHook', id: 'hook', arm: 40, maxWeight: 1800 }],
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) => code === 'externalLoadGrossWeightWithoutHook',
      ),
    ).toEqual([]);
  });
});

describe('findProfileProblems: maximum landing weight line', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10): the maximum landing weight runs from 3,210 lb at 141.4 in to
  // 3,400 lb at 142.7 in. From the SR20 excerpt (p. 2-9): seats at 143.5 in,
  // fuel at 154.9 in. Ours: the empty weight, the other maximums, the tank
  // capacity, and an envelope that reaches 3,400 lb.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2400,
    basicEmptyArm: 139,
    maxRampWeight: 3400,
    maxTakeoffWeight: 3400,
    maxLandingWeight: 3400,
    maxLandingWeightLine: [
      { arm: 141.4, weight: 3210 },
      { arm: 142.7, weight: 3400 },
    ],
    stations: [{ type: 'seatRow', id: 'front', arm: 143.5, seats: 2 }],
    fuelTanks: [{ id: 'main', arm: 154.9, capacity: 552, unusableFuel: 12 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 2100, arm: 137.8 },
          { weight: 2700, arm: 138.5 },
          { weight: 3210, arm: 141.4 },
          { weight: 3400, arm: 142 },
        ],
        aftLimits: [
          { weight: 2100, arm: 148.1 },
          { weight: 3400, arm: 148.1 },
        ],
      },
    ],
  };

  it('finds no problem with a line that limits some landings', () => {
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('warns of a line in pounds and inches on a profile in kilograms and millimetres', () => {
    const { maxLandingWeightLine, ...rest } = profile;
    const metric: AircraftProfile = {
      ...convertProfile(rest, { weightUnit: 'kg', lengthUnit: 'mm' }),
      ...(maxLandingWeightLine && { maxLandingWeightLine }),
    };

    expect(findProfileProblems(metric)).toEqual([
      {
        code: 'maxLandingWeightLineNeverBinds',
        severity: 'warning',
        leastWeight: 3400,
      },
    ]);
  });

  it('warns of a line with its arms in percent of MAC', () => {
    // Ours: the same weights at 20 and 30 percent of MAC.
    expect(
      findProfileProblems({
        ...profile,
        maxLandingWeightLine: [
          { arm: 20, weight: 3210 },
          { arm: 30, weight: 3400 },
        ],
      }),
    ).toEqual([
      {
        code: 'maxLandingWeightLineNeverBinds',
        severity: 'warning',
        leastWeight: 3400,
      },
    ]);
  });

  it('reads the line between the foremost and aftmost points of every envelope', () => {
    // Ours: a line that dips below the maximum only aft of every envelope.
    expect(
      findProfileProblems({
        ...profile,
        maxLandingWeightLine: [
          { arm: 148.1, weight: 3400 },
          { arm: 150, weight: 3000 },
        ],
      }).map(({ code }) => code),
    ).toEqual(['maxLandingWeightLineNeverBinds']);
    expect(
      findProfileProblems({
        ...profile,
        maxLandingWeightLine: [
          { arm: 148, weight: 3400 },
          { arm: 150, weight: 3000 },
        ],
      }),
    ).toEqual([]);
  });

  it('reads the line against the maximum external-load gross weight on a profile with a cargo hook', () => {
    // Ours: a line above the maximum landing weight, a 500 lb hook at 142 in,
    // and a 3,600 lb maximum gross weight, which a landing with a hook load
    // can reach.
    const withHook: AircraftProfile = {
      ...profile,
      maxLandingWeightLine: [
        { arm: 141.4, weight: 3500 },
        { arm: 142.7, weight: 3550 },
      ],
      maxExternalLoadGrossWeight: 3600,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 142, maxWeight: 500 },
      ],
    };
    const { maxExternalLoadGrossWeight: _, ...withoutGrossWeight } = withHook;

    expect(findProfileProblems(withHook)).toEqual([]);
    expect(
      findProfileProblems({ ...withHook, maxExternalLoadGrossWeight: 3500 }),
    ).toEqual([
      {
        code: 'maxLandingWeightLineNeverBinds',
        severity: 'warning',
        leastWeight: 3500,
      },
    ]);
    expect(
      findProfileProblems(withoutGrossWeight).map(({ code }) => code),
    ).toEqual(['maxLandingWeightLineNeverBinds']);
  });

  it('comes before empty lists', () => {
    expect(
      findProfileProblems({
        ...profile,
        fuelTanks: [],
        maxLandingWeightLine: [
          { arm: 20, weight: 3210 },
          { arm: 30, weight: 3400 },
        ],
      })
        .map(({ code }) => code)
        .slice(-2),
    ).toEqual(['maxLandingWeightLineNeverBinds', 'emptyList']);
  });
});

describe('findProfileProblems: area unit', () => {
  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2), with baggage areas of ours.
  const helicopter: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    maxRampWeight: 2250,
    maxTakeoffWeight: 2250,
    maxLandingWeight: 2250,
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1600, arm: 92 },
          { weight: 2250, arm: 92 },
        ],
        aftLimits: [
          { weight: 1600, arm: 98 },
          { weight: 2250, arm: 95 },
        ],
      },
    ],
    basicEmptyWeight: 1545,
    basicEmptyArm: 101.4,
    stations: [
      { type: 'seat', id: 'pilot', arm: 64 },
      { type: 'cargo', id: 'deck', arm: 100, maxFloorLoad: 115, floorArea: 14 },
      { type: 'cargo', id: 'pod', arm: 110, floorArea: 4 },
    ],
    fuelTanks: [],
  };

  it('reports each floor load and floor area on a profile with no area unit', () => {
    expect(
      findProfileProblems(helicopter).filter(({ code }) =>
        code.endsWith('WithoutAreaUnit'),
      ),
    ).toEqual([
      {
        code: 'maxFloorLoadWithoutAreaUnit',
        severity: 'error',
        stationId: 'deck',
      },
      {
        code: 'floorAreaWithoutAreaUnit',
        severity: 'error',
        stationId: 'deck',
      },
      { code: 'floorAreaWithoutAreaUnit', severity: 'error', stationId: 'pod' },
    ]);
  });

  it('reports nothing with an area unit', () => {
    expect(
      findProfileProblems({ ...helicopter, areaUnit: 'ft2' }).filter(
        ({ code }) => code.endsWith('WithoutAreaUnit'),
      ),
    ).toEqual([]);
  });

  it('lists them after the lateral arm problems', () => {
    const codes = findProfileProblems({
      ...helicopter,
      stations: [
        ...helicopter.stations,
        { type: 'seat', id: 'passenger', arm: 64, lateralArm: -13.5 },
      ],
      cgEnvelopes: [...helicopter.cgEnvelopes, ...helicopter.cgEnvelopes],
    }).map(({ code }) => code);
    expect(codes.indexOf('missingEmptyLateralArm')).toBeLessThan(
      codes.indexOf('maxFloorLoadWithoutAreaUnit'),
    );
    expect(codes.indexOf('floorAreaWithoutAreaUnit')).toBeLessThan(
      codes.indexOf('duplicateCategory'),
    );
  });
});

describe('findProfileProblems: floor areas', () => {
  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2), with cargo areas of ours.
  const helicopter: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    areaUnit: 'ft2',
    maxRampWeight: 2250,
    maxTakeoffWeight: 2250,
    maxLandingWeight: 2250,
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1600, arm: 92 },
          { weight: 2250, arm: 92 },
        ],
        aftLimits: [
          { weight: 1600, arm: 98 },
          { weight: 2250, arm: 95 },
        ],
      },
    ],
    basicEmptyWeight: 1545,
    basicEmptyArm: 101.4,
    stations: [
      { type: 'seat', id: 'pilot', arm: 64 },
      { type: 'cargo', id: 'deck', arm: 100, maxFloorLoad: 115, floorArea: 14 },
      { type: 'cargo', id: 'pod', arm: 110, floorArea: 4 },
      {
        type: 'cargo',
        id: 'kit',
        arm: 105,
        fixedWeight: 90,
        maxFloorLoad: 10,
        floorArea: 2,
      },
      {
        type: 'cargo',
        id: 'battery',
        arm: 120,
        fixedWeight: 20,
        maxFloorLoad: 10,
        floorArea: 2,
      },
    ],
    fuelTanks: [],
  };
  const floorCodes = new Set([
    'floorAreaWithoutMaxFloorLoad',
    'fixedWeightOverMaxFloorLoad',
  ]);

  it('warns of a floor area with no maximum floor load, and reports a fixed weight over its floor', () => {
    // kit: 90 lb on 2 ft² is 45 lb/ft², over 10; battery: 20 on 2 is 10, on it.
    expect(
      findProfileProblems(helicopter).filter(({ code }) =>
        floorCodes.has(code),
      ),
    ).toEqual([
      {
        code: 'floorAreaWithoutMaxFloorLoad',
        severity: 'warning',
        stationId: 'pod',
      },
      {
        code: 'fixedWeightOverMaxFloorLoad',
        severity: 'error',
        stationId: 'kit',
        floorLoad: 45,
        maxFloorLoad: 10,
      },
    ]);
  });

  it('matches the violation every loading has', () => {
    const loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    };
    const phases = findLoadingPhases(helicopter, loading);
    expect(findViolations(helicopter, phases, [])).toContainEqual({
      code: 'overMaxAverageFloorLoad',
      severity: 'error',
      stationId: 'kit',
      limit: 10,
      actual: 45,
      excess: 35,
    });
  });

  it('lists them after the area unit problems', () => {
    const { areaUnit: _areaUnit, ...withoutAreaUnit } = helicopter;
    const codes = findProfileProblems({
      ...withoutAreaUnit,
      cgEnvelopes: [...helicopter.cgEnvelopes, ...helicopter.cgEnvelopes],
    }).map(({ code }) => code);
    expect(codes.lastIndexOf('floorAreaWithoutAreaUnit')).toBeLessThan(
      codes.indexOf('floorAreaWithoutMaxFloorLoad'),
    );
    expect(codes.indexOf('fixedWeightOverMaxFloorLoad')).toBeLessThan(
      codes.indexOf('duplicateCategory'),
    );
  });
});

describe('findProfileProblems with minimum weights', () => {
  // Robinson R22 Beta II POH: weight limits p. 2-3 (minimum gross weight
  // 920 lb), CG limits read from the chart on p. 2-5, arms p. 6-4 and the
  // sample loading p. 6-6. Tank capacities are usable fuel, with unusable
  // fuel in basic empty weight (ours); lateral data left out.
  const r22: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 880,
    basicEmptyArm: 104.0,
    maxRampWeight: 1370,
    maxTakeoffWeight: 1370,
    maxLandingWeight: 1370,
    minWeight: 920,
    stations: [
      { type: 'seat', id: 'right-seat', arm: 78.0, maxWeight: 240 },
      { type: 'seat', id: 'left-seat', arm: 78.0, maxWeight: 240 },
      { type: 'cargo', id: 'accessory-mount', arm: 53.0 },
    ],
    fuelTanks: [
      { id: 'main', arm: 108.6, capacity: 101.4, unusableFuel: 0 },
      { id: 'aux', arm: 103.8, capacity: 56.4, unusableFuel: 0 },
    ],
    // Ours: both tanks in one step, the proportional burn stated.
    burnSequence: [{ tankIds: ['main', 'aux'] }],
    optionalEquipment: [
      { id: 'right-door', weight: 5.2, arm: 77.5, inBasicEmptyWeight: true },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 920, arm: 95.5 },
          { weight: 1275, arm: 95.5 },
          { weight: 1370, arm: 96.5 },
        ],
        aftLimits: [
          { weight: 920, arm: 102.0 },
          { weight: 1175, arm: 102.0 },
          { weight: 1370, arm: 100.0 },
        ],
      },
    ],
  };
  // Robinson R44 POH: weight limits p. 2-3 (minimum gross weight 1550 lb, 300
  // lb a seat with its baggage, 50 lb a baggage compartment), CG limits read
  // from the chart on p. 2-4, and the sample loading's arms p. 6-6. Tank
  // capacities are usable fuel, with unusable fuel in basic empty weight
  // (ours); lateral data left out.
  const r44: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1460,
    basicEmptyArm: 106.2,
    maxRampWeight: 2400,
    maxTakeoffWeight: 2400,
    maxLandingWeight: 2400,
    minWeight: 1550,
    stations: [
      { type: 'seat', id: 'right-front', arm: 49.5 },
      { type: 'seat', id: 'left-front', arm: 49.5 },
      { type: 'seat', id: 'right-aft', arm: 79.5 },
      { type: 'seat', id: 'left-aft', arm: 79.5 },
      { type: 'cargo', id: 'right-front-baggage', arm: 44.0, maxWeight: 50 },
      { type: 'cargo', id: 'left-front-baggage', arm: 44.0, maxWeight: 50 },
      { type: 'cargo', id: 'right-aft-baggage', arm: 79.5, maxWeight: 50 },
      { type: 'cargo', id: 'left-aft-baggage', arm: 79.5, maxWeight: 50 },
      { type: 'cargo', id: 'accessory-mount', arm: 25.0 },
    ],
    combinedLimits: [
      {
        id: 'right-front-seat',
        stationIds: ['right-front', 'right-front-baggage'],
        maxWeight: 300,
      },
      {
        id: 'left-front-seat',
        stationIds: ['left-front', 'left-front-baggage'],
        maxWeight: 300,
      },
      {
        id: 'right-aft-seat',
        stationIds: ['right-aft', 'right-aft-baggage'],
        maxWeight: 300,
      },
      {
        id: 'left-aft-seat',
        stationIds: ['left-aft', 'left-aft-baggage'],
        maxWeight: 300,
      },
    ],
    fuelTanks: [
      { id: 'main', arm: 106.0, capacity: 177, unusableFuel: 0 },
      { id: 'aux', arm: 102.0, capacity: 102, unusableFuel: 0 },
    ],
    // Ours: both tanks in one step, the proportional burn stated.
    burnSequence: [{ tankIds: ['main', 'aux'] }],
    optionalEquipment: [
      {
        id: 'forward-right-door',
        weight: 7.5,
        arm: 49.4,
        inBasicEmptyWeight: true,
      },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1550, arm: 92.0 },
          { weight: 2200, arm: 92.0 },
          { weight: 2400, arm: 93.0 },
        ],
        aftLimits: [
          { weight: 1550, arm: 102.5 },
          { weight: 2000, arm: 102.5 },
          { weight: 2400, arm: 98.0 },
        ],
      },
    ],
  };
  // PIK-20 E Flight Manual: §3.4 (p. I-10) pilot and parachute 55 to 110 kg
  // and CG limits 2.267 to 2.443 m; §6.3 (p. I-40) empty weight 296.3 kg and
  // moment 793.2 kgm, and the arms of the pilot, the water ballast and the
  // fuel. The limits held from empty weight up, the water ballast as a load
  // and the usable fuel as the tank's capacity are ours.
  const pik20e: AircraftProfile = {
    weightUnit: 'kg',
    lengthUnit: 'm',
    basicEmptyWeight: 296.3,
    basicEmptyArm: 793.2 / 296.3,
    maxRampWeight: 470,
    maxTakeoffWeight: 470,
    maxLandingWeight: 470,
    stations: [
      { type: 'seat', id: 'pilot', arm: 1.48, minWeight: 55, maxWeight: 110 },
      { type: 'cargo', id: 'water', arm: 2.27, maxWeight: 80 },
    ],
    fuelTanks: [{ id: 'fuel', arm: 1.9, capacity: 23.2, unusableFuel: 0 }],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 296.3, arm: 2.267 },
          { weight: 470, arm: 2.267 },
        ],
        aftLimits: [
          { weight: 296.3, arm: 2.443 },
          { weight: 470, arm: 2.443 },
        ],
      },
    ],
  };
  it('doesn’t ask for envelope points below the minimum weight (R22, POH p. 2-5)', () => {
    const { minWeight: _minWeight, ...withoutMinimum } = r22;

    expect(findProfileProblems(r22)).toEqual([]);
    expect(findProfileProblems(withoutMinimum)).toEqual([
      {
        code: 'noLimitPointAtEmptyWeight',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        line: 'forward',
        basicEmptyWeight: 880,
        lowestWeight: 920,
      },
      {
        code: 'noLimitPointAtEmptyWeight',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        line: 'aft',
        basicEmptyWeight: 880,
        lowestWeight: 920,
      },
    ]);
    expect(
      findProfileProblems({ ...r22, minWeight: 900 }).map(({ code }) => code),
    ).toEqual(['noLimitPointAtEmptyWeight', 'noLimitPointAtEmptyWeight']);
  });

  it('finds a minimum weight above the maximum weights', () => {
    expect(findProfileProblems({ ...r44, minWeight: 2500 })).toEqual([
      {
        code: 'minWeightAboveMaxWeight',
        severity: 'error',
        minWeight: 2500,
        maxWeight: 2400,
      },
      {
        code: 'minWeightAboveEnvelope',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        minWeight: 2500,
        maxWeight: 2400,
      },
    ]);
    expect(findProfileProblems({ ...r44, maxZeroFuelWeight: 1500 })).toEqual([
      {
        code: 'minWeightAboveMaxZeroFuelWeight',
        severity: 'error',
        minWeight: 1550,
        maxZeroFuelWeight: 1500,
      },
    ]);
  });

  it('finds an envelope whose top is below the minimum weight', () => {
    // Ours: a utility envelope up to 1,500 lb, below the R44's 1,550 lb
    // minimum, so no utility loading can be in balance.
    const utility = (top: number): AircraftProfile => ({
      ...r44,
      cgEnvelopes: [
        ...r44.cgEnvelopes,
        {
          category: 'utility',
          forwardLimits: [
            { weight: 1460, arm: 92.0 },
            { weight: top, arm: 92.0 },
          ],
          aftLimits: [
            { weight: 1460, arm: 106.0 },
            { weight: top, arm: 106.0 },
          ],
        },
      ],
    });

    expect(findProfileProblems(utility(1500))).toEqual([
      {
        code: 'minWeightAboveEnvelope',
        severity: 'warning',
        envelopeIndex: 1,
        category: 'utility',
        minWeight: 1550,
        maxWeight: 1500,
      },
    ]);
    expect(findProfileProblems(utility(1550))).toEqual([]);
  });

  it('finds a seat minimum above its maximum', () => {
    expect(
      findProfileProblems({
        ...pik20e,
        stations: [
          {
            type: 'seat',
            id: 'pilot',
            arm: 1.48,
            minWeight: 120,
            maxWeight: 110,
          },
        ],
      }),
    ).toEqual([
      {
        code: 'stationMinWeightAboveMaxWeight',
        severity: 'error',
        stationId: 'pilot',
        minWeight: 120,
        maxWeight: 110,
      },
    ]);
    expect(findProfileProblems(pik20e)).toEqual([]);
  });
});

describe('findProfileProblems: no CG range', () => {
  // UK HADS data sheet HM16 (Tanarg 912 / iXess 15), issue 7: 250 kg
  // typical empty weight ((5)(f)), 450 kg maximum ((7)(A)), seats of 55-120
  // kg front and up to 120 kg rear, 240 kg in all ((7)(B)), the cockpit
  // weight including seats and baggage (Annex D(c)), front bags of 5 kg each
  // side and a 14 kg luggage box (Annex D(f)), and 65 litres of fuel as 47 kg
  // ((5)(h)). Its empty weight holds no unusable fuel, so none is in it here.
  // The arms are ours: a weight-shift-control aircraft has no CG range
  // (FAA-H-8083-1B p. 1-6).
  const trike: AircraftProfile = {
    aircraftCategory: 'weightShiftControl',
    weightUnit: 'kg',
    lengthUnit: 'mm',
    basicEmptyWeight: 250,
    basicEmptyArm: 0,
    maxRampWeight: 450,
    maxTakeoffWeight: 450,
    maxLandingWeight: 450,
    stations: [
      { type: 'seat', id: 'front', arm: 0, maxWeight: 120, minWeight: 55 },
      { type: 'seat', id: 'rear', arm: 0, maxWeight: 120 },
      { type: 'cargo', id: 'frontBagLeft', arm: 0, maxWeight: 5 },
      { type: 'cargo', id: 'frontBagRight', arm: 0, maxWeight: 5 },
      { type: 'cargo', id: 'luggageBox', arm: 0, maxWeight: 14 },
    ],
    combinedLimits: [
      {
        id: 'cockpit',
        stationIds: [
          'front',
          'rear',
          'frontBagLeft',
          'frontBagRight',
          'luggageBox',
        ],
        maxWeight: 240,
      },
    ],
    fuelTanks: [{ id: 'main', arm: 0, capacity: 47, unusableFuel: 0 }],
    cgEnvelopes: [],
  };

  it('passes a weight-shift-control aircraft with no envelope', () => {
    expect(findProfileProblems(trike)).toEqual([]);
  });

  // FAA-H-8083-1B p. 1-6: a powered parachute has no CG limitation. One
  // whose manual gives balance limits lists them as envelopes.
  it('passes a powered parachute with no envelope', () => {
    expect(
      findProfileProblems({ ...trike, aircraftCategory: 'poweredParachute' }),
    ).toEqual([]);
  });

  // FAA-H-8083-1B p. 1-6: a balloon has no CG range; 14 CFR 61.5(b)(4)
  // names the balloon and airship classes.
  it('passes a balloon with no envelope', () => {
    expect(
      findProfileProblems({
        ...trike,
        aircraftCategory: 'lighterThanAir',
        lighterThanAirClass: 'balloon',
      }),
    ).toEqual([]);
  });

  it.each([
    [
      'an airship',
      { aircraftCategory: 'lighterThanAir', lighterThanAirClass: 'airship' },
    ],
    [
      'a lighter-than-air aircraft with no class',
      { aircraftCategory: 'lighterThanAir' },
    ],
    ['an airplane', { aircraftCategory: 'airplane' }],
    ['a rotorcraft', { aircraftCategory: 'rotorcraft' }],
    ['a glider', { aircraftCategory: 'glider' }],
    ['a powered-lift', { aircraftCategory: 'poweredLift' }],
  ] as const)('finds no envelope on %s as an error', (_, aircraft) => {
    expect(findProfileProblems({ ...trike, ...aircraft })).toEqual([
      { code: 'emptyList', severity: 'error', list: 'cgEnvelopes' },
    ]);
  });

  it('finds no envelope as an error when the aircraft category is left out', () => {
    const { aircraftCategory: _, ...uncategorized } = trike;
    expect(findProfileProblems(uncategorized)).toEqual([
      { code: 'emptyList', severity: 'error', list: 'cgEnvelopes' },
    ]);
  });

  it('lists no envelope after no stations and no tanks', () => {
    expect(
      findProfileProblems({
        ...trike,
        aircraftCategory: 'airplane',
        stations: [],
        combinedLimits: [],
        fuelTanks: [],
      }),
    ).toEqual([
      { code: 'emptyList', severity: 'error', list: 'stations' },
      { code: 'emptyList', severity: 'warning', list: 'fuelTanks' },
      { code: 'emptyList', severity: 'error', list: 'cgEnvelopes' },
    ]);
  });

  // Ours: a line that would bind, on a profile with no envelope to check it in.
  it('finds a maximum landing weight line with no envelope as an error', () => {
    expect(
      findProfileProblems({
        ...trike,
        maxLandingWeightLine: [
          { arm: 0, weight: 440 },
          { arm: 1, weight: 450 },
        ],
      }),
    ).toEqual([
      { code: 'maxLandingWeightLineWithoutCgEnvelope', severity: 'error' },
    ]);
  });

  // Ours: an empty-weight CG range is data that can still be checked.
  it('still checks an empty-weight CG range', () => {
    expect(
      findProfileProblems({
        ...trike,
        emptyWeightCgRange: { forwardArm: 10, aftArm: 20 },
      }).map(({ code }) => code),
    ).toEqual(['emptyWeightCgOutsideRange']);
  });

  it('warns of a lighter-than-air class on another category, last', () => {
    expect(
      findProfileProblems({
        ...trike,
        lighterThanAirClass: 'balloon',
        stations: [],
        combinedLimits: [],
      }),
    ).toEqual([
      { code: 'emptyList', severity: 'error', list: 'stations' },
      {
        code: 'lighterThanAirClassWithoutCategory',
        severity: 'warning',
        lighterThanAirClass: 'balloon',
      },
    ]);
  });

  it('warns of a lighter-than-air class with no category', () => {
    const { aircraftCategory: _, ...uncategorized } = trike;
    expect(
      findProfileProblems({ ...uncategorized, lighterThanAirClass: 'balloon' }),
    ).toEqual([
      { code: 'emptyList', severity: 'error', list: 'cgEnvelopes' },
      {
        code: 'lighterThanAirClassWithoutCategory',
        severity: 'warning',
        lighterThanAirClass: 'balloon',
      },
    ]);
  });
});

describe('findProfileProblems: aft limit beyond every arm', () => {
  const aftLimitsAt = (arm: number): CgEnvelope => ({
    ...a675Normal,
    aftLimits: [
      { weight: 640, arm },
      { weight: 1150, arm },
    ],
  });
  const beyondEveryArm = (weight: number, aftmostArm: number) => ({
    code: 'aftLimitBeyondEveryArm',
    severity: 'warning',
    envelopeIndex: 0,
    category: 'normal',
    weight,
    arm: 207,
    aftmostArm,
  });

  it('finds an aft limit typed ten times too large', () => {
    // Ours: 207 for +20.7. The baggage at +45 is the aftmost arm.
    expect(
      findProfileProblems({ ...a675, cgEnvelopes: [aftLimitsAt(207)] }),
    ).toEqual([beyondEveryArm(640, 45), beyondEveryArm(1150, 45)]);
  });

  it('measures from the empty CG with removable equipment taken off', () => {
    // Ours: A-675 with seats only, at +19, and a 40 lb item at -19 in basic
    // empty weight. Without it the aircraft is 600 lb at 11,640 / 600 = +19.4.
    const profile: AircraftProfile = {
      ...a675,
      stations: [{ ...a675Seats, arm: 19 }],
      optionalEquipment: [
        { id: 'battery', weight: 40, arm: -19, inBasicEmptyWeight: true },
      ],
      cgEnvelopes: [aftLimitsAt(207)],
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) => code === 'aftLimitBeyondEveryArm',
      ),
    ).toEqual([
      beyondEveryArm(640, 11640 / 600),
      beyondEveryArm(1150, 11640 / 600),
    ]);
  });

  it('allows for an aft gear retraction moment change', () => {
    // Ours: seats at +19, so only gear-up moment reaches the +20.7 limit:
    // 19 + 2,000 / 1,150 = 20.74.
    const profile: AircraftProfile = {
      ...a675,
      stations: [{ ...a675Seats, arm: 19 }],
    };
    const codes = (value: AircraftProfile) =>
      findProfileProblems(value)
        .map(({ code }) => code)
        .filter((code) => code === 'aftLimitBeyondEveryArm');
    expect(codes(profile)).toEqual([
      'aftLimitBeyondEveryArm',
      'aftLimitBeyondEveryArm',
    ]);
    expect(codes({ ...profile, gearRetractionMomentChange: 2000 })).toEqual([]);
  });

  it('finds a line straight in arm that passes the gear-up bound between its points', () => {
    // Ours: seats at +19 and an aft line from +22.1 at 640 lb to +20.7 at
    // 1,150 lb, each point within 19 + 2,000 / W. Between them the line is
    // furthest past the bound where its slope is -2,000 / W², at about 853.6 lb.
    const slope = (20.7 - 22.1) / (1150 - 640);
    const weight = Math.sqrt(-2000 / slope);
    const profile: AircraftProfile = {
      ...a675,
      stations: [{ ...a675Seats, arm: 19 }],
      gearRetractionMomentChange: 2000,
      cgEnvelopes: [
        {
          ...a675Normal,
          aftLimits: [
            { weight: 640, arm: 22.1 },
            { weight: 1150, arm: 20.7 },
          ],
        },
      ],
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) => code === 'aftLimitBeyondEveryArm',
      ),
    ).toEqual([
      {
        code: 'aftLimitBeyondEveryArm',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        weight,
        arm: 22.1 + slope * (weight - 640),
        aftmostArm: 19 + 2000 / weight,
      },
    ]);
  });
});

describe('findProfileProblems: undrainable oil with no oil station', () => {
  it('warns when empty weight has only undrainable oil and no station holds oil', () => {
    expect(
      findProfileProblems({ ...a675, oilInEmptyWeight: 'undrainable' }),
    ).toEqual([
      { code: 'undrainableOilWithoutOilStation', severity: 'warning' },
    ]);
  });

  it('passes an oil station', () => {
    // Ours: 7.5 lb of oil at -19.
    const profile: AircraftProfile = {
      ...a675,
      oilInEmptyWeight: 'undrainable',
      stations: [
        ...a675.stations,
        {
          type: 'aircraftItem',
          id: 'oil',
          arm: -19,
          contents: 'oil',
          fixedWeight: 7.5,
        },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });
});

describe('findProfileProblems: optional equipment over empty weight', () => {
  it('finds equipment weighing as much as basic empty weight', () => {
    // Ours: 600 lb typed for 6 lb, beside a 40 lb item, both in empty weight.
    const profile: AircraftProfile = {
      ...a675,
      optionalEquipment: [
        { id: 'radio', weight: 600, arm: 10, inBasicEmptyWeight: true },
        { id: 'battery', weight: 40, arm: 15, inBasicEmptyWeight: true },
      ],
    };
    expect(
      findProfileProblems(profile).filter(
        ({ code }) => code === 'optionalEquipmentOverEmptyWeight',
      ),
    ).toEqual([
      {
        code: 'optionalEquipmentOverEmptyWeight',
        severity: 'error',
        totalWeight: 640,
        basicEmptyWeight: 640,
      },
    ]);
  });

  it('passes equipment lighter than basic empty weight', () => {
    const profile: AircraftProfile = {
      ...a675,
      optionalEquipment: [
        { id: 'radio', weight: 6, arm: 10, inBasicEmptyWeight: true },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });

  it('passes equipment not in basic empty weight, however heavy', () => {
    // Ours: floats and skis that only add weight when installed.
    const profile: AircraftProfile = {
      ...a675,
      optionalEquipment: [
        { id: 'floats', weight: 350, arm: 15, inBasicEmptyWeight: false },
        { id: 'skis', weight: 360, arm: 15, inBasicEmptyWeight: false },
      ],
    };
    expect(findProfileProblems(profile)).toEqual([]);
  });
});

describe('findProfileProblems: burn order', () => {
  // TCDS A-675, p. 4: Item 312(a), a 5 gal aux tank at +48; 30 lb is ours.
  const aux: FuelTank = { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 };

  it('warns of tanks at different arms with no burn sequence', () => {
    expect(
      findProfileProblems({ ...a675, fuelTanks: [a675Main, aux] }),
    ).toEqual([{ code: 'noBurnSequence', severity: 'warning' }]);
  });

  it('passes tanks at one arm with no burn sequence', () => {
    // Ours: left and right tanks at A-675's -10.
    expect(
      findProfileProblems({
        ...a675,
        fuelTanks: [
          { ...a675Main, id: 'left', capacity: 36 },
          { ...a675Main, id: 'right', capacity: 36 },
        ],
      }),
    ).toEqual([]);
  });

  it('warns of two tanks on the same moment table, whose arm changes with quantity', () => {
    // Ours: A-675's tank as a table at -10, two of them. Loaded unequally,
    // the order they burn in moves the CG.
    const tabled: FuelTank = {
      id: 'left',
      capacity: 36,
      unusableFuel: 0,
      momentTable: [
        { weight: 0, moment: 0 },
        { weight: 36, moment: -360 },
      ],
    };
    expect(
      findProfileProblems({
        ...a675,
        fuelTanks: [tabled, { ...tabled, id: 'right' }],
      }),
    ).toEqual([{ code: 'noBurnSequence', severity: 'warning' }]);
    expect(
      findProfileProblems({
        ...a675,
        fuelTanks: [tabled, { ...tabled, id: 'right' }],
        burnSequence: [{ tankIds: ['left', 'right'] }],
      }),
    ).toEqual([]);
  });
});

describe('findProfileProblems: moment table that turns back', () => {
  // Ours: A-675's tank as a table at -10, rows in any order.
  const tableTank = (momentAt50: number): FuelTank => ({
    id: 'main',
    capacity: 72,
    unusableFuel: 0,
    momentTable: [
      { weight: 72, moment: -720 },
      { weight: 30, moment: -300 },
      { weight: 50, moment: momentAt50 },
    ],
  });

  it('finds the rows where the moment turns back', () => {
    // -50 typed for -500.
    expect(
      findProfileProblems({ ...a675, fuelTanks: [tableTank(-50)] }),
    ).toEqual([
      {
        code: 'momentTableNotMonotonic',
        severity: 'warning',
        tankId: 'main',
        fromWeight: 30,
        toWeight: 50,
      },
    ]);
  });

  it('passes the table typed right', () => {
    expect(
      findProfileProblems({ ...a675, fuelTanks: [tableTank(-500)] }),
    ).toEqual([]);
  });
});

describe('hasProfileErrors', () => {
  it('is true only with an error', () => {
    expect(hasProfileErrors([])).toBe(false);
    expect(hasProfileErrors([{ severity: 'warning' }])).toBe(false);
    expect(
      hasProfileErrors(
        findProfileProblems({
          ...a675,
          combinedLimits: [
            { id: 'cabin', stationIds: ['seats', 'bagage'], maxWeight: 400 },
          ],
        }),
      ),
    ).toBe(true);
  });
});
