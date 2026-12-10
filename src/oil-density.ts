import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { OilDensity } from '@/schemas/oil-density.js';

/** Oil densities in pounds: the FAA's 7.5 per US gallon, which is 1.875 per US quart (FAA p. 3-4). */
export const oilDensityPresets = {
  perUsQuart: { weight: 1.875, weightUnit: 'lb', volumeUnit: 'usQuart' },
  perUsGallon: { weight: 7.5, weightUnit: 'lb', volumeUnit: 'usGallon' },
} as const satisfies Record<string, OilDensity>;

/** Returns the weight of a volume of oil, in the density's volume unit, at that density. Throws a RangeError when the density's weight unit isn't the profile's, or the volume is negative or not finite. */
export function findOilWeight(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  volume: number,
  density: OilDensity,
): number {
  assertDensityFits(profile, density);
  assertAmount('Volume', volume);
  return volume * density.weight;
}

/** Returns the volume, in the density's volume unit, of a weight of oil at that density. Throws a RangeError when the density's weight unit isn't the profile's, or the weight is negative or not finite. */
export function findOilVolume(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  weight: number,
  density: OilDensity,
): number {
  assertDensityFits(profile, density);
  assertAmount('Weight', weight);
  return weight / density.weight;
}

function assertDensityFits(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  density: OilDensity,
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
