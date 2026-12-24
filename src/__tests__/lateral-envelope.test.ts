import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type LateralBandEnvelope,
  type LateralEnvelope,
  type LateralMomentLimits,
  checkLateralEnvelope,
  checkLateralEnvelopes,
  convertLateralMomentLimitsToArms,
  findLateralEnvelopeMaxWeight,
  findLateralEnvelopeStatus,
  findLateralLimits,
  findLateralMargins,
  isLateralBandEnvelope,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 8-3 (p. 8-2), the lateral offset moment envelope. No
// corner is printed: these are read from the chart grid, to about 10 lb and
// 100 lb-in.
const fig83Limits: LateralMomentLimits = {
  category: 'normal',
  leftLimits: [
    { weight: 1650, lateralMoment: -1800 },
    { weight: 1770, lateralMoment: -3100 },
    { weight: 2090, lateralMoment: -3100 },
    { weight: 2250, lateralMoment: -1800 },
  ],
  rightLimits: [
    { weight: 1650, lateralMoment: -1600 },
    { weight: 2060, lateralMoment: 3600 },
    { weight: 2250, lateralMoment: 3600 },
  ],
};

// MD 500 RFM CSP-HE/HS-1, Table 6-1 (p. 6-1) and Fig. 6-1 (p. 6-2): at 2,200
// lb and below the lateral limits narrow in a straight line aft of 104 in.
const md369Lateral: LateralBandEnvelope = {
  category: 'normal',
  bands: [
    {
      maxWeight: 2000,
      leftLimits: [
        { arm: 104, lateralArm: -3 },
        { arm: 106, lateralArm: -1 },
      ],
      rightLimits: [
        { arm: 104, lateralArm: 5 },
        { arm: 106, lateralArm: 3 },
      ],
    },
    {
      maxWeight: 2200,
      leftLimits: [
        { arm: 104, lateralArm: -3 },
        { arm: 105, lateralArm: -1 },
      ],
      rightLimits: [
        { arm: 104, lateralArm: 4 },
        { arm: 105, lateralArm: 3 },
      ],
    },
    {
      maxWeight: 2400,
      leftLimits: [{ arm: 104, lateralArm: -3 }],
      rightLimits: [{ arm: 104, lateralArm: 3 }],
    },
    {
      maxWeight: 2550,
      leftLimits: [{ arm: 104, lateralArm: -3 }],
      rightLimits: [{ arm: 104, lateralArm: 3 }],
    },
  ],
};

const fig83 = convertLateralMomentLimitsToArms(fig83Limits);

describe('convertLateralMomentLimitsToArms', () => {
  it('divides each lateral moment by its weight and keeps the lines straight in moment', () => {
    expect(fig83.category).toBe('normal');
    expect(fig83.interpolation).toBe('moment');
    expect(fig83.leftLimits[0]).toEqual({
      weight: 1650,
      lateralArm: -1800 / 1650,
    });
    expect(fig83.rightLimits[2]).toEqual({
      weight: 2250,
      lateralArm: 3600 / 2250,
    });
  });

  it('multiplies by the reduction factor', () => {
    const envelope = convertLateralMomentLimitsToArms({
      ...fig83Limits,
      leftLimits: [
        { weight: 1650, lateralMoment: -18 },
        { weight: 2250, lateralMoment: -18 },
      ],
      reductionFactor: 100,
    });
    expect(envelope.leftLimits).toEqual([
      { weight: 1650, lateralArm: -1800 / 1650 },
      { weight: 2250, lateralArm: -1800 / 2250 },
    ]);
  });
});

