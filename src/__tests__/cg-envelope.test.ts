import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  type CgMomentLimits,
  type EnvelopePolygonPoint,
  type MomentEnvelopeCorner,
  checkCgEnvelope,
  checkCgEnvelopes,
  convertMomentLimitsToArms,
  findCgLimits,
  findCgMargins,
  findEnvelopeMaxWeight,
  findEnvelopePolygon,
  findEnvelopePolygonParts,
  findEnvelopePolygons,
  findEnvelopeStatus,
  findMomentEnvelope,
  findMomentEnvelopeParts,
  findMomentEnvelopes,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 5-1 (p. 5-2): CG range (+40.9) to (+46.0) at 3,100 lb,
// (+33.0) to (+46.0) at 2,250 lb or less, straight line variation between.
const fig51: CgEnvelope = {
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

// FAA-H-8083-1B, Fig. 2-15, p. 2-8: Cirrus SR20 CG range, S/N 1148 through
// 1877 and 1879 through 1885, and S/N 1005 through 1147 with SB 20-01-00.
// The lines have points at different weights.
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

// Hand-worked, with limits that interpolate to exact binary numbers.
const exact: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 1500, arm: 80 },
    { weight: 2400, arm: 89 },
  ],
  aftLimits: [
    { weight: 1500, arm: 92.5 },
    { weight: 2400, arm: 92.5 },
  ],
};

describe('findEnvelopeMaxWeight', () => {
  it('is the top weight when both lines reach it', () => {
    expect(findEnvelopeMaxWeight(sr20)).toBe(3000);
  });

  it('is the lower top when the lines end at different weights', () => {
    const envelope = {
      ...sr20,
      aftLimits: sr20.aftLimits.filter(({ weight }) => weight < 3000),
    };
    expect(findEnvelopeMaxWeight(envelope)).toBe(2900);
  });
});

describe('findCgLimits', () => {
  it('interpolates each line between its neighbouring points', () => {
    const limits = findCgLimits(sr20, 2800);
    expect(limits?.forwardArm).toBeCloseTo(141.0 + (3.1 * 106) / 306, 10);
    expect(limits?.aftArm).toBeCloseTo(147.4 + (0.7 * 230) / 330, 10);
  });

  it('interpolates between points the other line doesn’t have', () => {
    const limits = findCgLimits(sr20, 2402);
    expect(limits?.forwardArm).toBeCloseTo(139.85, 10);
    expect(limits?.aftArm).toBeCloseTo(144.6 + (2.8 * 292) / 460, 10);
  });

  it('gives each point’s own arm at its weight', () => {
    expect(findCgLimits(sr20, 2694)?.forwardArm).toBe(141.0);
    expect(findCgLimits(sr20, 2570)?.aftArm).toBe(147.4);
    expect(findCgLimits(sr20, 3000)).toEqual({
      forwardArm: 144.1,
      aftArm: 148.0,
    });
  });

  it('reads points in any order', () => {
    const shuffled: CgEnvelope = {
      ...sr20,
      forwardLimits: [...sr20.forwardLimits].reverse(),
      // By arm, so 3,000 lb comes before 2,900 lb.
      aftLimits: [...sr20.aftLimits].sort((a, b) => a.arm - b.arm),
    };
    for (const weight of [2110, 2402, 2694, 2800, 2950, 3000]) {
      expect(findCgLimits(shuffled, weight)).toEqual(
        findCgLimits(sr20, weight),
      );
    }
  });

  it('holds the lowest point’s arms below it ("2,250 lb or less")', () => {
    expect(findCgLimits(fig51, 2250)).toEqual({ forwardArm: 33, aftArm: 46 });
    expect(findCgLimits(fig51, 1874)).toEqual({ forwardArm: 33, aftArm: 46 });
  });

  it('has no limits above the envelope’s maximum weight', () => {
    expect(findCgLimits(fig51, 3100.1)).toBeUndefined();
  });

  it('works with one point on a line', () => {
    const envelope: CgEnvelope = {
      category: 'normal',
      forwardLimits: [{ weight: 1000, arm: -20 }],
      aftLimits: [{ weight: 1000, arm: 15 }],
    };
    expect(findCgLimits(envelope, 800)).toEqual({
      forwardArm: -20,
      aftArm: 15,
    });
    expect(findCgLimits(envelope, 1001)).toBeUndefined();
  });
});

describe('findEnvelopeStatus', () => {
  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3): 3,027 lb and 131,806.2 lb-in. The text
  // finds it inside the envelope (p. 5-2).
  it('finds FAA Fig. 5-3’s loading within Fig. 5-1’s envelope', () => {
    expect(findEnvelopeStatus(fig51, 3027, 131806.2 / 3027)).toBe('within');
  });

  it('finds a CG forward of the forward limit', () => {
    expect(findEnvelopeStatus(fig51, 3027, 40)).toBe('forwardOfLimit');
  });

  it('finds a CG aft of the aft limit', () => {
    expect(findEnvelopeStatus(fig51, 3027, 46.01)).toBe('aftOfLimit');
  });

  it('finds a weight above the envelope', () => {
    expect(findEnvelopeStatus(fig51, 3101, 43)).toBe('aboveEnvelope');
  });

  // Every comparison with NaN is false, so these would otherwise be within.
  it.each([
    ['a NaN CG arm', 3027, Number.NaN, 'CG arm NaN is not a finite number'],
    [
      'an infinite CG arm',
      3027,
      Number.POSITIVE_INFINITY,
      'CG arm Infinity is not a finite number',
    ],
    ['a NaN weight', Number.NaN, 43, 'Weight NaN is not a finite number'],
    ['a negative weight', -100, 43, 'Weight -100 is not zero or more'],
  ] as const)('throws a RangeError for %s', (_, weight, arm, message) => {
    expect(() => findEnvelopeStatus(fig51, weight, arm)).toThrow(
      new RangeError(message),
    );
    expect(() => checkCgEnvelope(fig51, weight, arm)).toThrow(
      new RangeError(message),
    );
  });

  describe('a loading exactly on a limit is within', () => {
    it('on a forward point', () => {
      expect(findEnvelopeStatus(sr20, 2694, 141.0)).toBe('within');
      expect(findEnvelopeStatus(sr20, 2694, 140.99)).toBe('forwardOfLimit');
    });

    it('on an aft point', () => {
      expect(findEnvelopeStatus(sr20, 2900, 148.1)).toBe('within');
      expect(findEnvelopeStatus(sr20, 2900, 148.11)).toBe('aftOfLimit');
    });

    it('between points', () => {
      expect(findEnvelopeStatus(exact, 1950, 84.5)).toBe('within');
      expect(findEnvelopeStatus(exact, 1950, 84.25)).toBe('forwardOfLimit');
      expect(findEnvelopeStatus(exact, 1950, 92.5)).toBe('within');
    });

    it('at the maximum weight', () => {
      expect(findEnvelopeStatus(exact, 2400, 89)).toBe('within');
      expect(findEnvelopeStatus(exact, 2400.5, 89)).toBe('aboveEnvelope');
    });
  });
});

describe('findCgMargins', () => {
  // FAA-H-8083-1B, p. 7-8: at 1,876 lb "the CG is at +32.2, a distance of 0.8
  // inch out of limit" against a forward limit of +33. Fig. 5-1 holds +33.0
  // below 2,250 lb.
  it('finds FAA p. 7-8’s CG 0.8 in forward of the limit', () => {
    const margins = findCgMargins(fig51, 1876, 32.2);
    expect(margins?.forward).toBeCloseTo(-0.8, 10);
    expect(margins?.aft).toBeCloseTo(13.8, 10);
  });

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3): 3,027 lb at +43.54, inside Fig. 5-1's
  // envelope. The forward limit there is 33.0 + 7.9 × 777 / 850.
  it('finds FAA Fig. 5-3’s margins inside Fig. 5-1’s envelope', () => {
    const arm = 131806.2 / 3027;
    const margins = findCgMargins(fig51, 3027, arm);
    expect(margins?.forward).toBeCloseTo(arm - (33 + (7.9 * 777) / 850), 10);
    expect(margins?.forward).toBeCloseTo(3.32, 2);
    expect(margins?.aft).toBeCloseTo(46 - arm, 10);
    expect(margins?.aft).toBeCloseTo(2.46, 2);
  });

  it('is positive inside, negative outside and zero on a limit', () => {
    expect(findCgMargins(exact, 1950, 84.5)).toEqual({ forward: 0, aft: 8 });
    expect(findCgMargins(exact, 1950, 84.25)).toEqual({
      forward: -0.25,
      aft: 8.25,
    });
    expect(findCgMargins(exact, 2400, 93)).toEqual({ forward: 4, aft: -0.5 });
    expect(findEnvelopeStatus(exact, 1950, 84.5)).toBe('within');
  });

  it('has no margins above the envelope’s maximum weight', () => {
    expect(findCgMargins(fig51, 3100.1, 43)).toBeUndefined();
  });
});

