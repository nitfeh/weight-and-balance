import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type CgPercentMacLimits,
  type MeanAerodynamicChord,
  convertPercentMacLimitsToArms,
  findArmFromMomentIndex,
  findArmFromPercentMac,
  findCgLimits,
  findEnvelopePolygon,
  findEnvelopePolygonParts,
  findPercentMac,
  findPercentMacEnvelope,
  findPercentMacEnvelopeParts,
  findPercentMacEnvelopes,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, p. 3-9: MAC from station 144 to 206.
const fig317: MeanAerodynamicChord = { leadingEdgeArm: 144, length: 62 };
// FAA-H-8083-1B, p. 9-6: the cargo example's LEMAC and MAC.
const p96: MeanAerodynamicChord = { leadingEdgeArm: 549.13, length: 141.5 };
// FAA-H-8083-1B, Fig. 7-6 (p. 7-6): datum to LEMAC 25.98, MAC 58.00.
const fig76: MeanAerodynamicChord = { leadingEdgeArm: 25.98, length: 58 };

describe('findPercentMac', () => {
  // FAA-H-8083-1B. Each is matched to the precision it is printed with.
  it.each([
    ['p. 3-9’s 27.4 %', 161, fig317, 27.4],
    ['Fig. 6-5’s 36.3 %', 42.47, { leadingEdgeArm: 20.1, length: 61.6 }, 36.3],
    [
      'Fig. 9-8’s 27.1 %',
      909.6,
      { leadingEdgeArm: 860.5, length: 180.9 },
      27.1,
    ],
    ['Fig. 9-11’s 8.0 %', 635.7, { leadingEdgeArm: 625, length: 134 }, 8.0],
  ] as const)('finds %s', (_, arm, mac, percentMac) => {
    expect(findPercentMac(arm, mac)).toBeCloseTo(percentMac, 1);
  });

  it('is the distance aft of LEMAC times 100 over the MAC, raw', () => {
    expect(findPercentMac(161, fig317)).toBe(1700 / 62);
  });

  it('finds 17.97 % for Fig. 7-8, which prints 17.9', () => {
    // 10.42 × 100 ÷ 58.0 is 17.9655; the figure cuts it off at 17.9.
    expect(findPercentMac(36.4, fig76)).toBeCloseTo(17.9655, 4);
  });

  it('finds Fig. 9-19’s 27.12 % from Fig. 9-16’s moment/1,000', () => {
    const arm = findArmFromMomentIndex(87500, 51407.0, 1000);

    expect(arm).toBeCloseTo(587.51, 2);
    expect(findPercentMac(arm, p96)).toBeCloseTo(27.12, 2);
  });

  it('finds p. 9-8’s 22.5 % from index arms, LEMAC forward of the index point', () => {
    expect(
      findPercentMac(0.97, { leadingEdgeArm: -30.87, length: 141.5 }),
    ).toBeCloseTo(22.5, 2);
  });

  it('is zero at LEMAC and 100 at TEMAC', () => {
    expect(findPercentMac(144, fig317)).toBe(0);
    expect(findPercentMac(206, fig317)).toBe(100);
  });

  it('is negative forward of LEMAC and above 100 aft of TEMAC', () => {
    expect(findPercentMac(140, fig317)).toBeCloseTo(-6.4516, 4);
    expect(findPercentMac(210, fig317)).toBeCloseTo(106.4516, 4);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'throws a RangeError for an arm of %s',
    (arm) => {
      expect(() => findPercentMac(arm, fig317)).toThrow(RangeError);
    },
  );
});

describe('findArmFromPercentMac', () => {
  it('finds Fig. 3-19’s CG, printed 160.9 and then 161', () => {
    // 144 + 62 × 27.4 ÷ 100 is 160.988; the figure cuts it off at 160.9.
    expect(findArmFromPercentMac(27.4, fig317)).toBeCloseTo(160.988, 10);
  });

  it('finds Figs. 9-12 and 9-13’s 580.97', () => {
    expect(findArmFromPercentMac(22.5, p96)).toBeCloseTo(580.9675, 10);
  });

  it('is LEMAC plus the MAC times the percentage over 100, raw', () => {
    expect(findArmFromPercentMac(22.5, p96)).toBe(
      549.13 + (141.5 * 22.5) / 100,
    );
  });

  it('finds an arm forward of the datum from index arms', () => {
    expect(
      findArmFromPercentMac(10, { leadingEdgeArm: -30.87, length: 141.5 }),
    ).toBeCloseTo(-16.72, 10);
  });

  it.each([140, 161, 206, -12.5])('comes back to an arm of %s', (arm) => {
    expect(
      findArmFromPercentMac(findPercentMac(arm, fig317), fig317),
    ).toBeCloseTo(arm, 10);
  });

  it.each([Number.NaN, Number.NEGATIVE_INFINITY])(
    'throws a RangeError for a percent MAC of %s',
    (percentMac) => {
      expect(() => findArmFromPercentMac(percentMac, fig317)).toThrow(
        RangeError,
      );
    },
  );
});

// Ours: Fig. 7-6's limits, +40.9 to +46.0 at 3,100 lb and +33.0 to +46.0 at
// 2,250 lb, in percent MAC.
const fig76Limits: CgPercentMacLimits = {
  category: 'normal',
  forwardLimits: [
    { weight: 3100, percentMac: findPercentMac(40.9, fig76) },
    { weight: 2250, percentMac: findPercentMac(33.0, fig76) },
  ],
  aftLimits: [
    { weight: 3100, percentMac: findPercentMac(46.0, fig76) },
    { weight: 2250, percentMac: findPercentMac(46.0, fig76) },
  ],
};

describe('convertPercentMacLimitsToArms', () => {
  it('gives Fig. 7-6’s limits back as arms', () => {
    const envelope = convertPercentMacLimitsToArms(fig76Limits, fig76);
    const arms = (points: CgEnvelope['forwardLimits']): number[] =>
      points.map(({ arm }) => arm);

    expect(envelope.category).toBe('normal');
    expect(envelope.forwardLimits.map(({ weight }) => weight)).toEqual([
      3100, 2250,
    ]);
    expect(arms(envelope.forwardLimits)[0]).toBeCloseTo(40.9, 10);
    expect(arms(envelope.forwardLimits)[1]).toBeCloseTo(33.0, 10);
    expect(arms(envelope.aftLimits)[0]).toBeCloseTo(46.0, 10);
    expect(arms(envelope.aftLimits)[1]).toBeCloseTo(46.0, 10);
  });

  it('has the default interpolation, straight in arm', () => {
    expect(
      convertPercentMacLimitsToArms(fig76Limits, fig76),
    ).not.toHaveProperty('interpolation');
  });

  it('meets the limit drawn straight in percent MAC between points', () => {
    // Halfway between 2,250 and 3,100 lb.
    const envelope = convertPercentMacLimitsToArms(fig76Limits, fig76);
    const [top, bottom] = fig76Limits.forwardLimits;
    if (top === undefined || bottom === undefined) {
      throw new Error('no forward points');
    }
    const halfway = (top.percentMac + bottom.percentMac) / 2;

    expect(findCgLimits(envelope, 2675)?.forwardArm).toBeCloseTo(
      findArmFromPercentMac(halfway, fig76),
      10,
    );
    expect(findCgLimits(envelope, 2675)?.forwardArm).toBeCloseTo(36.95, 10);
  });

  it('keeps the points in their order', () => {
    const envelope = convertPercentMacLimitsToArms(
      {
        category: 'utility',
        forwardLimits: [
          { weight: 2000, percentMac: 10 },
          { weight: 2500, percentMac: 15 },
        ],
        aftLimits: [{ weight: 2500, percentMac: 30 }],
      },
      fig317,
    );

    expect(envelope).toEqual({
      category: 'utility',
      forwardLimits: [
        { weight: 2000, arm: 144 + 6.2 },
        { weight: 2500, arm: 144 + (62 * 15) / 100 },
      ],
      aftLimits: [{ weight: 2500, arm: 144 + (62 * 30) / 100 }],
    });
  });
});

// FAA-H-8083-1B, Fig. 7-6 (p. 7-6): CG range +40.9 to +46.0 at 3,100 lb and
// +33.0 to +46.0 at 2,250 lb or less, empty weight 1,876.0 lb.
const fig76Envelope: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 3100, arm: 40.9 },
    { weight: 2250, arm: 33.0 },
  ],
  aftLimits: [
    { weight: 3100, arm: 46.0 },
    { weight: 2250, arm: 46.0 },
  ],
};

