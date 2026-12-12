import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type LateralBandEnvelope,
  type LateralEnvelope,
  type LateralMomentLimits,
  aircraftProfileSchema,
  anyLateralEnvelopeSchema,
  lateralBandEnvelopeSchema,
  lateralEnvelopeSchema,
  lateralMomentLimitsSchema,
  lateralWeightBandSchema,
} from '@/weight-and-balance.js';

const byWeight: LateralEnvelope = {
  category: 'normal',
  leftLimits: [
    { weight: 1650, lateralArm: -1.1 },
    { weight: 2250, lateralArm: -0.8 },
  ],
  rightLimits: [
    { weight: 1650, lateralArm: -1 },
    { weight: 2250, lateralArm: 1.6 },
  ],
  interpolation: 'moment',
};

// MD 500 RFM CSP-HE/HS-1, Table 6-1 (p. 6-1), 2,001 to 2,400 lb.
const inBands: LateralBandEnvelope = {
  category: 'normal',
  bands: [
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
  ],
};

describe('lateralEnvelopeSchema', () => {
  it('accepts lines by weight', () => {
    expect(lateralEnvelopeSchema.parse(byWeight)).toEqual(byWeight);
  });

  it('rejects two points at one weight', () => {
    const envelope = {
      ...byWeight,
      leftLimits: [
        { weight: 1650, lateralArm: -1.1 },
        { weight: 1650, lateralArm: -1 },
      ],
    };
    expect(lateralEnvelopeSchema.safeParse(envelope).success).toBe(false);
  });

  it('rejects an empty line, a misspelled key and a weight of zero', () => {
    expect(
      lateralEnvelopeSchema.safeParse({ ...byWeight, rightLimits: [] }).success,
    ).toBe(false);
    expect(
      lateralEnvelopeSchema.safeParse({
        ...byWeight,
        leftLimits: [{ weight: 1650, arm: -1.1 }],
      }).success,
    ).toBe(false);
    expect(
      lateralEnvelopeSchema.safeParse({
        ...byWeight,
        leftLimits: [{ weight: 0, lateralArm: -1.1 }],
      }).success,
    ).toBe(false);
  });
});

describe('lateralMomentLimitsSchema', () => {
  const limits: LateralMomentLimits = {
    category: 'normal',
    leftLimits: [{ weight: 2250, lateralMoment: -18 }],
    rightLimits: [{ weight: 2250, lateralMoment: 36 }],
    reductionFactor: 100,
  };

  it('accepts lateral moments with a reduction factor', () => {
    expect(lateralMomentLimitsSchema.parse(limits)).toEqual(limits);
  });

  it('rejects a reduction factor of 10', () => {
    expect(
      lateralMomentLimitsSchema.safeParse({ ...limits, reductionFactor: 10 })
        .success,
    ).toBe(false);
  });
});

describe('lateralWeightBandSchema', () => {
  it('accepts a line of one point', () => {
    expect(lateralWeightBandSchema.safeParse(inBands.bands[1]).success).toBe(
      true,
    );
  });

  it('rejects two points at one arm and a weight of zero', () => {
    expect(
      lateralWeightBandSchema.safeParse({
        ...inBands.bands[0],
        leftLimits: [
          { arm: 104, lateralArm: -3 },
          { arm: 104, lateralArm: -1 },
        ],
      }).success,
    ).toBe(false);
    expect(
      lateralWeightBandSchema.safeParse({ ...inBands.bands[0], maxWeight: 0 })
        .success,
    ).toBe(false);
  });
});

describe('lateralBandEnvelopeSchema', () => {
  it('accepts weight bands', () => {
    expect(lateralBandEnvelopeSchema.parse(inBands)).toEqual(inBands);
  });

  it('rejects no bands and two bands with one maximum weight', () => {
    expect(
      lateralBandEnvelopeSchema.safeParse({ ...inBands, bands: [] }).success,
    ).toBe(false);
    const repeated = {
      ...inBands,
      bands: [inBands.bands[0], { ...inBands.bands[1], maxWeight: 2200 }],
    };
    expect(lateralBandEnvelopeSchema.safeParse(repeated).success).toBe(false);
  });
});

describe('anyLateralEnvelopeSchema', () => {
  it('accepts either form', () => {
    expect(anyLateralEnvelopeSchema.parse(byWeight)).toEqual(byWeight);
    expect(anyLateralEnvelopeSchema.parse(inBands)).toEqual(inBands);
  });

  it('rejects bands and lines together', () => {
    expect(
      anyLateralEnvelopeSchema.safeParse({ ...byWeight, bands: inBands.bands })
        .success,
    ).toBe(false);
  });
});

describe('aircraftProfileSchema lateral envelopes', () => {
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
    lateralEnvelopes: [byWeight, inBands],
  };

  it('accepts both forms in one list', () => {
    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
  });

  it('accepts a profile without them', () => {
    const { lateralEnvelopes: _, ...withoutLateral } = profile;
    expect(aircraftProfileSchema.safeParse(withoutLateral).success).toBe(true);
  });
});