describe('checkCgEnvelope', () => {
  it('gives the status, the weight margin to the top and the CG margins', () => {
    expect(checkCgEnvelope(exact, 1950, 84.25)).toEqual({
      category: 'normal',
      status: 'forwardOfLimit',
      weightMargin: 450,
      cgMargins: { forward: -0.25, aft: 8.25 },
    });
  });

  it('gives a weight margin of zero at the top', () => {
    expect(checkCgEnvelope(exact, 2400, 89)).toEqual({
      category: 'normal',
      status: 'within',
      weightMargin: 0,
      cgMargins: { forward: 0, aft: 3.5 },
    });
  });
});

describe('checkCgEnvelopes', () => {
  // Fig. 5-1's aircraft, with a utility envelope of our own.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1874,
    basicEmptyArm: 36.1,
    maxRampWeight: 3100,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 2950,
    stations: [],
    fuelTanks: [],
    cgEnvelopes: [
      fig51,
      {
        category: 'utility',
        forwardLimits: [{ weight: 2500, arm: 35 }],
        aftLimits: [{ weight: 2500, arm: 42 }],
      },
    ],
  };

  it('gives a status for each envelope, in profile order', () => {
    expect(checkCgEnvelopes(profile, 3027, 131806.2 / 3027)).toMatchObject([
      { category: 'normal', status: 'within' },
      { category: 'utility', status: 'aboveEnvelope' },
    ]);
    expect(checkCgEnvelopes(profile, 2400, 43)).toMatchObject([
      { category: 'normal', status: 'within' },
      { category: 'utility', status: 'aftOfLimit' },
    ]);
    expect(checkCgEnvelopes(profile, 2400, 38)).toMatchObject([
      { category: 'normal', status: 'within' },
      { category: 'utility', status: 'within' },
    ]);
  });

  it('gives each envelope’s margins', () => {
    const [normal, utility] = checkCgEnvelopes(profile, 2400, 43);
    expect(normal?.weightMargin).toBe(700);
    expect(normal?.cgMargins?.forward).toBeCloseTo(
      43 - (33 + (7.9 * 150) / 850),
      10,
    );
    expect(normal?.cgMargins?.aft).toBe(3);
    expect(utility).toEqual({
      category: 'utility',
      status: 'aftOfLimit',
      weightMargin: 100,
      cgMargins: { forward: 8, aft: -1 },
    });
  });

  it('gives a weight margin and no CG margins above an envelope', () => {
    expect(checkCgEnvelopes(profile, 3027, 43)[1]).toEqual({
      category: 'utility',
      status: 'aboveEnvelope',
      weightMargin: -527,
    });
  });
});

describe('findEnvelopePolygon', () => {
  it('draws single limits entered at maximum weight and BEW as a rectangle', () => {
    // Ours: forward 78.3 in, aft 108.5 in, 3,200 lb maximum, 1,785.2 lb basic
    // empty weight.
    const envelope: CgEnvelope = {
      category: 'normal',
      forwardLimits: [
        { weight: 3200, arm: 78.3 },
        { weight: 1785.2, arm: 78.3 },
      ],
      aftLimits: [
        { weight: 3200, arm: 108.5 },
        { weight: 1785.2, arm: 108.5 },
      ],
    };

    expect(findEnvelopePolygon(envelope)).toEqual([
      { weight: 1785.2, arm: 78.3 },
      { weight: 3200, arm: 78.3 },
      { weight: 3200, arm: 108.5 },
      { weight: 1785.2, arm: 108.5 },
    ]);
  });

  it('goes up the forward line, then down the aft line', () => {
    expect(findEnvelopePolygon(fig51)).toEqual([
      { weight: 2250, arm: 33 },
      { weight: 3100, arm: 40.9 },
      { weight: 3100, arm: 46 },
      { weight: 2250, arm: 46 },
    ]);
    expect(findEnvelopePolygon(sr20)).toEqual([
      { weight: 2110, arm: 138.7 },
      { weight: 2694, arm: 141.0 },
      { weight: 3000, arm: 144.1 },
      { weight: 3000, arm: 148.0 },
      { weight: 2900, arm: 148.1 },
      { weight: 2570, arm: 147.4 },
      { weight: 2110, arm: 144.6 },
    ]);
  });

  it('draws a bend in the forward line', () => {
    // Ours: forward 89 in at 2,400 lb and 81 in at 1,920 and 1,500 lb,
    // aft 92.5 in at 2,400 and 1,500 lb.
    const envelope: CgEnvelope = {
      category: 'normal',
      forwardLimits: [
        { weight: 2400, arm: 89 },
        { weight: 1920, arm: 81 },
        { weight: 1500, arm: 81 },
      ],
      aftLimits: [
        { weight: 2400, arm: 92.5 },
        { weight: 1500, arm: 92.5 },
      ],
    };

    expect(findEnvelopePolygon(envelope)).toEqual([
      { weight: 1500, arm: 81 },
      { weight: 1920, arm: 81 },
      { weight: 2400, arm: 89 },
      { weight: 2400, arm: 92.5 },
      { weight: 1500, arm: 92.5 },
    ]);
  });

  it('holds each line’s lowest arm down to a lower floor', () => {
    // Fig. 5-1's aircraft weighs 1,874 lb empty (FAA Fig. 5-3).
    expect(findEnvelopePolygon(fig51, 1874)).toEqual([
      { weight: 1874, arm: 33 },
      { weight: 2250, arm: 33 },
      { weight: 3100, arm: 40.9 },
      { weight: 3100, arm: 46 },
      { weight: 2250, arm: 46 },
      { weight: 1874, arm: 46 },
    ]);
  });

  it('never cuts the envelope at a floor above its lowest point', () => {
    expect(findEnvelopePolygon(fig51, 2500)).toEqual(
      findEnvelopePolygon(fig51),
    );
    expect(findEnvelopePolygon(fig51, 2250)).toEqual(
      findEnvelopePolygon(fig51),
    );
  });

  it('cuts the longer line at the envelope’s maximum weight', () => {
    const envelope: CgEnvelope = {
      ...exact,
      aftLimits: [
        { weight: 1500, arm: 92.5 },
        { weight: 2000, arm: 92.5 },
      ],
    };

    expect(findEnvelopePolygon(envelope)).toEqual([
      { weight: 1500, arm: 80 },
      { weight: 2000, arm: 85 },
      { weight: 2000, arm: 92.5 },
      { weight: 1500, arm: 92.5 },
    ]);
  });

  it('holds a line that starts higher down to the other line’s bottom', () => {
    const envelope: CgEnvelope = {
      ...exact,
      aftLimits: [
        { weight: 1800, arm: 92.5 },
        { weight: 2400, arm: 92.5 },
      ],
    };

    expect(findEnvelopePolygon(envelope)).toEqual([
      { weight: 1500, arm: 80 },
      { weight: 2400, arm: 89 },
      { weight: 2400, arm: 92.5 },
      { weight: 1800, arm: 92.5 },
      { weight: 1500, arm: 92.5 },
    ]);
  });

  it('draws one point per line as a line, or a rectangle with a floor', () => {
    const envelope: CgEnvelope = {
      category: 'normal',
      forwardLimits: [{ weight: 2400, arm: 89 }],
      aftLimits: [{ weight: 2400, arm: 92.5 }],
    };

    expect(findEnvelopePolygon(envelope)).toEqual([
      { weight: 2400, arm: 89 },
      { weight: 2400, arm: 92.5 },
    ]);
    expect(findEnvelopePolygon(envelope, 1500)).toEqual([
      { weight: 1500, arm: 89 },
      { weight: 2400, arm: 89 },
      { weight: 2400, arm: 92.5 },
      { weight: 1500, arm: 92.5 },
    ]);
  });

  it('puts every point on the limits the checks use', () => {
    for (const envelope of [fig51, sr20, exact]) {
      for (const { weight, arm } of findEnvelopePolygon(envelope, 1500)) {
        const limits = findCgLimits(envelope, weight);
        expect([limits?.forwardArm, limits?.aftArm]).toContain(arm);
      }
    }
  });

  it('rejects a negative or non-finite floor', () => {
    expect(() => findEnvelopePolygon(exact, -1)).toThrow(RangeError);
    expect(() => findEnvelopePolygon(exact, Number.NaN)).toThrow(RangeError);
    expect(() => findEnvelopePolygon(exact, Infinity)).toThrow(RangeError);
  });
});

