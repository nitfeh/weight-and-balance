import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { FuelDensity } from '@/schemas/fuel-density.js';

/** Fuel densities in pounds per US gallon: the standard 6.0 for AVGAS and 6.75 for Jet A, and the FAA's figures for AVGAS and Jet A at 32 °F and 59 °F (FAA Fig. 3-4). */
export const fuelDensityPresets = {
  avgas: { weight: 6, weightUnit: 'lb', volumeUnit: 'usGallon' },
  jetA: { weight: 6.75, weightUnit: 'lb', volumeUnit: 'usGallon' },
  avgasAt32F: { weight: 6.14, weightUnit: 'lb', volumeUnit: 'usGallon' },
  avgasAt59F: { weight: 6.01, weightUnit: 'lb', volumeUnit: 'usGallon' },
  jetAAt32F: { weight: 6.75, weightUnit: 'lb', volumeUnit: 'usGallon' },
  jetAAt59F: { weight: 6.68, weightUnit: 'lb', volumeUnit: 'usGallon' },
} as const satisfies Record<string, FuelDensity>;

/** Returns the weight of a volume of fuel, in the density's volume unit, at that density. Throws a RangeError when the density's weight unit isn't the profile's, or the volume is negative or not finite. */
export function findFuelWeight(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  volume: number,
  density: FuelDensity,
): number {
  assertDensityFits(profile, density);
  assertAmount('Volume', volume);
  return volume * density.weight;
}

/** Returns the volume, in the density's volume unit, of a weight of fuel at that density. Throws a RangeError when the density's weight unit isn't the profile's, or the weight is negative or not finite. */
export function findFuelVolume(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  weight: number,
  density: FuelDensity,
): number {
  assertDensityFits(profile, density);
  assertAmount('Weight', weight);
  return weight / density.weight;
}

/** Returns the density in pounds per US gallon of fuel with a specific gravity: the specific gravity times 8.345, the weight of a gallon of water (FAA p. 3-4). Throws a RangeError when the specific gravity isn't positive and finite. */
export function findFuelDensityFromSpecificGravity(
  specificGravity: number,
): FuelDensity {
  if (!Number.isFinite(specificGravity) || specificGravity <= 0) {
    throw new RangeError(
      `Specific gravity ${specificGravity} is not a positive number`,
    );
  }

  return {
    weight: specificGravity * 8.345,
    weightUnit: 'lb',
    volumeUnit: 'usGallon',
  };
}

function assertDensityFits(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  density: FuelDensity,
): void {
  if (density.weightUnit !== profile.weightUnit) {
    throw new RangeError(
      `Density is in ${density.weightUnit} per ${density.volumeUnit}; the profile's weight unit is ${profile.weightUnit}`,
    );
  }
}

function assertAmount(name: string, amount: number): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(`${name} ${amount} is not zero or more`);
  }
}
