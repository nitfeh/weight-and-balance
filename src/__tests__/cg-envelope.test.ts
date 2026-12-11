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
  findEnvelopePolygons,
  findEnvelopeStatus,
  findMomentEnvelope,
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

// FAA-H-8083-1B, p. 2-6: Cirrus SR20 CG range, S/N 1148 and on. The lines
// have points at different weights.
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
    // FF §2.5.3.2 (p. 30): forward 78.3 in, aft 108.5 in, 3,200 lb maximum,
    // 1,785.2 lb basic empty weight.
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
    // FF15 §2.5.3: forward 89 in at 2,400 lb and 81 in at 1,920 and 1,500 lb,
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
      { category: 'normal', points: findEnvelopePolygon(fig51, 1874) },
      {
        category: 'utility',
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
    // FF §2.5.3.2 (p. 30): forward 78.3 in, aft 108.5 in, 3,200 lb maximum,
    // 1,785.2 lb basic empty weight.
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
      { category: 'normal', points: findMomentEnvelope(fig51, 1874) },
      {
        category: 'utility',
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
      { category: 'normal', points: findMomentEnvelope(fig51, 1874, 1000) },
      {
        category: 'utility',
        points: findMomentEnvelope(profile.cgEnvelopes[1] ?? fig51, 1874, 1000),
      },
    ]);
  });
});

describe('convertMomentLimitsToArms', () => {
  // FF §2.5.3.4 (p. 32): 88.2 (moment/1,000) at 2,300 lb is 38.35 in. The aft
  // point is ours.
  it('converts ForeFlight’s worked point', () => {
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
    // FF §2.5.3.2 (p. 30): forward 78.3 in, aft 108.5 in, 3,200 lb maximum.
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
