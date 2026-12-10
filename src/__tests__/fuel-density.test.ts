import { describe, expect, it } from 'vitest';

import {
  type FuelDensity,
  findFuelDensityFromSpecificGravity,
  findFuelVolume,
  findFuelWeight,
  fuelDensityPresets,
} from '@/weight-and-balance.js';

const lbProfile = { weightUnit: 'lb' } as const;
const kgProfile = { weightUnit: 'kg' } as const;

// FAA-H-8083-1B, p. 9-18: "The fuel is computed at 6.8 lb/gal."
const jetAAt68: FuelDensity = {
  weight: 6.8,
  weightUnit: 'lb',
  volumeUnit: 'usGallon',
};

describe('fuelDensityPresets', () => {
  it('holds the standard densities and FAA Fig. 3-4 (p. 3-4)', () => {
    const perUsGallon = (weight: number) => ({
      weight,
      weightUnit: 'lb',
      volumeUnit: 'usGallon',
    });

    expect(fuelDensityPresets).toEqual({
      avgas: perUsGallon(6),
      jetA: perUsGallon(6.75),
      avgasAt32F: perUsGallon(6.14),
      avgasAt59F: perUsGallon(6.01),
      jetAAt32F: perUsGallon(6.75),
      jetAAt59F: perUsGallon(6.68),
    });
  });
});

describe('findFuelWeight', () => {
  it('weighs full tanks of AVGAS at 6 lb/gal (FAA Fig. 7-10, p. 7-7)', () => {
    // Fig. 7-6's 88 gal usable is 528.0 lb.
    expect(findFuelWeight(lbProfile, 88, fuelDensityPresets.avgas)).toBe(528);
  });

  it('weighs Jet A at 6.8 lb/gal (FAA p. 9-18)', () => {
    expect(findFuelWeight(lbProfile, 340, jetAAt68)).toBe(2312);
    expect(findFuelWeight(lbProfile, 20, jetAAt68)).toBe(136);
    expect(findFuelWeight(lbProfile, 100, jetAAt68)).toBe(680);
  });

  it('weighs Jet A at 6.75 lb/gal without rounding (FAA p. 9-14)', () => {
    // The handbook prints 2,633 lb for 390 gal.
    expect(findFuelWeight(lbProfile, 390, fuelDensityPresets.jetA)).toBe(
      2632.5,
    );
  });

  it('gives no weight for no fuel', () => {
    expect(findFuelWeight(lbProfile, 0, fuelDensityPresets.jetA)).toBe(0);
  });

  it('weighs liters in a kg profile', () => {
    // Ours: 100 l at 0.72 kg/l.
    const density: FuelDensity = {
      weight: 0.72,
      weightUnit: 'kg',
      volumeUnit: 'liter',
    };

    expect(findFuelWeight(kgProfile, 100, density)).toBe(72);
  });

  it('refuses a density in another weight unit than the profile', () => {
    expect(() =>
      findFuelWeight(kgProfile, 100, fuelDensityPresets.avgas),
    ).toThrow(
      new RangeError(
        "Density is in lb per usGallon; the profile's weight unit is kg",
      ),
    );
  });

  it.each([
    ['negative', -1],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s volume', (_, volume) => {
    expect(() =>
      findFuelWeight(lbProfile, volume, fuelDensityPresets.avgas),
    ).toThrow(RangeError);
  });
});

describe('findFuelVolume', () => {
  it('turns weight back into volume', () => {
    expect(findFuelVolume(lbProfile, 528, fuelDensityPresets.avgas)).toBe(88);
    expect(findFuelVolume(lbProfile, 2312, jetAAt68)).toBe(340);
    expect(findFuelVolume(lbProfile, 0, jetAAt68)).toBe(0);
  });

  it('refuses a density in another weight unit than the profile', () => {
    expect(() =>
      findFuelVolume(kgProfile, 528, fuelDensityPresets.avgas),
    ).toThrow(RangeError);
  });

  it.each([
    ['negative', -1],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s weight', (_, weight) => {
    expect(() =>
      findFuelVolume(lbProfile, weight, fuelDensityPresets.avgas),
    ).toThrow(RangeError);
  });
});

describe('findFuelDensityFromSpecificGravity', () => {
  it.each([
    // FAA p. 3-4: jet fuel at 0.81 weighs 6.76 lb/gal, at its nominal 0.82
    // 6.84 lb/gal.
    [0.81, 6.75945],
    [0.82, 6.8429],
    // FAA p. 9-14: Jet A at its nominal 0.812 weighs 6.8 lb/gal.
    [0.812, 6.77614],
  ])('gives %s times 8.345 lb per US gallon', (specificGravity, weight) => {
    const density = findFuelDensityFromSpecificGravity(specificGravity);

    expect(density.weight).toBeCloseTo(weight, 10);
    expect(density.weightUnit).toBe('lb');
    expect(density.volumeUnit).toBe('usGallon');
  });

  it('gives the density findFuelWeight takes', () => {
    const density = findFuelDensityFromSpecificGravity(0.82);

    expect(findFuelWeight(lbProfile, 100, density)).toBeCloseTo(684.29, 10);
  });

  it.each([
    ['zero', 0],
    ['negative', -0.8],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s specific gravity', (_, specificGravity) => {
    expect(() => findFuelDensityFromSpecificGravity(specificGravity)).toThrow(
      RangeError,
    );
  });
});