describe('findPercentMacEnvelope', () => {
  it('gives Fig. 7-6’s envelope in percent MAC, down to its empty weight', () => {
    const corners = findPercentMacEnvelope(fig76Envelope, fig76, 1876);
    const forward = (7.02 * 100) / 58;
    const forwardTop = (14.92 * 100) / 58;
    const aft = (20.02 * 100) / 58;

    expect(corners.map(({ weight }) => weight)).toEqual([
      1876, 2250, 3100, 3100, 2250, 1876,
    ]);
    [forward, forward, forwardTop, aft, aft, aft].forEach((percentMac, i) => {
      expect(corners[i]?.percentMac).toBeCloseTo(percentMac, 10);
    });
    expect(corners.some((corner) => 'control' in corner)).toBe(false);
  });

  it('stops at the lowest limit point with no floor', () => {
    expect(
      findPercentMacEnvelope(fig76Envelope, fig76).map(({ weight }) => weight),
    ).toEqual([2250, 3100, 3100, 2250]);
  });

  it('gives back the percent MAC limits it was converted from', () => {
    const corners = findPercentMacEnvelope(
      convertPercentMacLimitsToArms(fig76Limits, fig76),
      fig76,
    );
    const [bottom, top] = [...fig76Limits.forwardLimits].reverse();

    expect(corners[0]?.percentMac).toBeCloseTo(bottom?.percentMac ?? 0, 10);
    expect(corners[1]?.percentMac).toBeCloseTo(top?.percentMac ?? 0, 10);
  });

  it('converts each corner of the polygon the same way', () => {
    const polygon = findEnvelopePolygon(fig76Envelope, 1876);

    findPercentMacEnvelope(fig76Envelope, fig76, 1876).forEach((corner, i) => {
      expect(corner.weight).toBe(polygon[i]?.weight);
      expect(corner.percentMac).toBe(
        findPercentMac(polygon[i]?.arm ?? 0, fig76),
      );
    });
  });

  it('carries a curved edge’s control point into percent MAC', () => {
    // Ours: Fig. 7-6's limits read as straight in moment.
    const inMoment: CgEnvelope = { ...fig76Envelope, interpolation: 'moment' };
    const polygon = findEnvelopePolygon(inMoment, 1876);
    const corners = findPercentMacEnvelope(inMoment, fig76, 1876);
    const edge = corners.findIndex((corner) => corner.control !== undefined);
    const from = corners[edge - 1];
    const to = corners[edge];
    const armControl = polygon[edge]?.control;
    if (from === undefined || to?.control === undefined || !armControl) {
      throw new Error('no curved edge');
    }

    expect(corners.filter((corner) => corner.control)).toHaveLength(1);
    expect(to.control).toEqual({
      weight: armControl.weight,
      percentMac: findPercentMac(armControl.arm, fig76),
    });

    // The curve's midpoint sits on the limit to within 0.01 % MAC.
    const mid = (a: number, b: number, c: number): number =>
      (a + 2 * b + c) / 4;
    const weight = mid(from.weight, to.control.weight, to.weight);
    const limit = findCgLimits(inMoment, weight)?.forwardArm ?? 0;
    expect(
      Math.abs(
        mid(from.percentMac, to.control.percentMac, to.percentMac) -
          findPercentMac(limit, fig76),
      ),
    ).toBeLessThan(0.01);
  });

  it('throws a RangeError for a negative floor', () => {
    expect(() => findPercentMacEnvelope(fig76Envelope, fig76, -1)).toThrow(
      RangeError,
    );
  });
});

