import { describe, expect, it } from 'vitest';

import {
  type GearMeasurements,
  type Weighing,
  gearMeasurementsSchema,
  weighingCorrectionSchema,
  weighingPointSchema,
  weighingSchema,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 3-5 (p. 3-5): right side 846 lb, tare 16, at 46.0; left
// side 852 lb, tare 16, at 46.0; nose 348 lb, tare 8, at -32.0.
const fig35: Weighing = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  points: [
    { scaleReading: 846, tare: 16, arm: 46 },
    { scaleReading: 852, tare: 16, arm: 46 },
    { scaleReading: 348, tare: 8, arm: -32 },
  ],
  corrections: [],
};

// FAA-H-8083-1B, Figs. 3-8 and 3-9 (p. 3-6): D = 128, L = 78.
const fig38: GearMeasurements = {
  landingGearType: 'nosewheel',
  mainWheelArm: 128,
  mainToNoseOrTailDistance: 78,
};

describe('weighingSchema', () => {
  it('accepts Fig. 3-5', () => {
    expect(weighingSchema.parse(fig35)).toEqual(fig35);
  });

  it('accepts corrections at an arm and by a moment, added and removed', () => {
    // AC 43.13-1B, Fig. 10-9: less oil, 17 lb at -49.0. The moment
    // correction is ours.
    const weighing = {
      ...fig35,
      corrections: [
        { weight: -17, arm: -49 },
        { weight: -120, moment: -5880, lateralArm: 0 },
      ],
    };
    expect(weighingSchema.parse(weighing)).toEqual(weighing);
  });

  it('accepts a point with no tare, a negative tare and lateral arms', () => {
    const weighing = {
      ...fig35,
      points: [
        { scaleReading: 846, arm: 46, lateralArm: 50 },
        { scaleReading: 852, tare: -2, arm: 46, lateralArm: -50 },
      ],
    };
    expect(weighingSchema.parse(weighing)).toEqual(weighing);
  });

  it('accepts a reading of zero', () => {
    const weighing = {
      ...fig35,
      points: [{ scaleReading: 0, arm: 46 }],
    };
    expect(weighingSchema.parse(weighing)).toEqual(weighing);
  });

  const { corrections: _, ...withoutCorrections } = fig35;
  const { weightUnit: __, ...withoutWeightUnit } = fig35;

  it.each([
    ['no points', { ...fig35, points: [] }],
    ['no corrections list', withoutCorrections],
    ['no weight unit', withoutWeightUnit],
    ['a length unit of yards', { ...fig35, lengthUnit: 'yd' }],
    [
      'a negative scale reading',
      { ...fig35, points: [{ scaleReading: -1, arm: 46 }] },
    ],
    [
      'an infinite scale reading',
      {
        ...fig35,
        points: [{ scaleReading: Number.POSITIVE_INFINITY, arm: 46 }],
      },
    ],
    [
      'an arm of NaN',
      { ...fig35, points: [{ scaleReading: 846, arm: Number.NaN }] },
    ],
    [
      'a misspelled tare',
      { ...fig35, points: [{ scaleReading: 846, tares: 16, arm: 46 }] },
    ],
    ['a misspelled key', { ...fig35, correction: [] }],
  ])('rejects %s', (_, value) => {
    expect(weighingSchema.safeParse(value).success).toBe(false);
  });
});

describe('weighingPointSchema', () => {
  it('rejects a point with no arm', () => {
    expect(weighingPointSchema.safeParse({ scaleReading: 846 }).success).toBe(
      false,
    );
  });
});

describe('weighingCorrectionSchema', () => {
  it.each([
    ['both an arm and a moment', { weight: -17, arm: -49, moment: 833 }],
    ['neither an arm nor a moment', { weight: -17 }],
    ['no weight', { arm: -49 }],
    ['a misspelled key', { weight: -17, arms: -49 }],
  ])('rejects %s', (_, value) => {
    expect(weighingCorrectionSchema.safeParse(value).success).toBe(false);
  });
});

describe('gearMeasurementsSchema', () => {
  it('accepts Figs. 3-8 and 3-14, the second with the datum aft', () => {
    // Fig. 3-14 (p. 3-7): "the arm of the main gear (D) at –80 inches",
    // L = 222.
    const fig314 = {
      landingGearType: 'tailwheel',
      mainWheelArm: -80,
      mainToNoseOrTailDistance: 222,
    };
    expect(gearMeasurementsSchema.parse(fig38)).toEqual(fig38);
    expect(gearMeasurementsSchema.parse(fig314)).toEqual(fig314);
  });

  it('accepts the datum at the main wheels', () => {
    const atMains = { ...fig38, mainWheelArm: 0 };
    expect(gearMeasurementsSchema.parse(atMains)).toEqual(atMains);
  });

  it.each([
    ['a distance of zero', { ...fig38, mainToNoseOrTailDistance: 0 }],
    ['a negative distance', { ...fig38, mainToNoseOrTailDistance: -78 }],
    ['a tricycle gear type', { ...fig38, landingGearType: 'tricycle' }],
    ['a misspelled key', { ...fig38, wheelbase: 78 }],
  ])('rejects %s', (_, value) => {
    expect(gearMeasurementsSchema.safeParse(value).success).toBe(false);
  });
});