describe('findEnvelopePolygons', () => {
  // Fig. 5-1's aircraft, with a utility envelope of our own.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1874,
    basicEmptyArm: 36.1,
    maxRampWeight: 3100,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 2950,
    stations: [],
    fuelTanks: [],
    cgEnvelopes: [
      fig51,
      {
        category: 'utility',
        forwardLimits: [{ weight: 2500, arm: 35 }],
        aftLimits: [{ weight: 2500, arm: 42 }],
      },
    ],
  };

  it('gives each envelope’s polygon down to basic empty weight, in profile order', () => {
    expect(findEnvelopePolygons(profile)).toEqual([
      {
        category: 'normal',
        envelopeIndex: 0,
        points: findEnvelopePolygon(fig51, 1874),
      },
      {
        category: 'utility',
        envelopeIndex: 1,
        points: [
          { weight: 1874, arm: 35 },
          { weight: 2500, arm: 35 },
          { weight: 2500, arm: 42 },
          { weight: 1874, arm: 42 },
        ],
      },
    ]);
  });
});

// FAA-H-8083-1B, Fig. 6-10 (p. 6-6): forward 110.6 and aft 117.5 at 3,900 lb,
// forward 106.6 and aft 117.5 at 3,250 lb or less.
const fig610: CgEnvelope = {
  category: 'normal',
  forwardLimits: [
    { weight: 3250, arm: 106.6 },
    { weight: 3900, arm: 110.6 },
  ],
  aftLimits: [
    { weight: 3250, arm: 117.5 },
    { weight: 3900, arm: 117.5 },
  ],
};

// The point at t on the edge from one corner to the next: a quadratic Bézier
// through the corner's control, or a straight line without one.
function findEdgePoint(
  from: MomentEnvelopeCorner,
  to: MomentEnvelopeCorner,
  t: number,
): { weight: number; moment: number } {
  const control = to.control ?? {
    weight: (from.weight + to.weight) / 2,
    moment: (from.moment + to.moment) / 2,
  };
  const along = (a: number, c: number, b: number): number =>
    (1 - t) ** 2 * a + 2 * t * (1 - t) * c + t ** 2 * b;
  return {
    weight: along(from.weight, control.weight, to.weight),
    moment: along(from.moment, control.moment, to.moment),
  };
}

describe('findMomentEnvelope', () => {
  it('gives FAA Fig. 6-10’s envelope as weight and moment', () => {
    const points = findMomentEnvelope(fig610);

    expect(points).toEqual([
      { weight: 3250, moment: 3250 * 106.6 },
      {
        weight: 3900,
        moment: 3900 * 110.6,
        control: { weight: 3575, moment: (3250 * 110.6 + 3900 * 106.6) / 2 },
      },
      { weight: 3900, moment: 3900 * 117.5 },
      { weight: 3250, moment: 3250 * 117.5 },
    ]);
    expect(points[0]?.moment).toBeCloseTo(346450, 8);
    expect(points[1]?.moment).toBeCloseTo(431340, 8);
    expect(points[1]?.control?.moment).toBeCloseTo(387595, 8);
    expect(points[2]?.moment).toBeCloseTo(458250, 8);
    expect(points[3]?.moment).toBeCloseTo(381875, 8);
  });

  it('curves Fig. 6-10’s forward edge through the limit, not the chord', () => {
    const [from, to] = findMomentEnvelope(fig610);
    if (from === undefined || to === undefined) {
      throw new Error('missing corners');
    }
    const middle = findEdgePoint(from, to, 0.5);

    // At 3,575 lb the forward limit is 108.6, so the moment is 388,245. A
    // straight chord would put it at 388,895.
    expect(middle.weight).toBe(3575);
    expect(middle.moment).toBeCloseTo(388245, 8);
  });

  it('holds Fig. 6-10’s lines down to a floor', () => {
    // The chart's weight axis starts at 2,400 lb.
    expect(findMomentEnvelope(fig610, 2400)).toEqual([
      { weight: 2400, moment: 2400 * 106.6 },
      { weight: 3250, moment: 3250 * 106.6 },
      {
        weight: 3900,
        moment: 3900 * 110.6,
        control: { weight: 3575, moment: (3250 * 110.6 + 3900 * 106.6) / 2 },
      },
      { weight: 3900, moment: 3900 * 117.5 },
      { weight: 3250, moment: 3250 * 117.5 },
      { weight: 2400, moment: 2400 * 117.5 },
    ]);
  });

  it('gives Fig. 5-1’s envelope down to its basic empty weight', () => {
    const points = findMomentEnvelope(fig51, 1874);

    expect(points.map(({ weight }) => weight)).toEqual([
      1874, 2250, 3100, 3100, 2250, 1874,
    ]);
    const moments = [61842, 74250, 126790, 142600, 103500, 86204];
    points.forEach(({ moment }, index) => {
      expect(moment).toBeCloseTo(moments[index] ?? Number.NaN, 8);
    });
    expect(points[2]?.control?.weight).toBe(2675);
    expect(points[2]?.control?.moment).toBeCloseTo(97162.5, 8);
    expect(points.filter(({ control }) => control !== undefined)).toHaveLength(
      1,
    );
  });

  it('puts every edge on the limits the checks use', () => {
    for (const envelope of [fig51, fig610, sr20, exact]) {
      const points = findMomentEnvelope(envelope, 1500);
      const edges = points.map((to, index) => ({
        from: points.at(index - 1),
        to,
      }));

      for (const { from, to } of edges) {
        if (from === undefined || from.weight === to.weight) {
          continue;
        }
        for (let step = 0; step <= 10; step += 1) {
          const { weight, moment } = findEdgePoint(from, to, step / 10);
          const limits = findCgLimits(envelope, weight);
          if (limits === undefined) {
            throw new Error(`no limits at ${weight}`);
          }
          const isForward = to.weight > from.weight;
          const arm = isForward ? limits.forwardArm : limits.aftArm;
          expect(moment).toBeCloseTo(weight * arm, 6);
        }
      }
    }
  });

  it('draws constant-arm envelopes with straight edges only', () => {
    // Ours: forward 78.3 in, aft 108.5 in, 3,200 lb maximum, 1,785.2 lb basic
    // empty weight.
    const envelope: CgEnvelope = {
      category: 'normal',
      forwardLimits: [{ weight: 3200, arm: 78.3 }],
      aftLimits: [{ weight: 3200, arm: 108.5 }],
    };

    expect(findMomentEnvelope(envelope, 1785.2)).toEqual([
      { weight: 1785.2, moment: 1785.2 * 78.3 },
      { weight: 3200, moment: 3200 * 78.3 },
      { weight: 3200, moment: 3200 * 108.5 },
      { weight: 1785.2, moment: 1785.2 * 108.5 },
    ]);
  });

  it('curves an edge cut at the envelope’s maximum weight', () => {
    const envelope: CgEnvelope = {
      ...exact,
      aftLimits: [
        { weight: 1500, arm: 92.5 },
        { weight: 2000, arm: 92.5 },
      ],
    };

    expect(findMomentEnvelope(envelope)).toEqual([
      { weight: 1500, moment: 120000 },
      {
        weight: 2000,
        moment: 170000,
        control: { weight: 1750, moment: 143750 },
      },
      { weight: 2000, moment: 185000 },
      { weight: 1500, moment: 138750 },
    ]);
  });

  it('rejects a negative or non-finite floor', () => {
    expect(() => findMomentEnvelope(exact, -1)).toThrow(RangeError);
    expect(() => findMomentEnvelope(exact, Number.NaN)).toThrow(RangeError);
  });

  it('gives Fig. 5-1’s envelope in moment/1,000, as Figs. 5-7 and 5-8 do', () => {
    const points = findMomentEnvelope(fig51, 1874, 1000);

    expect(points.map(({ weight }) => weight)).toEqual([
      1874, 2250, 3100, 3100, 2250, 1874,
    ]);
    const moments = [61.842, 74.25, 126.79, 142.6, 103.5, 86.204];
    points.forEach(({ moment }, index) => {
      expect(moment).toBeCloseTo(moments[index] ?? Number.NaN, 10);
    });
    expect(points[2]?.control?.weight).toBe(2675);
    expect(points[2]?.control?.moment).toBeCloseTo(97.1625, 10);

    // Fig. 5-7's loading, 3,027 lb at 131.8, lies between the edges there:
    // the forward limit is 33.0 + 7.9 × 777 ÷ 850 and the aft limit 46.0.
    const forward = (3027 * (33 + (7.9 * 777) / 850)) / 1000;
    expect(131.8).toBeGreaterThan(forward);
    expect(131.8).toBeLessThan((3027 * 46) / 1000);
  });

  it('gives Fig. 6-10’s envelope in moment/100, around Fig. 6-6’s loadings', () => {
    const points = findMomentEnvelope(fig610, undefined, 100);
    const moments = [3464.5, 4313.4, 4582.5, 3818.75];
    points.forEach(({ moment }, index) => {
      expect(moment).toBeCloseTo(moments[index] ?? Number.NaN, 10);
    });

    // Takeoff 3,781 lb at 4,296 and landing 3,571 lb at 4,050 (p. 6-3).
    for (const [weight, momentIndex] of [
      [3781, 4296],
      [3571, 4050],
    ] as const) {
      const limits = findCgLimits(fig610, weight);
      if (limits === undefined) {
        throw new Error(`no limits at ${weight}`);
      }
      expect(momentIndex).toBeGreaterThan((weight * limits.forwardArm) / 100);
      expect(momentIndex).toBeLessThan((weight * limits.aftArm) / 100);
    }
  });

  it.each([100, 1000] as const)(
    'divides every corner and control point by %s',
    (factor) => {
      for (const envelope of [fig51, fig610, sr20, exact]) {
        const full = findMomentEnvelope(envelope, 1500);
        const divided = findMomentEnvelope(envelope, 1500, factor);

        expect(divided).toEqual(
          full.map(({ weight, moment, control }) => ({
            weight,
            moment: moment / factor,
            ...(control === undefined
              ? {}
              : {
                  control: {
                    weight: control.weight,
                    moment: control.moment / factor,
                  },
                }),
          })),
        );
      }
    },
  );

  it('gives full moments with a factor of 1', () => {
    expect(findMomentEnvelope(sr20, 1500, 1)).toEqual(
      findMomentEnvelope(sr20, 1500),
    );
  });

  it('keeps a moment-mode envelope straight when divided', () => {
    const envelope = convertMomentLimitsToArms(fig610Moments(100));

    expect(
      findMomentEnvelope(envelope, undefined, 100).every(
        ({ control }) => control === undefined,
      ),
    ).toBe(true);
  });
});

