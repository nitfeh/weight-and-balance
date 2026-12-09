import type { AircraftProfile } from './schemas/aircraft-profile.js';

/** The four maximum weights, with every limit present. */
export interface WeightLimits {
  maxRampWeight: number;
  maxTakeoffWeight: number;
  maxLandingWeight: number;
  maxZeroFuelWeight: number;
}

/** Returns the profile's maximum weights, using maximum takeoff weight when there is no zero-fuel limit. */
export function resolveWeightLimits(profile: AircraftProfile): WeightLimits {
  return {
    maxRampWeight: profile.maxRampWeight,
    maxTakeoffWeight: profile.maxTakeoffWeight,
    maxLandingWeight: profile.maxLandingWeight,
    maxZeroFuelWeight: profile.maxZeroFuelWeight ?? profile.maxTakeoffWeight,
  };
}
