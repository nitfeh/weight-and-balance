import { describe, expect, it } from 'vitest';

import { type Loading, loadingSchema } from '@/weight-and-balance.js';

const loading: Loading = {
  installedEquipmentIds: ['seat'],
  loads: [{ stationId: 'front', kind: 'person', weight: 170 }],
  fuelLoads: [{ tankId: 'main', weight: 480, basis: 'usable' }],
  startAndTaxiFuel: 24,
  fuelBurned: 210,
};

describe('loadingSchema', () => {
  it.each([
    ['a full loading', loading],
    [
      'an empty loading',
      {
        installedEquipmentIds: [],
        loads: [],
        fuelLoads: [],
        startAndTaxiFuel: 0,
        fuelBurned: 0,
      },
    ],
    ['no fuel used', { ...loading, startAndTaxiFuel: 0, fuelBurned: 0 }],
    [
      'ballast fuel',
      { ...loading, ballastFuel: [{ tankId: 'main', weight: 40 }] },
    ],
    [
      "the aerodromes' maximum weights and destination alternates",
      {
        ...loading,
        aerodromeMaxTakeoffWeight: 2400,
        aerodromeMaxLandingWeight: 2300,
        alternates: [
          { alternateFuel: 60 },
          { alternateFuel: 90, aerodromeMaxLandingWeight: 2250 },
        ],
      },
    ],
    ['no destination alternates', { ...loading, alternates: [] }],
  ])('accepts %s', (_, value) => {
    expect(loadingSchema.parse(value)).toEqual(value);
  });

  it('fills in the fuel basis inside a fuel load', () => {
    const parsed = loadingSchema.parse({
      ...loading,
      fuelLoads: [{ tankId: 'main', weight: 492 }],
    });
    expect(parsed.fuelLoads).toEqual([
      { tankId: 'main', weight: 492, basis: 'usable' },
    ]);
  });

  it.each([
    ['negative start and taxi fuel', { ...loading, startAndTaxiFuel: -1 }],
    ['negative fuel burned', { ...loading, fuelBurned: -1 }],
    ['fuel burned of NaN', { ...loading, fuelBurned: Number.NaN }],
    ['an empty equipment id', { ...loading, installedEquipmentIds: [''] }],
    [
      'a negative load',
      {
        ...loading,
        loads: [{ stationId: 'front', kind: 'person', weight: -1 }],
      },
    ],
    ['a missing field', { ...loading, fuelBurned: undefined }],
    ['a misspelled key', { ...loading, taxiFuel: 24 }],
    [
      'negative ballast fuel',
      { ...loading, ballastFuel: [{ tankId: 'main', weight: -1 }] },
    ],
    [
      'a maximum takeoff weight of zero',
      { ...loading, aerodromeMaxTakeoffWeight: 0 },
    ],
    [
      'a negative maximum landing weight',
      { ...loading, aerodromeMaxLandingWeight: -1 },
    ],
    [
      'negative alternate fuel',
      { ...loading, alternates: [{ alternateFuel: -1 }] },
    ],
    [
      'a misspelled key in an alternate',
      { ...loading, alternates: [{ alternateFuel: 60, maxLandingWeight: 1 }] },
    ],
  ])('rejects %s', (_, value) => {
    expect(loadingSchema.safeParse(value).success).toBe(false);
  });
});
