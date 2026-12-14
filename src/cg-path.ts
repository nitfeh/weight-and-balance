import { assertCgEnvelopes } from '@/assertions.js';
import { findEnvelopeMaxWeight } from '@/cg-envelope.js';
import {
  findExhaustedPath,
  findLandingPath,
  findPathPoints,
  findStretchesOutside,
} from '@/cg-path-stretches.js';
import { isCheckedAtEnvelopeTop } from '@/external-load.js';
import type { LoadingPhase } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgPathOptions } from '@/schemas/cg-path.js';
import type { Loading } from '@/schemas/loading.js';

/** A point of the CG path: the loading after an amount of fuel used. */
export interface CgPathPoint extends LoadingPhase {
  fuelUsed: number;
}

/** A stretch of the CG path outside an envelope, between two amounts of fuel used. */
export interface CgPathStretch {
  status: 'forwardOfLimit' | 'aftOfLimit' | 'aboveEnvelope';
  fromFuelUsed: number;
  toFuelUsed: number;
}

/** The CG path checked against one envelope. An empty `stretchesOutside` means the path stays within it. */
export interface CgPathCheck {
  category: string;
  stretchesOutside: CgPathStretch[];
}

/** Returns the loading from ramp to landing, or on to the farthest destination alternate's landing when the loading has alternates, at every point where the way fuel comes out changes: takeoff, landing, each alternate's landing, the end of each burn sequence step, and each moment table row a tank's fuel reaches. Fuel used rises from point to point, and weight and moment change in a straight line between neighbouring points. Throws a RangeError for any problem findLoadingPhases throws for, and when a tank's fuel passes below its moment table on the way to empty, past the destination's landing too, where checkCgPath checks the path on either side. */
export function findCgPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathPoint[] {
  return findPathPoints(profile, loading);
}

/**
 * Checks the CG path against each envelope, in profile order, giving every stretch of fuel used over which it is outside, in order of fuel used. The path is findCgPath's, to the last landing: the destination's, or the farthest destination alternate's, whose CG is checked at its planned alternate fuel.
 * With `toFuelExhausted`, the path goes on past the last landing until no usable fuel is left, as holding or the reserve fuel can take it: fuel burns by the burn sequence, each step burning at most what its tanks hold, then from every tank together, or with no burn sequence from every tank in proportion to its usable fuel.
 * Past the destination's landing, where a tank's fuel, with its ballast fuel, is below its moment table's lowest row, the table gives no moment, so the path there is checked only where the tank reaches that row and where it is empty; a point checked on its own and outside is a stretch from its fuel used to the same.
 * Before takeoff, a weight above an envelope's maximum weight is checked against the CG limits at that maximum weight, as the ramp is, and all the way when the loading has an external load on a profile with a maximum external-load gross weight and the envelope's maximum weight is at or above both maximum takeoff and maximum landing weight; when maximum landing weight is lower, the path may show an envelope outside at landing that the landing check holds at its top. A point on a limit is within.
 * On a profile with no CG envelope, returns an empty list: the profile gives no CG range.
 * Throws a RangeError for any problem findLoadingPhases throws for, when a burn sequence step ends with a tank below its moment table, when a tank's fuel passes below its moment table before the destination's landing, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one.
 */
export function checkCgPath(
  profile: AircraftProfile,
  loading: Loading,
  { toFuelExhausted = false }: CgPathOptions = {},
): CgPathCheck[] {
  assertCgEnvelopes(profile);
  const runs = toFuelExhausted
    ? findExhaustedPath(profile, loading)
    : findLandingPath(profile, loading);
  const ramp = runs[0]?.[0];

  return profile.cgEnvelopes.map((envelope) => {
    const isAtTopInFlight =
      ramp !== undefined &&
      isCheckedAtEnvelopeTop(
        profile,
        ramp,
        findEnvelopeMaxWeight(envelope),
        Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
      );
    return {
      category: envelope.category,
      stretchesOutside: runs.flatMap((run) =>
        findStretchesOutside(
          envelope,
          run,
          loading.startAndTaxiFuel,
          isAtTopInFlight,
        ),
      ),
    };
  });
}
