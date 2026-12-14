import { findEmptyWeight } from '@/aircraft-profile.js';
import type { CgMargins } from '@/cg-envelope.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { EmptyWeightCgRange } from '@/schemas/empty-weight-cg-range.js';

/** The empty-weight CG against the profile's empty-weight CG range. `cgMargins` are positive within, negative outside and zero on a limit. Within the range, no legal loading can put the CG out of limits (FAA p. 7-6). */
export interface EmptyWeightCgRangeCheck {
  forwardArm: number;
  aftArm: number;
  arm: number;
  cgMargins: CgMargins;
  isWithinRange: boolean;
}

/** Checks the empty-weight CG, with the given optional equipment installed and the rest removed, against the profile's empty-weight CG range, comparing exactly. An item in basic empty weight that is not listed counts as removed, so after a weighing the list names every item installed when it was weighed. Returns undefined when the profile has no range. Throws a RangeError for an id that names no item, and for a part with no lateral arm on a profile with lateral data. */
export function checkEmptyWeightCgRange(
  profile: AircraftProfile,
  installedEquipmentIds: readonly string[],
): EmptyWeightCgRangeCheck | undefined {
  const range = profile.emptyWeightCgRange;
  if (range === undefined) {
    return undefined;
  }

  const { arm } = findEmptyWeight(profile, installedEquipmentIds);
  return checkEmptyWeightCgAgainstRange(arm, range);
}

/** Checks an empty-weight CG arm, such as a weighing's, against an empty-weight CG range, comparing exactly. */
export function checkEmptyWeightCgAgainstRange(
  arm: number,
  range: EmptyWeightCgRange,
): EmptyWeightCgRangeCheck {
  return {
    forwardArm: range.forwardArm,
    aftArm: range.aftArm,
    arm,
    cgMargins: {
      forward: arm - range.forwardArm,
      aft: range.aftArm - arm,
    },
    isWithinRange: arm >= range.forwardArm && arm <= range.aftArm,
  };
}
