import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type OilDensity,
  findBasicOperatingWeight,
  findOilVolume,
  findOilWeight,
  oilDensityPresets,
} from '@/weight-and-balance.js';

const lbProfile = { weightUnit: 'lb' } as const;
const kgProfile = { weightUnit: 'kg' } as const;
const { perUsQuart, perUsGallon } = oilDensityPresets;

describe('oilDensityPresets', () => {
  it('holds the FAA figure of 7.5 lb/gal, also as lb/qt (FAA p. 3-4)', () => {
    expect(oilDensityPresets).toEqual({
      perUsQuart: { weight: 1.875, weightUnit: 'lb', volumeUnit: 'usQuart' },
      perUsGallon: { weight: 7.5, weightUnit: 'lb', volumeUnit: 'usGallon' },
    });
  });
});

describe('findOilWeight', () => {
  it.each([
    // FAA Fig. 5-1 (p. 5-2): "Oil capacity 12 qt (−15)".
    ['Fig. 5-1', 12, 22.5],
    // FAA Fig. 6-1 (p. 6-2): "Oil 24 quarts (12 quarts in each engine)".
    ['Fig. 6-1', 24, 45],
    // FAA p. 2-6, a TCDS excerpt: "8 quarts at 76.2 in".
    ['the p. 2-6 TCDS excerpt', 8, 15],
    // FAA Fig. 8-2 (p. 8-2), a helicopter: "Oil capacity 4.3 qt".
    ['Fig. 8-2', 4.3, 8.0625],
  ])('weighs the oil of FAA %s', (_, quarts, weight) => {
    expect(findOilWeight(lbProfile, quarts, perUsQuart)).toBe(weight);
  });

  it('gives the same weight per gallon as per quart', () => {
    expect(findOilWeight(lbProfile, 3, perUsGallon)).toBe(22.5);
  });

  it('gives no weight for no oil', () => {
    expect(findOilWeight(lbProfile, 0, perUsQuart)).toBe(0);
  });

  it('weighs liters in a kg profile', () => {
    // Ours: 5 l at 0.88 kg/l.
    const density: OilDensity = {
      weight: 0.88,
      weightUnit: 'kg',
      volumeUnit: 'liter',
    };

    expect(findOilWeight(kgProfile, 5, density)).toBe(4.4);
  });

  it('refuses a density in another weight unit than the profile', () => {
    expect(() => findOilWeight(kgProfile, 12, perUsQuart)).toThrow(
      new RangeError(
        "Density is in lb per usQuart; the profile's weight unit is kg",
      ),
    );
  });

  it.each([
    ['negative', -1],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s volume', (_, volume) => {
    expect(() => findOilWeight(lbProfile, volume, perUsQuart)).toThrow(
      RangeError,
    );
  });

  it('gives the fixed weight of an oil station', () => {
    // FAA Fig. 5-3 (p. 5-3): 1,874 lb at 36.1, 67,651.4 lb-in. Adding Fig.
    // 5-1's 12 qt of oil at −15 as a station is ours; the figure leaves it out.
    // The 3,100 lb limits and 2,950 lb landing weight are Fig. 5-1's; the
    // envelope's arms are ours.
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1874,
      basicEmptyArm: 36.1,
      oilInEmptyWeight: 'undrainable',
      maxRampWeight: 3100,
      maxTakeoffWeight: 3100,
      maxLandingWeight: 2950,
      stations: [
        {
          type: 'aircraftItem',
          id: 'oil',
          arm: -15,
          contents: 'oil',
          fixedWeight: findOilWeight(lbProfile, 12, perUsQuart),
        },
      ],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 3100, arm: 37 }],
          aftLimits: [{ weight: 3100, arm: 47.5 }],
        },
      ],
    };

    const basicOperating = findBasicOperatingWeight(profile, []);

    expect(basicOperating.weight).toBe(1896.5);
    expect(basicOperating.moment).toBeCloseTo(67313.9, 10);
  });
});

describe('findOilVolume', () => {
  it('turns weight back into volume', () => {
    expect(findOilVolume(lbProfile, 22.5, perUsQuart)).toBe(12);
    expect(findOilVolume(lbProfile, 45, perUsGallon)).toBe(6);
    expect(findOilVolume(lbProfile, 0, perUsQuart)).toBe(0);
  });

  it('refuses a density in another weight unit than the profile', () => {
    expect(() => findOilVolume(kgProfile, 22.5, perUsQuart)).toThrow(
      RangeError,
    );
  });

  it.each([
    ['negative', -1],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s weight', (_, weight) => {
    expect(() => findOilVolume(lbProfile, weight, perUsQuart)).toThrow(
      new RangeError(`Weight ${weight} is not zero or more`),
    );
  });
});