describe('findPercentMacEnvelopes', () => {
  // FAA-H-8083-1B, Fig. 7-6 (p. 7-6), with a utility envelope of our own.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1876,
    basicEmptyArm: 36.14,
    maxRampWeight: 3100,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 2950,
    stations: [],
    fuelTanks: [],
    cgEnvelopes: [
      fig76Envelope,
      {
        category: 'utility',
        forwardLimits: [{ weight: 2500, arm: 36 }],
        aftLimits: [{ weight: 2500, arm: 42 }],
      },
    ],
    meanAerodynamicChord: fig76,
  };

  it('gives each envelope in percent MAC down to basic empty weight, in profile order', () => {
    expect(findPercentMacEnvelopes(profile)).toEqual([
      {
        category: 'normal',
        envelopeIndex: 0,
        points: findPercentMacEnvelope(fig76Envelope, fig76, 1876),
      },
      {
        category: 'utility',
        envelopeIndex: 1,
        points: [
          { weight: 1876, percentMac: findPercentMac(36, fig76) },
          { weight: 2500, percentMac: findPercentMac(36, fig76) },
          { weight: 2500, percentMac: findPercentMac(42, fig76) },
          { weight: 1876, percentMac: findPercentMac(42, fig76) },
        ],
      },
    ]);
  });

  it('starts the normal envelope at Fig. 7-6’s empty weight', () => {
    const [normal] = findPercentMacEnvelopes(profile);

    expect(normal?.points[0]?.weight).toBe(1876);
    expect(normal?.points[0]?.percentMac).toBeCloseTo((7.02 * 100) / 58, 10);
  });

  it('throws a RangeError for a profile with no mean aerodynamic chord', () => {
    const { meanAerodynamicChord: _mac, ...withoutMac } = profile;

    expect(() => findPercentMacEnvelopes(withoutMac)).toThrow(RangeError);
  });
});

