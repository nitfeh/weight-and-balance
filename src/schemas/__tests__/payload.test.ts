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

  it.each([
    ['the FAA plan', options],
    [
      'oil loaded at an aircraft item',
      {
        ...options,
        aircraftItemLoads: [{ stationId: 'oil', kind: 'object', weight: 60 }],
      },
    ],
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

  it.each([
    ['an empty category', { category: '' }],
    ['a misspelled key', { categroy: 'normal' }],
  ])('rejects %s', (_, value) => {
    expect(remainingPayloadOptionsSchema.safeParse(value).success).toBe(false);
  });
});
