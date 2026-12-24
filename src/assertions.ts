import { isCgRangeOptional } from '@/aircraft-profile.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { VolumeUnit, WeightUnit } from '@/schemas/units.js';

/** Throws a RangeError when the amount is negative or not finite. */
export function assertAmount(name: string, amount: number): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(`${name} ${amount} is not zero or more`);
  }
}

/** Throws a RangeError when the value is NaN or infinite. */
export function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} ${value} is not a finite number`);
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

/** Returns a phase's lateral CG arm, or throws a RangeError when it has none, as on a profile with lateral envelopes but no lateral data. */
export function assertLateralArm(lateralArm: number | undefined): number {
  if (lateralArm === undefined) {
    throw new RangeError(
      'The profile has lateral envelopes but the phase has no lateral CG',
    );
  }
  return lateralArm;
}

/** Throws a RangeError when the profile has no CG envelope and its aircraft is not one that may have no CG range. */
export function assertCgEnvelopes(
  profile: Pick<
    AircraftProfile,
    'cgEnvelopes' | 'aircraftCategory' | 'lighterThanAirClass'
  >,
): void {
  if (profile.cgEnvelopes.length === 0 && !isCgRangeOptional(profile)) {
    throw new RangeError(
      'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
    );
  }
}

/** Throws a RangeError when the profile has no envelope in the category, or with no category, when the profile has an envelope or assertCgEnvelopes throws. */
export function assertCategory(
  profile: Pick<
    AircraftProfile,
    'cgEnvelopes' | 'aircraftCategory' | 'lighterThanAirClass'
  >,
  category: string | undefined,
): void {
  if (category === undefined) {
    if (profile.cgEnvelopes.length > 0) {
      throw new RangeError('The profile has CG envelopes; give a category');
    }
    assertCgEnvelopes(profile);
    return;
  }
  if (!profile.cgEnvelopes.some((envelope) => envelope.category === category)) {
    throw new RangeError(`No envelope in category "${category}"`);
  }
}
