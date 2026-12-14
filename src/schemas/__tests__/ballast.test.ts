import { describe, expect, it } from 'vitest';

import {
  ballastFuelSchema,
  permanentBallastOptionsSchema,
  temporaryBallastGoalSchema,
} from '@/weight-and-balance.js';

describe('ballastFuelSchema', () => {
  it.each([
    ['some ballast fuel', { tankId: 'left', weight: 548.6 }],
    ['none', { tankId: 'left', weight: 0 }],
  ])('accepts %s', (_, value) => {
    expect(ballastFuelSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a negative weight', { tankId: 'left', weight: -1 }],
    ['an infinite weight', { tankId: 'left', weight: Infinity }],
    ['an empty tank id', { tankId: '', weight: 10 }],
    ['a misspelled key', { tank: 'left', weight: 10 }],
  ])('rejects %s', (_, value) => {
    expect(ballastFuelSchema.safeParse(value).success).toBe(false);
  });
});

describe('temporaryBallastGoalSchema', () => {
  it('accepts the two goals', () => {
    expect(temporaryBallastGoalSchema.options).toEqual([
      'withinFlightLimits',
      'withinAllLimits',
    ]);
  });

  it('rejects any other', () => {
    expect(temporaryBallastGoalSchema.safeParse('noErrors').success).toBe(
      false,
    );
  });
});

describe('permanentBallastOptionsSchema', () => {
  // FAA p. 7-8: ballast at station 228, with Fig. 7-6's pilot station and
  // METO horsepower for the adverse-loading check.
  const options = {
    installedEquipmentIds: [],
    arm: 228,
    category: 'normal',
    adverseLoading: { pilotStationId: 'front', metoHorsepower: 230 },
  };

  it.each([
    ['an arm', options],
    ['a lateral arm', { ...options, lateralArm: -13.5 }],
  ])('accepts %s', (_, value) => {
    expect(permanentBallastOptionsSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['no arm', { ...options, arm: undefined }],
    ['an empty category', { ...options, category: '' }],
    [
      'adverse-loading options with both minimum fuel and METO horsepower',
      {
        ...options,
        adverseLoading: {
          pilotStationId: 'front',
          metoHorsepower: 230,
          minimumFuel: 115,
        },
      },
    ],
    ['a misspelled key', { ...options, station: 228 }],
  ])('rejects %s', (_, value) => {
    expect(permanentBallastOptionsSchema.safeParse(value).success).toBe(false);
  });
});
