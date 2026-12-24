import { assertCgEnvelopes } from '@/assertions.js';
import {
  findEnvelopePathStretches,
  findExhaustedPath,
  findLandingPath,
  findLateralPathStretches,
  findPathPoints,
} from '@/cg-path-stretches.js';
import type { LoadingPhase } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgPathOptions } from '@/schemas/cg-path.js';
import type { Loading } from '@/schemas/loading.js';

/** A point of the CG path: the loading after an amount of fuel used. */
export interface CgPathPoint extends LoadingPhase {
  fuelUsed: number;
}

/** A stretch of the CG path outside an envelope, between two amounts of fuel used. `isGearUp` marks a stretch with the landing gear retracted. `isBeforeTakeoff` marks a stretch that ends before takeoff, or at it from before it: in taxi, where a CG outside is a warning, as at the ramp. */
export interface CgPathStretch {
  status: 'forwardOfLimit' | 'aftOfLimit' | 'aboveEnvelope';
  fromFuelUsed: number;
  toFuelUsed: number;
  isGearUp?: true;
  isBeforeTakeoff?: true;
}

/** A stretch of the CG path whose lateral CG is outside a lateral envelope, between two amounts of fuel used, marked as a CgPathStretch is. */
export interface LateralCgPathStretch {
  status: 'leftOfLimit' | 'rightOfLimit' | 'aboveEnvelope';
  fromFuelUsed: number;
  toFuelUsed: number;
  isGearUp?: true;
  isBeforeTakeoff?: true;
}

/** The CG path checked against one envelope, and against the profile's lateral envelope in the same category, and any lateral envelope in a category no envelope has; on a profile with no CG envelope, against its lateral envelopes in one category. An empty `stretchesOutside`, and `lateralStretchesOutside` when present, means the path stays within them. */
export interface CgPathCheck {
  category: string;
  stretchesOutside: CgPathStretch[];
  lateralStretchesOutside?: LateralCgPathStretch[];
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
 * On a profile with a gear retraction moment change, the path from takeoff on is checked again with the landing gear retracted, as it is in flight, forward and aft of the limits; those stretches are marked `isGearUp`.
 * On a profile with a lateral envelope in the envelope's category, `lateralStretchesOutside` gives every stretch over which the lateral CG is outside it, the same way, gear up only for a lateral envelope in weight bands, whose limits move with the CG arm. A lateral envelope in a category no envelope has is checked for every envelope, so a misspelt category can't drop its limits; the stretches are listed one lateral envelope after another, in profile order.
 * A stretch that ends before takeoff, or at it from before it, is marked `isBeforeTakeoff`: there, as at the ramp, a CG outside is a warning.
 * With `toFuelExhausted`, the path goes on past the last landing until no usable fuel is left, as holding or the reserve fuel can take it: fuel burns by the burn sequence, each step burning at most what its tanks hold, then from every tank together, or with no burn sequence from every tank in proportion to its usable fuel.
 * Past the destination's landing, where a tank's fuel, with its ballast fuel, is below its moment table's lowest row, the table gives no moment, so the path there is checked only where the tank reaches that row and where it is empty; a point checked on its own and outside is a stretch from its fuel used to the same.
 * Before takeoff, a weight above an envelope's maximum weight is checked against the CG limits at that maximum weight, as the ramp is, and all the way when the loading has an external load on a profile with a maximum external-load gross weight and the envelope's maximum weight is at or above both maximum takeoff and maximum landing weight; when maximum landing weight is lower, the path may show an envelope outside at landing that the landing check holds at its top. A point on a limit is within.
 * On a profile with no CG envelope, the profile gives no CG range: returns one check for each category of its lateral envelopes, in profile order, with no `stretchesOutside` and the stretches outside every lateral envelope in that category, or an empty list when it has no lateral envelope.
 * Throws a RangeError for any problem findLoadingPhases throws for, when a burn sequence step ends with a tank below its moment table, when a tank's fuel passes below its moment table before the destination's landing, on a profile with lateral envelopes but no lateral data, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one.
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
  const takeoffFuelUsed = loading.startAndTaxiFuel;
  const lateralEnvelopes = profile.lateralEnvelopes ?? [];
  const categories = new Set(
    profile.cgEnvelopes.map(({ category }) => category),
  );

  if (profile.cgEnvelopes.length === 0) {
    const lateralCategories = new Set(
      lateralEnvelopes.map(({ category }) => category),
    );
    return [...lateralCategories].map((category): CgPathCheck => ({
      category,
      stretchesOutside: [],
      lateralStretchesOutside: lateralEnvelopes
        .filter((lateral) => lateral.category === category)
        .flatMap((lateral) =>
          findLateralPathStretches(profile, lateral, runs, takeoffFuelUsed),
        ),
    }));
  }

  return profile.cgEnvelopes.map((envelope) => {
    const check: CgPathCheck = {
      category: envelope.category,
      stretchesOutside: findEnvelopePathStretches(
        profile,
        envelope,
        runs,
        takeoffFuelUsed,
      ),
    };
    const matching = lateralEnvelopes.find(
      ({ category }) => category === envelope.category,
    );
    const laterals = lateralEnvelopes.filter(
      (lateral) => lateral === matching || !categories.has(lateral.category),
    );
    if (laterals.length > 0) {
      check.lateralStretchesOutside = laterals.flatMap((lateral) =>
        findLateralPathStretches(profile, lateral, runs, takeoffFuelUsed),
      );
    }
    return check;
  });
}