describe('findMomentEnvelopes', () => {
  // Fig. 5-1's aircraft, with a utility envelope of our own.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1874,
    basicEmptyArm: 36.1,
    maxRampWeight: 3100,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 2950,
    stations: [],
    fuelTanks: [],
    cgEnvelopes: [
      fig51,
      {
        category: 'utility',
        forwardLimits: [{ weight: 2500, arm: 35 }],
        aftLimits: [{ weight: 2500, arm: 42 }],
      },
    ],
  };

  it('gives each envelope’s moment envelope down to basic empty weight, in profile order', () => {
    expect(findMomentEnvelopes(profile)).toEqual([
      {
        category: 'normal',
        envelopeIndex: 0,
        points: findMomentEnvelope(fig51, 1874),
      },
      {
        category: 'utility',
        envelopeIndex: 1,
        points: [
          { weight: 1874, moment: 1874 * 35 },
          { weight: 2500, moment: 2500 * 35 },
          { weight: 2500, moment: 2500 * 42 },
          { weight: 1874, moment: 1874 * 42 },
        ],
      },
    ]);
  });

  it('divides every envelope by the reduction factor', () => {
    expect(findMomentEnvelopes(profile, 1000)).toEqual([
      {
        category: 'normal',
        envelopeIndex: 0,
        points: findMomentEnvelope(fig51, 1874, 1000),
      },
      {
        category: 'utility',
        envelopeIndex: 1,
        points: findMomentEnvelope(profile.cgEnvelopes[1] ?? fig51, 1874, 1000),
      },
    ]);
  });
});

describe('convertMomentLimitsToArms', () => {
  // Ours: 88.2 (moment/1,000) at 2,300 lb is 38.35 in.
  it('converts a point with a reduction factor', () => {
    expect(
      convertMomentLimitsToArms({
        category: 'normal',
        reductionFactor: 1000,
        forwardLimits: [{ weight: 2300, moment: 88.2 }],
        aftLimits: [{ weight: 2300, moment: 108.1 }],
      }),
    ).toEqual({
      category: 'normal',
      forwardLimits: [{ weight: 2300, arm: (88.2 * 1000) / 2300 }],
      aftLimits: [{ weight: 2300, arm: 47 }],
      interpolation: 'moment',
    });
    expect((88.2 * 1000) / 2300).toBeCloseTo(38.35, 2);
  });

  it('gives the same arms from full moments and from moments ÷ 100', () => {
    const full = convertMomentLimitsToArms(fig610Moments(1));
    const divided = convertMomentLimitsToArms(fig610Moments(100));

    expect(full.forwardLimits).toEqual([
      { weight: 3250, arm: 106.6 },
      { weight: 3900, arm: 110.6 },
    ]);
    expect(full.aftLimits).toEqual([
      { weight: 3250, arm: 117.5 },
      { weight: 3900, arm: 117.5 },
    ]);
    const lines = [
      [divided.forwardLimits, full.forwardLimits],
      [divided.aftLimits, full.aftLimits],
    ] as const;
    for (const [dividedLine, fullLine] of lines) {
      for (const [index, point] of dividedLine.entries()) {
        expect(point.weight).toBe(fullLine[index]?.weight);
        expect(point.arm).toBeCloseTo(fullLine[index]?.arm ?? 0, 12);
      }
    }
  });

  it('gives a negative arm for a negative moment', () => {
    const envelope = convertMomentLimitsToArms({
      category: 'normal',
      forwardLimits: [{ weight: 2000, moment: -4000 }],
      aftLimits: [{ weight: 2000, moment: 8000 }],
    });

    expect(envelope.forwardLimits).toEqual([{ weight: 2000, arm: -2 }]);
    expect(envelope.aftLimits).toEqual([{ weight: 2000, arm: 4 }]);
  });
});

