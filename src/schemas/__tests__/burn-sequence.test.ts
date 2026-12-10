import { describe, expect, it } from 'vitest';

import {
  type BurnSequence,
  aircraftProfileSchema,
  burnSequenceSchema,
  burnStepSchema,
  loadingSchema,
} from '@/weight-and-balance.js';

// Ours: 10 lb from the main tank for takeoff, the aux tank empty, then the
// main tank empty.
const mainAuxMain: BurnSequence = [
  { tankIds: ['main'], weight: 10 },
  { tankIds: ['aux'] },
  { tankIds: ['main'] },
];

describe('burnStepSchema', () => {
  it.each([
    ['one tank burned empty', { tankIds: ['aux'] }],
    ['one tank with a weight', { tankIds: ['main'], weight: 10 }],
    ['tanks burned together', { tankIds: ['left', 'right'] }],
    ['a fractional weight', { tankIds: ['left', 'right'], weight: 22.5 }],
  ])('accepts %s', (_, step) => {
    expect(burnStepSchema.parse(step)).toEqual(step);
  });

  it.each([
    ['no tanks', { tankIds: [] }],
    ['a tank listed twice', { tankIds: ['aux', 'aux'] }],
    ['an empty tank id', { tankIds: [''] }],
    ['a zero weight', { tankIds: ['main'], weight: 0 }],
    ['a negative weight', { tankIds: ['main'], weight: -10 }],
    ['a weight of NaN', { tankIds: ['main'], weight: Number.NaN }],
    ['a misspelled key', { tankIds: ['main'], wieght: 10 }],
    ['a missing tank list', { weight: 10 }],
  ])('rejects %s', (_, step) => {
    expect(burnStepSchema.safeParse(step).success).toBe(false);
  });
});

describe('burnSequenceSchema', () => {
  it('accepts steps in order, with a tank coming back', () => {
    expect(burnSequenceSchema.parse(mainAuxMain)).toEqual(mainAuxMain);
  });

  it('rejects a sequence with no steps', () => {
    expect(burnSequenceSchema.safeParse([]).success).toBe(false);
  });

  it('rejects a sequence with a bad step', () => {
    expect(
      burnSequenceSchema.safeParse([{ tankIds: ['aux'] }, { tankIds: [] }])
        .success,
    ).toBe(false);
  });
});

describe('burn sequence fields', () => {
  it('is optional on the profile and the loading', () => {
    const profile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1500,
      basicEmptyArm: 40,
      maxRampWeight: 2000,
      maxTakeoffWeight: 2000,
      maxLandingWeight: 2000,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 2000, arm: 35 }],
          aftLimits: [{ weight: 2000, arm: 50 }],
        },
      ],
    };
    const loading = {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    };

    expect(aircraftProfileSchema.parse(profile)).toEqual(profile);
    expect(loadingSchema.parse(loading)).toEqual(loading);
    expect(
      aircraftProfileSchema.parse({ ...profile, burnSequence: mainAuxMain }),
    ).toEqual({ ...profile, burnSequence: mainAuxMain });
    expect(
      loadingSchema.parse({ ...loading, burnSequence: mainAuxMain }),
    ).toEqual({ ...loading, burnSequence: mainAuxMain });
    expect(
      loadingSchema.safeParse({ ...loading, burnSequence: [] }).success,
    ).toBe(false);
  });
});