describe('curtailed envelopes in percent MAC', () => {
  // Ours: a MAC from 190 in, 40 in long, and forward 200 in at 6,000 lb to
  // 212 in at 9,000 lb and back to 200 in at 12,000 lb, aft 220 in, curtailed
  // 50,000 lb-in a side, so its lines part, meet and part again.
  const mac: MeanAerodynamicChord = { leadingEdgeArm: 190, length: 40 };
  const waisted: CgEnvelope = {
    category: 'normal',
    forwardLimits: [
      { weight: 6000, arm: 200 },
      { weight: 9000, arm: 212 },
      { weight: 12000, arm: 200 },
    ],
    aftLimits: [
      { weight: 6000, arm: 220 },
      { weight: 12000, arm: 220 },
    ],
    curtailment: { forwardMoment: 50000, aftMoment: 50000 },
  };
  const inPercentMac = (
    points: ReturnType<typeof findEnvelopePolygon>,
  ): ReturnType<typeof findPercentMacEnvelope> =>
    points.map(({ weight, arm, control }) => ({
      weight,
      percentMac: findPercentMac(arm, mac),
      ...(control && {
        control: {
          weight: control.weight,
          percentMac: findPercentMac(control.arm, mac),
        },
      }),
    }));

  it('converts each band of the curtailed polygon', () => {
    const parts = findEnvelopePolygonParts(waisted);
    expect(parts).toHaveLength(2);
    expect(findPercentMacEnvelopeParts(waisted, mac)).toEqual(
      parts.map(inPercentMac),
    );
    expect(findPercentMacEnvelope(waisted, mac)).toEqual(
      inPercentMac(parts[1] ?? []),
    );
    // Where the lines meet, both limits are at one percentage.
    const [low] = findPercentMacEnvelopeParts(waisted, mac);
    const topIndex = (low ?? []).findIndex(
      ({ weight }, index, points) => weight === points[index + 1]?.weight,
    );
    expect(low?.[topIndex]?.percentMac).toBeCloseTo(
      low?.[topIndex + 1]?.percentMac ?? 0,
      9,
    );
  });

  it('gives one envelope for each band, in profile order', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 6000,
      basicEmptyArm: 210,
      maxRampWeight: 12000,
      maxTakeoffWeight: 12000,
      maxLandingWeight: 12000,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        waisted,
        {
          ...waisted,
          category: 'utility',
          curtailment: { forwardMoment: 200000, aftMoment: 200000 },
        },
      ],
      meanAerodynamicChord: mac,
    };
    const parts = findPercentMacEnvelopeParts(waisted, mac, 6000);
    expect(findPercentMacEnvelopes(profile)).toEqual([
      { category: 'normal', envelopeIndex: 0, points: parts[0] },
      { category: 'normal', envelopeIndex: 0, points: parts[1] },
      { category: 'utility', envelopeIndex: 1, points: [] },
    ]);
  });
});