// Fig. 6-10's corners as weight and moment: our own moment limits, since no
// source prints a table of them. 106.6 × 3,250 = 346,450; 110.6 × 3,900 =
// 431,340; 117.5 × 3,250 = 381,875; 117.5 × 3,900 = 458,250.
function fig610Moments(reductionFactor: 1 | 100): CgMomentLimits {
  return {
    category: 'normal',
    reductionFactor,
    forwardLimits: [
      { weight: 3250, moment: 346450 / reductionFactor },
      { weight: 3900, moment: 431340 / reductionFactor },
    ],
    aftLimits: [
      { weight: 3250, moment: 381875 / reductionFactor },
      { weight: 3900, moment: 458250 / reductionFactor },
    ],
  };
}

describe('an envelope straight in moment', () => {
  const envelope = convertMomentLimitsToArms(fig610Moments(100));
  const asArms: CgEnvelope = { ...envelope, interpolation: 'arm' };

  // (346,450 + 431,340) ÷ 2 ÷ 3,575 = 108.7818…, where the arm line gives 108.6.
  it('reads its limits straight in moment', () => {
    expect(findCgLimits(envelope, 3575)).toEqual({
      forwardArm: 777790 / 2 / 3575,
      aftArm: 117.5,
    });
    expect(findCgLimits(asArms, 3575)?.forwardArm).toBeCloseTo(108.6, 12);
    expect(findEnvelopeStatus(envelope, 3575, 108.7)).toBe('forwardOfLimit');
    expect(findEnvelopeStatus(asArms, 3575, 108.7)).toBe('within');
  });

  it('puts every limit on the straight moment line between its points', () => {
    for (let weight = 3250; weight <= 3900; weight += 13) {
      const limits = findCgLimits(envelope, weight);
      const fraction = (weight - 3250) / 650;
      expect((limits?.forwardArm ?? 0) * weight).toBeCloseTo(
        346450 + (431340 - 346450) * fraction,
        6,
      );
      expect((limits?.aftArm ?? 0) * weight).toBeCloseTo(117.5 * weight, 6);
    }
  });

  it('gives each point its own arm and holds the lowest below it', () => {
    const [low, high] = envelope.forwardLimits;
    const [aftLow, aftHigh] = envelope.aftLimits;

    expect(findCgLimits(envelope, 3250)).toEqual({
      forwardArm: low?.arm,
      aftArm: aftLow?.arm,
    });
    expect(findCgLimits(envelope, 3900)).toEqual({
      forwardArm: high?.arm,
      aftArm: aftHigh?.arm,
    });
    expect(findCgLimits(envelope, 2400)).toEqual({
      forwardArm: low?.arm,
      aftArm: aftLow?.arm,
    });
    expect(findCgLimits(envelope, 3901)).toBeUndefined();
  });

  // FAA Fig. 6-6 (p. 6-4): takeoff 3,781 lb and 4,296 (moment ÷ 100), landing
  // 3,571 lb and 4,050.
  it('checks Fig. 6-6’s takeoff and landing', () => {
    const takeoff = checkCgEnvelope(envelope, 3781, 429600 / 3781);
    expect(takeoff.status).toBe('within');
    expect(takeoff.weightMargin).toBe(119);
    expect(takeoff.cgMargins?.forward).toBeCloseTo(3.650198, 6);
    expect(takeoff.cgMargins?.aft).toBeCloseTo(3.879265, 6);
    expect(
      checkCgEnvelope(asArms, 3781, 429600 / 3781).cgMargins?.forward,
    ).toBeCloseTo(3.753043, 6);

    const landing = checkCgEnvelope(envelope, 3571, 405000 / 3571);
    expect(landing.status).toBe('within');
    expect(landing.cgMargins?.forward).toBeCloseTo(4.656231, 6);
    expect(landing.cgMargins?.aft).toBeCloseTo(4.08639, 6);
    expect(
      checkCgEnvelope(asArms, 3571, 405000 / 3571).cgMargins?.forward,
    ).toBeCloseTo(4.838225, 6);
  });

  it('agrees with arm lines when every line is a constant arm', () => {
    // Ours: forward 78.3 in, aft 108.5 in, 3,200 lb maximum.
    const rectangle: CgEnvelope = {
      category: 'normal',
      forwardLimits: [
        { weight: 1500, arm: 78.3 },
        { weight: 3200, arm: 78.3 },
      ],
      aftLimits: [
        { weight: 1500, arm: 108.5 },
        { weight: 3200, arm: 108.5 },
      ],
    };
    const inMoment: CgEnvelope = { ...rectangle, interpolation: 'moment' };

    for (const weight of [1000, 1500, 2345.6, 3200, 3300]) {
      expect(findCgLimits(inMoment, weight)).toEqual(
        findCgLimits(rectangle, weight),
      );
      expect(checkCgEnvelope(inMoment, weight, 90)).toEqual(
        checkCgEnvelope(rectangle, weight, 90),
      );
    }
    expect(findEnvelopePolygon(inMoment, 1200)).toEqual(
      findEnvelopePolygon(rectangle, 1200),
    );
    expect(findMomentEnvelope(inMoment, 1200)).toEqual(
      findMomentEnvelope(rectangle, 1200),
    );
  });
});

// The point at t on a polygon edge: a quadratic Bézier through the corner's
// control, or a straight line without one.
function findPolygonEdgePoint(
  from: EnvelopePolygonPoint,
  to: EnvelopePolygonPoint,
  t: number,
): { weight: number; arm: number } {
  const control = to.control ?? {
    weight: (from.weight + to.weight) / 2,
    arm: (from.arm + to.arm) / 2,
  };
  const along = (a: number, c: number, b: number): number =>
    (1 - t) ** 2 * a + 2 * t * (1 - t) * c + t ** 2 * b;
  return {
    weight: along(from.weight, control.weight, to.weight),
    arm: along(from.arm, control.arm, to.arm),
  };
}

describe('findEnvelopePolygon of an envelope straight in moment', () => {
  const envelope = convertMomentLimitsToArms(fig610Moments(1));

  it('curves each sloping edge', () => {
    expect(findEnvelopePolygon(envelope, 2400)).toEqual([
      { weight: 2400, arm: 106.6 },
      { weight: 3250, arm: 106.6 },
      {
        weight: 3900,
        arm: 110.6,
        control: {
          weight: (2 * 3250 * 3900) / 7150,
          arm: (3250 * 106.6 + 3900 * 110.6) / 7150,
        },
      },
      { weight: 3900, arm: 117.5 },
      { weight: 3250, arm: 117.5 },
      { weight: 2400, arm: 117.5 },
    ]);
  });

  it.each([
    ['Fig. 6-10’s forward edge', envelope, 0.001],
    [
      'a wide edge from 81 in at 1,500 lb to 89 in at 2,400 lb',
      convertMomentLimitsToArms({
        category: 'normal',
        forwardLimits: [
          { weight: 1500, moment: 1500 * 81 },
          { weight: 2400, moment: 2400 * 89 },
        ],
        aftLimits: [{ weight: 2400, moment: 2400 * 92.5 }],
      }),
      0.02,
    ],
  ])('draws %s close to the limit', (_name, limits, tolerance) => {
    const points = findEnvelopePolygon(limits);
    const index = points.findIndex(({ control }) => control !== undefined);
    const from = points[index - 1];
    const to = points[index];
    if (from === undefined || to === undefined) {
      throw new Error('no curved edge');
    }

    for (let step = 0; step <= 10; step += 1) {
      const { weight, arm } = findPolygonEdgePoint(from, to, step / 10);
      const forwardArm = findCgLimits(limits, weight)?.forwardArm ?? 0;
      expect(Math.abs(arm - forwardArm)).toBeLessThan(tolerance);
    }
  });

  it('gives a moment envelope with straight edges only', () => {
    expect(findMomentEnvelope(envelope, 2400)).toEqual([
      { weight: 2400, moment: 2400 * 106.6 },
      { weight: 3250, moment: 3250 * 106.6 },
      { weight: 3900, moment: 3900 * 110.6 },
      { weight: 3900, moment: 3900 * 117.5 },
      { weight: 3250, moment: 3250 * 117.5 },
      { weight: 2400, moment: 2400 * 117.5 },
    ]);
  });
});

