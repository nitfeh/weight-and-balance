import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { VolumeUnit, WeightUnit } from '@/schemas/units.js';

/** Throws a RangeError when the amount is negative or not finite. */
export function assertAmount(name: string, amount: number): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(`${name} ${amount} is not zero or more`);
  }
}

/** Throws a RangeError when the density's weight unit isn't the profile's. */
export function assertDensityFits(
  profile: Pick<AircraftProfile, 'weightUnit'>,
  density: { weightUnit: WeightUnit; volumeUnit: VolumeUnit },
): void {
  if (density.weightUnit !== profile.weightUnit) {
    throw new RangeError(
      `Density is in ${density.weightUnit} per ${density.volumeUnit}; the profile's weight unit is ${profile.weightUnit}`,
    );
  }
}