describe('lateral limits by weight', () => {
  it('works FAA Fig. 8-4: 2,203 lb at -1,705 lb-in is within', () => {
    const lateralArm = -1705 / 2203;
    const limits = findLateralLimits(fig83, 2203, 94.4);

    // Left: -3,100 + 1,300 × 113 / 160 = -2,181.875 lb-in.
    expect(limits?.leftArm).toBeCloseTo(-2181.875 / 2203, 10);
    expect(limits?.rightArm).toBeCloseTo(3600 / 2203, 10);
    expect(findLateralEnvelopeStatus(fig83, 2203, 94.4, lateralArm)).toBe(
      'within',
    );

    const margins = findLateralMargins(fig83, 2203, 94.4, lateralArm);
    expect(margins?.left).toBeCloseTo(0.216466182, 8);
    expect(margins?.right).toBeCloseTo(2.408079891, 8);
  });

  it('works FAA Fig. 8-5 reworked: 1,877 lb at +1,900.2 lb-in is right of the limit', () => {
    const lateralArm = 1900.2 / 1877;

    // Right: -1,600 + 5,200 × 227 / 410 = 1,279.0244 lb-in.
    expect(findLateralLimits(fig83, 1877, 97)?.rightArm).toBeCloseTo(
      0.681419494,
      8,
    );
    expect(findLateralEnvelopeStatus(fig83, 1877, 97, lateralArm)).toBe(
      'rightOfLimit',
    );
    expect(findLateralMargins(fig83, 1877, 97, lateralArm)?.right).toBeCloseTo(
      -0.330940655,
      8,
    );
    // The printed +1,699 is out too.
    expect(findLateralEnvelopeStatus(fig83, 1877, 98.2, 1699 / 1877)).toBe(
      'rightOfLimit',
    );
  });

  it('works FAA Fig. 8-6 reworked: 2,027 lb at -124.8 lb-in is within', () => {
    expect(findLateralEnvelopeStatus(fig83, 2027, 94.6, -124.8 / 2027)).toBe(
      'within',
    );
    // And the printed -326, the point Fig. 8-3 plots.
    expect(findLateralEnvelopeStatus(fig83, 2027, 95, -326 / 2027)).toBe(
      'within',
    );
  });

  it('ignores the longitudinal arm', () => {
    expect(findLateralLimits(fig83, 2203, 90)).toEqual(
      findLateralLimits(fig83, 2203, 110),
    );
  });

  it('holds the lowest point below it', () => {
    expect(findLateralLimits(fig83, 1600, 95)).toEqual({
      leftArm: -1800 / 1650,
      rightArm: -1600 / 1650,
    });
  });

  it('interpolates in lateral arm without a moment interpolation', () => {
    const envelope: LateralEnvelope = {
      category: 'normal',
      leftLimits: [
        { weight: 1000, lateralArm: -4 },
        { weight: 2000, lateralArm: -2 },
      ],
      rightLimits: [
        { weight: 1000, lateralArm: 2 },
        { weight: 2000, lateralArm: 2 },
      ],
    };
    expect(findLateralLimits(envelope, 1500, 0)).toEqual({
      leftArm: -3,
      rightArm: 2,
    });
  });

  it('has no limits above the lower of the two lines', () => {
    const envelope: LateralEnvelope = {
      ...fig83,
      rightLimits: [
        { weight: 1650, lateralArm: -1 },
        { weight: 2200, lateralArm: 1 },
      ],
    };
    expect(findLateralEnvelopeMaxWeight(envelope)).toBe(2200);
    expect(findLateralLimits(envelope, 2201, 95)).toBeUndefined();
    expect(findLateralEnvelopeStatus(envelope, 2201, 95, 0)).toBe(
      'aboveEnvelope',
    );
    expect(findLateralMargins(envelope, 2201, 95, 0)).toBeUndefined();
  });

  // Every comparison with NaN is false, so these would otherwise be within.
  it.each([
    [
      'a NaN lateral CG arm',
      2203,
      94.4,
      Number.NaN,
      'Lateral CG arm NaN is not a finite number',
    ],
    [
      'an infinite lateral CG arm',
      2203,
      94.4,
      Number.NEGATIVE_INFINITY,
      'Lateral CG arm -Infinity is not a finite number',
    ],
    ['a NaN CG arm', 2203, Number.NaN, 0, 'CG arm NaN is not a finite number'],
    ['a NaN weight', Number.NaN, 94.4, 0, 'Weight NaN is not a finite number'],
    ['a negative weight', -100, 94.4, 0, 'Weight -100 is not zero or more'],
  ] as const)(
    'throws a RangeError for %s',
    (_, weight, arm, lateralArm, message) => {
      expect(() =>
        findLateralEnvelopeStatus(fig83, weight, arm, lateralArm),
      ).toThrow(new RangeError(message));
      expect(() =>
        checkLateralEnvelope(fig83, weight, arm, lateralArm),
      ).toThrow(new RangeError(message));
    },
  );
});