describe('curtailed envelopes', () => {
  // Fig. 5-1's limits curtailed by 2,000 lb-in forward and 3,000 lb-in aft.
  const curtailed: CgEnvelope = {
    ...fig51,
    curtailment: { forwardMoment: 2000, aftMoment: 3000 },
  };
  const limitsAt = (weight: number) => {
    const limits = findCgLimits(curtailed, weight);
    if (limits === undefined) {
      throw new RangeError(`No limits at ${weight}`);
    }
    return limits;
  };

  it('narrows each limit by its moment over the weight, below the lowest point too', () => {
    expect(findCgLimits(curtailed, 3100)).toEqual({
      forwardArm: 40.9 + 2000 / 3100,
      aftArm: 46.0 - 3000 / 3100,
    });
    expect(findCgLimits(curtailed, 2000)).toEqual({
      forwardArm: 33.0 + 2000 / 2000,
      aftArm: 46.0 - 3000 / 2000,
    });
    expect(findEnvelopeMaxWeight(curtailed)).toBe(3100);
  });

  it('puts the polygon corners on the curtailed limits', () => {
    const polygon = findEnvelopePolygon(curtailed, 2000);
    expect(polygon.map(({ weight, arm }) => ({ weight, arm }))).toEqual([
      { weight: 2000, arm: limitsAt(2000).forwardArm },
      { weight: 2250, arm: limitsAt(2250).forwardArm },
      { weight: 3100, arm: limitsAt(3100).forwardArm },
      { weight: 3100, arm: limitsAt(3100).aftArm },
      { weight: 2250, arm: limitsAt(2250).aftArm },
      { weight: 2000, arm: limitsAt(2000).aftArm },
    ]);
  });

  // Each curved edge's control point is where the limit's tangents at its
  // two corners meet, so the curve meets the limit there with its slope and
  // stays close to it between.
  it('draws curved edges that follow the curtailed limits', () => {
    const polygon = findEnvelopePolygon(curtailed, 2000);
    const edges: [number, 'forwardArm' | 'aftArm'][] = [
      [1, 'forwardArm'],
      [2, 'forwardArm'],
      [4, 'aftArm'],
      [5, 'aftArm'],
    ];
    for (const [index, side] of edges) {
      const corner = polygon[index];
      const previous = polygon[index - 1];
      const control = corner?.control;
      if (corner === undefined || previous === undefined || !control) {
        throw new RangeError(`Edge ${index} has no control point`);
      }
      const low = Math.min(previous.weight, corner.weight);
      const high = Math.max(previous.weight, corner.weight);
      const step = 1e-6;
      const slopeAt = (weight: number, inward: number) =>
        (limitsAt(weight + inward * step)[side] - limitsAt(weight)[side]) /
        (inward * step);
      expect(
        (control.arm - previous.arm) / (control.weight - previous.weight),
      ).toBeCloseTo(
        slopeAt(previous.weight, previous.weight === low ? 1 : -1),
        4,
      );
      expect(
        (corner.arm - control.arm) / (corner.weight - control.weight),
      ).toBeCloseTo(slopeAt(corner.weight, corner.weight === low ? 1 : -1), 4);

      const midWeight =
        0.25 * previous.weight + 0.5 * control.weight + 0.25 * corner.weight;
      const midArm =
        0.25 * previous.arm + 0.5 * control.arm + 0.25 * corner.arm;
      expect(midWeight).toBeGreaterThan(low);
      expect(midWeight).toBeLessThan(high);
      expect(Math.abs(midArm - limitsAt(midWeight)[side])).toBeLessThan(0.01);
    }
    expect(polygon[0]?.control).toBeUndefined();
    expect(polygon[3]?.control).toBeUndefined();
  });

  // A constant arm plus a moment over the weight is straight in moment, so
  // its control point is the one a line straight in moment gets.
  it('draws a curtailed constant arm as a line straight in moment', () => {
    const [, , , top, middle] = findEnvelopePolygon(curtailed, 2000);
    const weightSum = (top?.weight ?? 0) + (middle?.weight ?? 0);
    expect(middle?.control?.weight).toBeCloseTo(
      (2 * (top?.weight ?? 0) * (middle?.weight ?? 0)) / weightSum,
      9,
    );
    expect(middle?.control?.arm).toBeCloseTo(
      ((top?.weight ?? 0) * (top?.arm ?? 0) +
        (middle?.weight ?? 0) * (middle?.arm ?? 0)) /
        weightSum,
      9,
    );
  });

  it('draws a curtailed envelope straight in moment with straight moment edges', () => {
    const inMoment: CgEnvelope = { ...curtailed, interpolation: 'moment' };
    const polygon = findEnvelopePolygon(inMoment, 2000);
    const [, corner] = polygon;
    const previous = polygon[0];
    const weightSum = (previous?.weight ?? 0) + (corner?.weight ?? 0);

    expect(corner?.arm).toBe(findCgLimits(inMoment, 2250)?.forwardArm);
    expect(corner?.control).toEqual({
      weight: (2 * (previous?.weight ?? 0) * (corner?.weight ?? 0)) / weightSum,
      arm:
        ((previous?.weight ?? 0) * (previous?.arm ?? 0) +
          (corner?.weight ?? 0) * (corner?.arm ?? 0)) /
        weightSum,
    });
    expect(
      findMomentEnvelope(inMoment, 2000).some(
        (point) => point.control !== undefined,
      ),
    ).toBe(false);
  });

  // The forward line's moments rise by 2,000 and the aft line's fall by
  // 3,000; the sloping edge's control point moves with them, and the curve
  // still meets the limit exactly halfway.
  it('moves the moment envelope by the curtailment', () => {
    const moments = findMomentEnvelope(curtailed, 2000);
    expect(moments).toEqual([
      { weight: 2000, moment: 2000 * 33.0 + 2000 },
      { weight: 2250, moment: 2250 * 33.0 + 2000 },
      {
        weight: 3100,
        moment: 3100 * 40.9 + 2000,
        control: {
          weight: 2675,
          moment: (2250 * 40.9 + 3100 * 33.0) / 2 + 2000,
        },
      },
      { weight: 3100, moment: 3100 * 46.0 - 3000 },
      { weight: 2250, moment: 2250 * 46.0 - 3000 },
      { weight: 2000, moment: 2000 * 46.0 - 3000 },
    ]);

    const [, start, end] = moments;
    const midMoment =
      0.25 * (start?.moment ?? 0) +
      0.5 * (end?.control?.moment ?? 0) +
      0.25 * (end?.moment ?? 0);
    expect(midMoment).toBeCloseTo(2675 * limitsAt(2675).forwardArm, 9);
  });

  it('leaves an envelope with no curtailment as it was', () => {
    const zero: CgEnvelope = {
      ...fig51,
      curtailment: { forwardMoment: 0, aftMoment: 0 },
    };
    expect(findCgLimits(zero, 2675)).toEqual(findCgLimits(fig51, 2675));
    expect(findEnvelopePolygon(zero, 2000)).toEqual(
      findEnvelopePolygon(fig51, 2000),
    );
    expect(findMomentEnvelope(zero, 2000, 1000)).toEqual(
      findMomentEnvelope(fig51, 2000, 1000),
    );
  });

  // Ours: 200 to 210 in forward, 220 in aft, 5,000 to 13,000 lb, straight in
  // moment; and fig. 5-1 drawn down to a floor of 0 lb.
  it('draws a zero curtailment as none, in moment mode and down to 0 lb', () => {
    const inMoment: CgEnvelope = {
      category: 'normal',
      forwardLimits: [
        { weight: 5000, arm: 200 },
        { weight: 13000, arm: 210 },
      ],
      aftLimits: [
        { weight: 5000, arm: 220 },
        { weight: 13000, arm: 220 },
      ],
      interpolation: 'moment',
    };
    const none = { forwardMoment: 0, aftMoment: 0 };
    for (const [envelope, floor] of [
      [inMoment, undefined],
      [inMoment, 0],
      [fig51, 0],
    ] as const) {
      const zero: CgEnvelope = { ...envelope, curtailment: none };
      expect(findEnvelopePolygon(zero, floor)).toEqual(
        findEnvelopePolygon(envelope, floor),
      );
      expect(findEnvelopePolygonParts(zero, floor)).toEqual([
        findEnvelopePolygon(envelope, floor),
      ]);
      expect(findMomentEnvelope(zero, floor)).toEqual(
        findMomentEnvelope(envelope, floor),
      );
    }
    expect(findEnvelopePolygon(inMoment)).toHaveLength(4);
    expect(findEnvelopePolygon(fig51, 0)).toHaveLength(6);
  });

  // With only the aft line curtailed, the forward line's corners are the
  // manufacturer's.
  it('leaves a side with no moment as the manufacturer drew it', () => {
    const aftOnly: CgEnvelope = {
      ...fig51,
      curtailment: { forwardMoment: 0, aftMoment: 3000 },
    };
    const polygon = findEnvelopePolygon(aftOnly, 2000);
    expect(polygon.slice(0, 3)).toEqual(
      findEnvelopePolygon(fig51, 2000).slice(0, 3),
    );
    expect(polygon[3]).toEqual({ weight: 3100, arm: 46 - 3000 / 3100 });
  });
});

