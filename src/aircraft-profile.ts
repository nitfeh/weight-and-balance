import { findLimitLineValue } from '@/limit-line.js';
import { toMaxLandingWeightLinePoints } from '@/max-landing-weight-line.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { MaxLandingWeightLine } from '@/schemas/max-landing-weight-line.js';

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

/** Returns a maximum landing weight line's weight at a CG arm. */
export function findMaxLandingWeightOnLine(
  line: MaxLandingWeightLine,
  arm: number,
): number {
  return findLimitLineValue(toMaxLandingWeightLinePoints(line), arm);
}

/** Whether the profile has lateral data: a basic empty lateral arm, with which every station, fuel tank and optional equipment item needs a lateral arm. */
export function hasLateralData(profile: AircraftProfile): boolean {
  return profile.basicEmptyLateralArm !== undefined;
}

/** A station, fuel tank or optional equipment item with no lateral arm. */
export interface PartMissingLateralArm {
  list: 'stations' | 'fuelTanks' | 'optionalEquipment';
  id: string;
}

/** Returns every station, fuel tank and optional equipment item with no lateral arm, in that order and in profile order within each list. */
export function findPartsMissingLateralArm(
  profile: AircraftProfile,
): PartMissingLateralArm[] {
  const lists = [
    ['stations', profile.stations],
    ['fuelTanks', profile.fuelTanks],
    ['optionalEquipment', profile.optionalEquipment ?? []],
  ] as const;

  return lists.flatMap(([list, parts]) =>
    parts
      .filter(({ lateralArm }) => lateralArm === undefined)
      .map(({ id }) => ({ list, id })),
  );
}

function assertLateralArms(profile: AircraftProfile): void {
  if (!hasLateralData(profile)) {
    return;
  }
  const [missing] = findPartsMissingLateralArm(profile);
  if (missing !== undefined) {
    throw new RangeError(
      `The profile has lateral data, but "${missing.id}" in ${missing.list} has no lateral arm`,
    );
  }
}

/** The aircraft's empty weight, moment and arm with a chosen set of optional equipment installed. On a profile with lateral data, also the lateral moment and lateral arm. */
export interface EmptyWeight {
  weight: number;
  moment: number;
  arm: number;
  lateralMoment?: number;
  lateralArm?: number;
}

/** Returns the empty weight, moment and arm with the given optional equipment installed and the rest removed, and on a profile with lateral data the lateral moment and lateral arm. Throws a RangeError for an id that names no item, and for a part with no lateral arm on a profile with lateral data. */
export function findEmptyWeight(
  profile: AircraftProfile,
  installedEquipmentIds: readonly string[],
): EmptyWeight {
  assertLateralArms(profile);
  const equipment = profile.optionalEquipment ?? [];
  const known = new Set(equipment.map(({ id }) => id));
  const unknown = installedEquipmentIds.find((id) => !known.has(id));

  if (unknown !== undefined) {
    throw new RangeError(`No optional equipment with id "${unknown}"`);
  }

  const installed = new Set(installedEquipmentIds);
  let weight = profile.basicEmptyWeight;
  let moment = profile.basicEmptyWeight * profile.basicEmptyArm;
  let lateralMoment =
    profile.basicEmptyWeight * (profile.basicEmptyLateralArm ?? 0);

  for (const item of equipment) {
    const isInstalled = installed.has(item.id);
    if (item.inBasicEmptyWeight && !isInstalled) {
      weight -= item.weight;
      moment -= item.weight * item.arm;
      lateralMoment -= item.weight * (item.lateralArm ?? 0);
    } else if (!item.inBasicEmptyWeight && isInstalled) {
      weight += item.weight;
      moment += item.weight * item.arm;
      lateralMoment += item.weight * (item.lateralArm ?? 0);
    }
  }

  return toWeightAndBalance(profile, weight, moment, lateralMoment);
}

/** The aircraft's basic operating weight, moment and arm: the empty weight plus every station's fixed weight. On a profile with lateral data, also the lateral moment and lateral arm. */
export interface BasicOperatingWeight {
  weight: number;
  moment: number;
  arm: number;
  lateralMoment?: number;
  lateralArm?: number;
}

/** Returns the basic operating weight, moment and arm with the given optional equipment installed, and on a profile with lateral data the lateral moment and lateral arm. Throws a RangeError for an id that names no item, and for a part with no lateral arm on a profile with lateral data. */
export function findBasicOperatingWeight(
  profile: AircraftProfile,
  installedEquipmentIds: readonly string[],
): BasicOperatingWeight {
  const empty = findEmptyWeight(profile, installedEquipmentIds);
  let { weight, moment } = empty;
  let lateralMoment = empty.lateralMoment ?? 0;

  for (const station of profile.stations) {
    if ('fixedWeight' in station && station.fixedWeight !== undefined) {
      weight += station.fixedWeight;
      moment += station.fixedWeight * station.arm;
      lateralMoment += station.fixedWeight * (station.lateralArm ?? 0);
    }
  }

  return toWeightAndBalance(profile, weight, moment, lateralMoment);
}

function toWeightAndBalance(
  profile: AircraftProfile,
  weight: number,
  moment: number,
  lateralMoment: number,
): EmptyWeight {
  const result = { weight, moment, arm: moment / weight };
  return hasLateralData(profile)
    ? { ...result, lateralMoment, lateralArm: lateralMoment / weight }
    : result;
}

/** Whether the profile's aircraft may have no CG range, so no CG envelope: a weight-shift-control aircraft, a powered parachute or a balloon (FAA-H-8083-1B p. 1‑6). */
export function isCgRangeOptional(
  profile: Pick<AircraftProfile, 'aircraftCategory' | 'lighterThanAirClass'>,
): boolean {
  switch (profile.aircraftCategory) {
    case 'weightShiftControl':
    case 'poweredParachute':
      return true;
    case 'lighterThanAir':
      return profile.lighterThanAirClass === 'balloon';
    default:
      return false;
  }
}
