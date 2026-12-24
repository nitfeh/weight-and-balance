import { describe, expect, it } from 'vitest';

import {
  maximumPayloadOptionsSchema,
  remainingPayloadOptionsSchema,
} from '@/weight-and-balance.js';

describe('maximumPayloadOptionsSchema', () => {
  // FAA p. 9-10: 54,000 lb of fuel at takeoff and 40,000 lb burned en route.
  const options = {
    installedEquipmentIds: [],
    fuelPlan: { startAndTaxiFuel: 0, takeoffFuel: 54000, tripFuel: 40000 },
    category: 'transport',
  };
  const loadingPlan = {
    rampFuel: 54000,
    startAndTaxiFuel: 0,
    takeoffFuel: 54000,
    tripFuel: 40000,
    reserveFuel: 14000,
  };

  it.each([
    ['the FAA plan', options],
    [
      'oil loaded at an aircraft item',
      {
        ...options,
        aircraftItemLoads: [{ stationId: 'oil', kind: 'object', weight: 60 }],
      },
    ],
    [
      "the aerodromes' maximum weights and destination alternates",
      {
        ...options,
        aerodromeMaxTakeoffWeight: 181000,
        aerodromeMaxLandingWeight: 140000,
        alternates: [
          { alternateFuel: 6000 },
          { alternateFuel: 9000, aerodromeMaxLandingWeight: 130000 },
        ],
      },
    ],
    [
      'no category, for a profile with no CG envelope',
      { installedEquipmentIds: [], fuelPlan: options.fuelPlan },
    ],
    [
      "a loading's fuel plan with ballast fuel",
      { ...options, fuelPlan: { ...loadingPlan, ballastFuel: 1000 } },
    ],
    ["a loading's fuel plan with none", { ...options, fuelPlan: loadingPlan }],
  ])('accepts %s', (_, value) => {
    expect(maximumPayloadOptionsSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a misspelled key', { ...options, fuelplan: options.fuelPlan }],
    ['an empty category', { ...options, category: '' }],
    ['an empty equipment id', { ...options, installedEquipmentIds: [''] }],
    [
      'a fuel plan with all three amounts',
      {
        ...options,
        fuelPlan: { ...options.fuelPlan, reserveFuel: 14000 },
      },
    ],
    [
      "a loading's fuel plan with negative ballast fuel",
      { ...options, fuelPlan: { ...loadingPlan, ballastFuel: -1 } },
    ],
    [
      "a loading's fuel plan with no reserve fuel",
      { ...options, fuelPlan: { ...loadingPlan, reserveFuel: undefined } },
    ],
    [
      'a negative fuel amount',
      { ...options, fuelPlan: { ...options.fuelPlan, tripFuel: -1 } },
    ],
    [
      'a negative aircraft item load',
      {
        ...options,
        aircraftItemLoads: [{ stationId: 'oil', kind: 'object', weight: -60 }],
      },
    ],
    [
      'a maximum landing weight of zero',
      { ...options, aerodromeMaxLandingWeight: 0 },
    ],
    [
      'negative alternate fuel',
      { ...options, alternates: [{ alternateFuel: -1 }] },
    ],
  ])('rejects %s', (_, value) => {
    expect(maximumPayloadOptionsSchema.safeParse(value).success).toBe(false);
  });
});

describe('remainingPayloadOptionsSchema', () => {
  it('accepts a category', () => {
    expect(remainingPayloadOptionsSchema.parse({ category: 'normal' })).toEqual(
      { category: 'normal' },
    );
  });

  it('accepts no category, for a profile with no CG envelope', () => {
    expect(remainingPayloadOptionsSchema.parse({})).toEqual({});
  });

  it.each([
    ['an empty category', { category: '' }],
    ['a misspelled key', { categroy: 'normal' }],
  ])('rejects %s', (_, value) => {
    expect(remainingPayloadOptionsSchema.safeParse(value).success).toBe(false);
  });
});