describe('curtailed envelopes whose lines meet', () => {
  const profileOf = (...cgEnvelopes: CgEnvelope[]): AircraftProfile => ({
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 6000,
    basicEmptyArm: 210,
    maxRampWeight: 12500,
    maxTakeoffWeight: 12500,
    maxLandingWeight: 12500,
    stations: [],
    fuelTanks: [],
    cgEnvelopes,
  });
  const weightsOf = (part: readonly { weight: number }[]) =>
    part.map(({ weight }) => weight);
  const rangeOf = (part: readonly { weight: number }[]) => [
    Math.min(...weightsOf(part)),
    Math.max(...weightsOf(part)),
  ];

  // Ours: forward 200 in at 6,000 lb to 210 in at 12,500 lb, aft 220 in, and
  // 65,000 lb-in each side. The uncurtailed gap is (19,000 − W) ÷ 650, so the
  // lines meet where W² − 19,000 W + 84,500,000 = 0: they are apart from
  // (19,000 − √23,000,000) ÷ 2 to (19,000 + √23,000,000) ÷ 2.
  const narrowing: CgEnvelope = {
    category: 'normal',
    forwardLimits: [
      { weight: 6000, arm: 200 },
      { weight: 12500, arm: 210 },
    ],
    aftLimits: [
      { weight: 6000, arm: 220 },
      { weight: 12500, arm: 220 },
    ],
    curtailment: { forwardMoment: 65000, aftMoment: 65000 },
  };
  const opens = (19000 - Math.sqrt(23000000)) / 2;
  const shuts = (19000 + Math.sqrt(23000000)) / 2;

  it('draws an envelope whose lines are apart only in the middle', () => {
    expect(opens).toBeCloseTo(7102.08, 2);
    expect(shuts).toBeCloseTo(11897.92, 2);
    expect(findEnvelopeStatus(narrowing, 6000, 210)).toBe('forwardOfLimit');
    expect(findEnvelopeStatus(narrowing, 9000, 212.3)).toBe('within');
    expect(findEnvelopeStatus(narrowing, 12500, 215)).toBe('forwardOfLimit');

    const parts = findEnvelopePolygonParts(narrowing);
    expect(parts).toHaveLength(1);
    const polygon = findEnvelopePolygon(narrowing);
    expect(polygon).toEqual(parts[0]);

    const first = polygon[0];
    const last = polygon.at(-1);
    const topIndex = polygon.findIndex(({ weight }) => weight === shuts);
    expect(first?.weight).toBe(opens);
    expect(last?.weight).toBe(opens);
    expect(polygon[topIndex + 1]?.weight).toBe(shuts);
    expect(first?.arm).toBeCloseTo(220 - 65000 / opens, 9);
    expect(first?.arm).toBeCloseTo(last?.arm ?? 0, 9);
    expect(polygon[topIndex]?.arm).toBeCloseTo(
      polygon[topIndex + 1]?.arm ?? 0,
      9,
    );
    expect(Math.min(...weightsOf(polygon))).toBe(opens);
    expect(Math.max(...weightsOf(polygon))).toBe(shuts);

    const moments = findMomentEnvelope(narrowing);
    expect(rangeOf(moments)).toEqual([opens, shuts]);
    expect(moments[0]?.moment).toBeCloseTo(moments.at(-1)?.moment ?? 0, 6);
    expect(findMomentEnvelopeParts(narrowing)).toEqual([moments]);
  });

  // Ours: the same lines straight in moment, forward 200 in at 6,000 lb to
  // 214 in at 12,500 lb, and 50,000 lb-in each side. The uncurtailed gap times
  // the weight falls from 120,000 to 75,000 lb-in, a straight line in weight,
  // and passes 100,000 at 80,000 ÷ 9 lb.
  it('stops an envelope straight in moment where its lines meet at the top', () => {
    const inMoment: CgEnvelope = {
      category: 'normal',
      forwardLimits: [
        { weight: 6000, arm: 200 },
        { weight: 12500, arm: 214 },
      ],
      aftLimits: [
        { weight: 6000, arm: 220 },
        { weight: 12500, arm: 220 },
      ],
      interpolation: 'moment',
      curtailment: { forwardMoment: 50000, aftMoment: 50000 },
    };
    const meets = 80000 / 9;
    expect(findEnvelopeStatus(inMoment, 8800, 214.3)).toBe('within');
    expect(findEnvelopeStatus(inMoment, 9000, 214.3)).toBe('forwardOfLimit');

    const polygon = findEnvelopePolygon(inMoment);
    expect(rangeOf(polygon)[0]).toBe(6000);
    expect(rangeOf(polygon)[1]).toBeCloseTo(meets, 9);
    const moments = findMomentEnvelope(inMoment);
    expect(rangeOf(moments)[1]).toBeCloseTo(meets, 9);
    expect(moments.some(({ control }) => control !== undefined)).toBe(false);
  });

  // Ours: forward 200 in at 6,000 lb, 212 in at 9,000 lb and 200 in at
  // 12,000 lb, aft 220 in, and 50,000 lb-in each side. The lines meet where
  // W² − 11,000 W + 25,000,000 = 0 below 9,000 lb and where
  // W² − 7,000 W − 25,000,000 = 0 above it.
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
  const lowShuts = (11000 + Math.sqrt(21000000)) / 2;
  const highOpens = (7000 + Math.sqrt(149000000)) / 2;

  it('draws each band where the lines part again', () => {
    expect(lowShuts).toBeCloseTo(7791.29, 2);
    expect(highOpens).toBeCloseTo(9603.28, 2);
    expect(findEnvelopeStatus(waisted, 7000, 212)).toBe('within');
    expect(findEnvelopeStatus(waisted, 9000, 212)).toBe('forwardOfLimit');
    expect(findEnvelopeStatus(waisted, 11000, 210)).toBe('within');

    const parts = findEnvelopePolygonParts(waisted);
    expect(parts.map(rangeOf)).toEqual([
      [6000, expect.closeTo(lowShuts, 9)],
      [expect.closeTo(highOpens, 9), 12000],
    ]);
    expect(findEnvelopePolygon(waisted)).toEqual(parts[1]);
    expect(findMomentEnvelopeParts(waisted).map(rangeOf)).toEqual(
      parts.map(rangeOf),
    );
    expect(findMomentEnvelope(waisted)).toEqual(
      findMomentEnvelopeParts(waisted)[1],
    );

    const profile = profileOf(waisted, { ...narrowing, category: 'utility' });
    expect(
      findEnvelopePolygons(profile).map(
        ({ category, envelopeIndex, points }) => [
          category,
          envelopeIndex,
          rangeOf(points),
        ],
      ),
    ).toEqual([
      ['normal', 0, rangeOf(parts[0] ?? [])],
      ['normal', 0, rangeOf(parts[1] ?? [])],
      ['utility', 1, [opens, shuts]],
    ]);
    // Paired by envelopeIndex, each entry finds its own envelope.
    for (const { category, envelopeIndex } of findMomentEnvelopes(profile)) {
      expect(profile.cgEnvelopes[envelopeIndex]?.category).toBe(category);
    }
    expect(
      findMomentEnvelopes(profile).map(({ envelopeIndex }) => envelopeIndex),
    ).toEqual([0, 0, 1]);
  });

  it('gives one polygon with no points for an envelope whose lines never part', () => {
    const shut: CgEnvelope = {
      ...narrowing,
      curtailment: { forwardMoment: 100000, aftMoment: 100000 },
    };
    expect(findEnvelopePolygonParts(shut)).toEqual([]);
    expect(findEnvelopePolygon(shut)).toEqual([]);
    expect(findMomentEnvelope(shut)).toEqual([]);
    expect(findEnvelopePolygons(profileOf(shut))).toEqual([
      { category: 'normal', envelopeIndex: 0, points: [] },
    ]);
    expect(findMomentEnvelopes(profileOf(shut))).toEqual([
      { category: 'normal', envelopeIndex: 0, points: [] },
    ]);
  });

  // Random envelopes, both kinds of line, with curtailments up to 80,000
  // lb-in a side. At each sampled weight the polygon has a slice where the
  // checks have an open envelope, and at each sampled arm inside or outside
  // that slice the checks agree, away from the drawn edge by more than the
  // drawing's tolerance: a thousandth of the envelope's arm span.
  it('agrees with the envelope check at sampled points', () => {
    let seed = 20261213;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const slice = (part: readonly EnvelopePolygonPoint[], weight: number) =>
      part.flatMap((corner, index) => {
        const previous = part[index - 1];
        if (previous === undefined) {
          return [];
        }
        const { control } = corner;
        if (control === undefined) {
          if (
            previous.weight === corner.weight ||
            (previous.weight - weight) * (corner.weight - weight) > 0
          ) {
            return [];
          }
          return [
            previous.arm +
              ((corner.arm - previous.arm) * (weight - previous.weight)) /
                (corner.weight - previous.weight),
          ];
        }
        // weight(t) = (1 − t)² w0 + 2t(1 − t) wc + t² w1, solved for t.
        const a = previous.weight - 2 * control.weight + corner.weight;
        const b = 2 * (control.weight - previous.weight);
        const c = previous.weight - weight;
        const roots =
          Math.abs(a) < 1e-9
            ? [-c / b]
            : b * b - 4 * a * c < 0
              ? []
              : [1, -1].map(
                  (sign) =>
                    (-b + sign * Math.sqrt(b * b - 4 * a * c)) / (2 * a),
                );
        return roots
          .filter((t) => t >= 0 && t <= 1)
          .map(
            (t) =>
              (1 - t) * (1 - t) * previous.arm +
              2 * t * (1 - t) * control.arm +
              t * t * corner.arm,
          );
      });

    let slices = 0;
    let shutWeights = 0;
    for (let run = 0; run < 150; run += 1) {
      const low = 1500 + random() * 4500;
      const top = low + 1000 + random() * 8000;
      const line = (from: number, to: number) =>
        Array.from({ length: 1 + Math.floor(random() * 3) }, (_, index) => ({
          weight: index === 0 ? top : low + random() * (top - low),
          arm: from + random() * (to - from),
        }));
      const envelope: CgEnvelope = {
        category: 'normal',
        forwardLimits: line(190, 205),
        aftLimits: line(208, 222),
        interpolation: random() < 0.5 ? 'arm' : 'moment',
        curtailment: {
          forwardMoment: random() * 80000,
          aftMoment: random() * 80000,
        },
      };
      const floor = low * 0.9;
      const arms = [...envelope.forwardLimits, ...envelope.aftLimits].map(
        ({ arm }) => arm,
      );
      const tolerance = (Math.max(...arms) - Math.min(...arms)) / 1000;
      const parts = findEnvelopePolygonParts(envelope, floor);
      const bands = parts.map(rangeOf);
      expect(findMomentEnvelopeParts(envelope, floor).map(rangeOf)).toEqual(
        bands,
      );

      for (let step = 0; step <= 100; step += 1) {
        const weight = floor + ((top - floor) * step) / 100;
        if (
          bands.some((band) =>
            band.some((end) => Math.abs(end - weight) < 0.01),
          )
        ) {
          continue;
        }
        const limits = findCgLimits(envelope, weight);
        if (limits === undefined) {
          throw new RangeError(`No limits at ${weight}`);
        }
        const isOpen = limits.aftArm >= limits.forwardArm;
        const partIndex = bands.findIndex(
          ([from = 0, to = 0]) => from <= weight && weight <= to,
        );
        expect(partIndex >= 0).toBe(isOpen);

        const part = parts[partIndex];
        if (part === undefined) {
          shutWeights += 1;
          for (const arm of [190, 200, 210, 220]) {
            expect(findEnvelopeStatus(envelope, weight, arm)).not.toBe(
              'within',
            );
          }
          continue;
        }
        slices += 1;
        const drawn = slice(part, weight);
        const forward = Math.min(...drawn);
        const aft = Math.max(...drawn);
        expect(Math.abs(forward - limits.forwardArm)).toBeLessThanOrEqual(
          1.5 * tolerance,
        );
        expect(Math.abs(aft - limits.aftArm)).toBeLessThanOrEqual(
          1.5 * tolerance,
        );
        for (let arm = 185; arm <= 225; arm += 1) {
          if (
            Math.abs(arm - forward) <= 1.5 * tolerance ||
            Math.abs(arm - aft) <= 1.5 * tolerance
          ) {
            continue;
          }
          expect(findEnvelopeStatus(envelope, weight, arm) === 'within').toBe(
            forward <= arm && arm <= aft,
          );
        }
      }
    }
    expect(slices).toBeGreaterThan(1000);
    expect(shutWeights).toBeGreaterThan(1000);
  }, 20_000);
});

