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

/** The aircraft's empty weight, moment and arm with a chosen set of optional equipment installed. */
export interface EmptyWeight {
  weight: number;
  moment: number;
  arm: number;
}

/** Returns the empty weight, moment and arm with the given optional equipment installed and the rest removed. Throws a RangeError for an id that names no item. */
export function findEmptyWeight(
  profile: AircraftProfile,
  installedEquipmentIds: readonly string[],
): EmptyWeight {
  const equipment = profile.optionalEquipment ?? [];
  const known = new Set(equipment.map(({ id }) => id));
  const unknown = installedEquipmentIds.find((id) => !known.has(id));

  if (unknown !== undefined) {
    throw new RangeError(`No optional equipment with id "${unknown}"`);
  }

  const installed = new Set(installedEquipmentIds);
  let weight = profile.basicEmptyWeight;
  let moment = profile.basicEmptyWeight * profile.basicEmptyArm;

  for (const item of equipment) {
    const isInstalled = installed.has(item.id);
    if (item.inBasicEmptyWeight && !isInstalled) {
      weight -= item.weight;
      moment -= item.weight * item.arm;
    } else if (!item.inBasicEmptyWeight && isInstalled) {
      weight += item.weight;
      moment += item.weight * item.arm;
    }
  }

  return { weight, moment, arm: moment / weight };
}

/** The aircraft's basic operating weight, moment and arm: the empty weight plus every station's fixed weight. */
export interface BasicOperatingWeight {
  weight: number;
  moment: number;
  arm: number;
}

/** Returns the basic operating weight, moment and arm with the given optional equipment installed. Throws a RangeError for an id that names no item. */
export function findBasicOperatingWeight(
  profile: AircraftProfile,
  installedEquipmentIds: readonly string[],
): BasicOperatingWeight {
  let { weight, moment } = findEmptyWeight(profile, installedEquipmentIds);

  for (const station of profile.stations) {
    if (station.type !== 'seatRow' && station.fixedWeight !== undefined) {
      weight += station.fixedWeight;
      moment += station.fixedWeight * station.arm;
    }
  }

  return { weight, moment, arm: moment / weight };
}
