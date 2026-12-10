import { describe, expect, it } from 'vitest';

import { fuelPlanSchema } from '@/weight-and-balance.js';

describe('fuelPlanSchema', () => {
  it.each([
    [
      'trip and reserve fuel',
      { startAndTaxiFuel: 24, tripFuel: 210, reserveFuel: 72 },
    ],
    [
      'takeoff and trip fuel',
      { startAndTaxiFuel: 24, takeoffFuel: 456, tripFuel: 210 },
    ],
    [
      'takeoff and reserve fuel',
      { startAndTaxiFuel: 24, takeoffFuel: 456, reserveFuel: 246 },
    ],
    ['zero amounts', { startAndTaxiFuel: 0, tripFuel: 0, reserveFuel: 0 }],
  ])('accepts %s', (_, plan) => {
    expect(fuelPlanSchema.parse(plan)).toEqual(plan);
  });

  it.each([
    [
      'all three amounts',
      {
        startAndTaxiFuel: 24,
        takeoffFuel: 282,
        tripFuel: 210,
        reserveFuel: 72,
      },
    ],
    ['only one amount', { startAndTaxiFuel: 24, tripFuel: 210 }],
    ['no start and taxi fuel', { tripFuel: 210, reserveFuel: 72 }],
    [
      'a negative amount',
      { startAndTaxiFuel: 24, tripFuel: -210, reserveFuel: 72 },
    ],
    [
      'an amount of NaN',
      { startAndTaxiFuel: 24, tripFuel: Number.NaN, reserveFuel: 72 },
    ],
    [
      'a misspelled key',
      { startAndTaxiFuel: 24, tripFeul: 210, reserveFuel: 72 },
    ],
  ])('rejects %s', (_, plan) => {
    expect(fuelPlanSchema.safeParse(plan).success).toBe(false);
  });
});
