import { describe, expect, it } from 'vitest';
import {
  checkCgEnvelopes,
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
  type AircraftProfile,
  type CgEnvelope,
} from '../weight-and-balance.js';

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
    expect(checkCgEnvelopes(profile, 3027, 131806.2 / 3027)).toEqual([
      { category: 'normal', status: 'within' },
      { category: 'utility', status: 'aboveEnvelope' },
    ]);
    expect(checkCgEnvelopes(profile, 2400, 43)).toEqual([
      { category: 'normal', status: 'within' },
      { category: 'utility', status: 'aftOfLimit' },
    ]);
    expect(checkCgEnvelopes(profile, 2400, 38)).toEqual([
      { category: 'normal', status: 'within' },
      { category: 'utility', status: 'within' },
    ]);
  });
});
