import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CgEnvelope,
  checkCgEnvelope,
  checkCgEnvelopes,
  findCgLimits,
  findCgMargins,
  findEnvelopeMaxWeight,
  findEnvelopePolygon,
  findEnvelopePolygons,
  findEnvelopeStatus,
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