describe('envelope drawings with a minimum weight', () => {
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
  it('draws down to the minimum weight, not basic empty weight, when the minimum is higher (R22, POH p. 2-5)', () => {
    const { minWeight: _minWeight, ...withoutMinimum } = r22;

    expect(findEnvelopePolygons(withoutMinimum)[0]?.points).toEqual([
      { weight: 880, arm: 95.5 },
      { weight: 920, arm: 95.5 },
      { weight: 1275, arm: 95.5 },
      { weight: 1370, arm: 96.5 },
      { weight: 1370, arm: 100 },
      { weight: 1175, arm: 102 },
      { weight: 920, arm: 102 },
      { weight: 880, arm: 102 },
    ]);
    expect(findEnvelopePolygons(r22)[0]?.points).toEqual([
      { weight: 920, arm: 95.5 },
      { weight: 1275, arm: 95.5 },
      { weight: 1370, arm: 96.5 },
      { weight: 1370, arm: 100 },
      { weight: 1175, arm: 102 },
      { weight: 920, arm: 102 },
    ]);
    expect(findMomentEnvelopes(r22)[0]?.points[0]).toEqual({
      weight: 920,
      moment: 87860,
    });
  });

  // Ours: a minimum above where the lines start.
  it('draws lines that start below the minimum weight as given, without cutting them', () => {
    expect(
      findEnvelopePolygons({ ...r22, minWeight: 1000 })[0]?.points[0],
    ).toEqual({ weight: 920, arm: 95.5 });
  });
});

describe('envelope checks and drawings with no CG range', () => {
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

  it('draws no envelope', () => {
    expect(findEnvelopePolygons(trike)).toEqual([]);
    expect(findMomentEnvelopes(trike, 1)).toEqual([]);
  });

  it('checks no envelope', () => {
    expect(checkCgEnvelopes(trike, 400, 0)).toEqual([]);
  });

  it('throws on an aircraft that must have a CG range', () => {
    const { aircraftCategory: _, ...uncategorized } = trike;
    for (const profile of [
      { ...trike, aircraftCategory: 'airplane' as const },
      uncategorized,
    ]) {
      expect(() => checkCgEnvelopes(profile, 400, 0)).toThrow(
        new RangeError(
          'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
        ),
      );
    }
  });
});