describe('lateral limits in weight bands', () => {
  it('works MD 500 Example III: +0.58 in at 1,878 lb and +0.48 in at 2,278 lb are within', () => {
    // Arms from the Example III loading in loading-phases.test.ts.
    const zeroFuelArm = 191595 / 1878;
    const grossArm = (191595 + 39100) / 2278;

    expect(findLateralLimits(md369Lateral, 1878, zeroFuelArm)).toEqual({
      leftArm: -3,
      rightArm: 5,
    });
    const zeroFuel = checkLateralEnvelope(
      md369Lateral,
      1878,
      zeroFuelArm,
      1098 / 1878,
    );
    expect(zeroFuel.status).toBe('within');
    expect(zeroFuel.lateralMargins?.left).toBeCloseTo(3.584664537, 8);
    expect(zeroFuel.lateralMargins?.right).toBeCloseTo(4.415335463, 8);

    const gross = checkLateralEnvelope(
      md369Lateral,
      2278,
      grossArm,
      1098 / 2278,
    );
    expect(gross.status).toBe('within');
    expect(gross.lateralMargins?.left).toBeCloseTo(3.482001756, 8);
    expect(gross.lateralMargins?.right).toBeCloseTo(2.517998244, 8);
  });

  it('narrows the limits aft of 104 in at 2,001 to 2,200 lb', () => {
    expect(findLateralLimits(md369Lateral, 2100, 104.5)).toEqual({
      leftArm: -2,
      rightArm: 3.5,
    });
    expect(findLateralEnvelopeStatus(md369Lateral, 2100, 104.5, -2.5)).toBe(
      'leftOfLimit',
    );
    expect(findLateralEnvelopeStatus(md369Lateral, 2100, 104.5, 3.6)).toBe(
      'rightOfLimit',
    );
    expect(findLateralEnvelopeStatus(md369Lateral, 2100, 103, -2.5)).toBe(
      'within',
    );
  });

  it('holds the last point aft of the taper', () => {
    expect(findLateralLimits(md369Lateral, 2100, 107)).toEqual({
      leftArm: -1,
      rightArm: 3,
    });
  });

  it('counts a point on a limit as within', () => {
    expect(findLateralEnvelopeStatus(md369Lateral, 2100, 104.5, -2)).toBe(
      'within',
    );
    expect(findLateralMargins(md369Lateral, 2100, 104.5, -2)?.left).toBe(0);
  });

  it('puts a band maximum in its own band and anything above in the next', () => {
    expect(findLateralLimits(md369Lateral, 2000, 105)).toEqual({
      leftArm: -2,
      rightArm: 4,
    });
    expect(findLateralLimits(md369Lateral, 2200, 104.5)).toEqual({
      leftArm: -2,
      rightArm: 3.5,
    });
    expect(findLateralLimits(md369Lateral, 2200.5, 104.5)).toEqual({
      leftArm: -3,
      rightArm: 3,
    });
  });

  it('takes bands in any order', () => {
    const reversed: LateralBandEnvelope = {
      ...md369Lateral,
      bands: [...md369Lateral.bands].reverse(),
    };
    expect(findLateralLimits(reversed, 2100, 104.5)).toEqual({
      leftArm: -2,
      rightArm: 3.5,
    });
    expect(findLateralEnvelopeMaxWeight(reversed)).toBe(2550);
  });

  it('applies the lowest band below its maximum, down to any weight', () => {
    expect(findLateralLimits(md369Lateral, 1200, 100)).toEqual({
      leftArm: -3,
      rightArm: 5,
    });
  });

  it('has no limits above the highest band', () => {
    expect(findLateralEnvelopeMaxWeight(md369Lateral)).toBe(2550);
    expect(findLateralLimits(md369Lateral, 2551, 100)).toBeUndefined();
    expect(checkLateralEnvelope(md369Lateral, 2551, 100, 0)).toEqual({
      category: 'normal',
      status: 'aboveEnvelope',
      weightMargin: -1,
    });
  });
});

describe('isLateralBandEnvelope', () => {
  it('tells weight bands from lines by weight', () => {
    expect(isLateralBandEnvelope(md369Lateral)).toBe(true);
    expect(isLateralBandEnvelope(fig83)).toBe(false);
  });
});

describe('checkLateralEnvelopes', () => {
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1545,
    basicEmptyArm: 101.4,
    basicEmptyLateralArm: 0.2,
    maxRampWeight: 2250,
    maxTakeoffWeight: 2250,
    maxLandingWeight: 2250,
    stations: [],
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 2250, arm: 92 }],
        aftLimits: [{ weight: 2250, arm: 95 }],
      },
    ],
    lateralEnvelopes: [fig83, { ...md369Lateral, category: 'other' }],
  };

  it('checks every lateral envelope in profile order', () => {
    const checks = checkLateralEnvelopes(profile, 2100, 104.5, -2.5);
    expect(checks.map(({ category, status }) => [category, status])).toEqual([
      ['normal', 'leftOfLimit'],
      ['other', 'leftOfLimit'],
    ]);
    expect(checks[0]?.weightMargin).toBe(150);
    expect(checks[1]?.lateralMargins).toEqual({ left: -0.5, right: 6 });
  });

  it('returns no checks without lateral envelopes', () => {
    const { lateralEnvelopes: _, ...withoutLateral } = profile;
    expect(checkLateralEnvelopes(withoutLateral, 2100, 95, 0)).toEqual([]);
  });

  it('checks the lateral envelopes of an aircraft that may have no CG range', () => {
    const trike: AircraftProfile = {
      ...profile,
      aircraftCategory: 'weightShiftControl',
      cgEnvelopes: [],
    };
    expect(checkLateralEnvelopes(trike, 2100, 104.5, -2.5)).toEqual(
      checkLateralEnvelopes(profile, 2100, 104.5, -2.5),
    );
  });

  it('throws with no CG envelope on an aircraft that must have a CG range', () => {
    const airplane: AircraftProfile = {
      ...profile,
      aircraftCategory: 'airplane',
      cgEnvelopes: [],
    };
    expect(() => checkLateralEnvelopes(airplane, 2100, 104.5, -2.5)).toThrow(
      new RangeError(
        'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
      ),
    );
  });
});
