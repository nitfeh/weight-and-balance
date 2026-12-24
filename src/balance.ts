import { assertCgEnvelopes } from '@/assertions.js';
import { type CgPathCheck, checkCgPath } from '@/cg-path.js';
import { type LoadingPhases, findLoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';
import type { Loading } from '@/schemas/loading.js';
import { type Violation, findViolations } from '@/violations.js';

/** Whether a loading is in balance in one envelope's category, or with no `category`, on a profile with no CG envelope, for the whole aircraft. */
export interface CategoryBalance {
  category?: string;
  isInBalance: boolean;
}

/**
 * Returns whether the loading is in balance in each envelope's category, in profile order. A category is out of balance when an error names it, names no category, or names a category no envelope has, or when its CG path check, or one in a category no envelope has, has a stretch outside, gear down, gear up or lateral, that is not marked `isBeforeTakeoff`; warnings, and stretches in taxi, leave it in balance.
 * Takes the loading, and finds its phases, violations and CG path itself; or the violations findViolations returned with the CG path checks checkCgPath returned.
 * The forms that take the violations alone, or the phases and loads, can't see the CG path between the phases: they leave it out, so a loading whose CG leaves its limits in flight, as when a burn sequence empties a forward tank first, can be in balance by them. Use them only alongside checkCgPath.
 * On a profile with no CG envelope, returns one balance with no category, out of balance on any error or on any lateral path stretch outside that is not marked `isBeforeTakeoff`: it judges the weight, seat, station, combined, floor and aerodrome limits and the lateral envelopes, since the profile gives no CG range.
 * Throws a RangeError for any problem findLoadingPhases, findViolations or checkCgPath throws for, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one.
 */
export function findCategoryBalances(
  profile: AircraftProfile,
  loading: Loading,
): CategoryBalance[];
export function findCategoryBalances(
  profile: AircraftProfile,
  violations: readonly Violation[],
  pathChecks?: readonly CgPathCheck[],
): CategoryBalance[];
export function findCategoryBalances(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
): CategoryBalance[];
export function findCategoryBalances(
  profile: AircraftProfile,
  input: Loading | readonly Violation[] | LoadingPhases,
  pathChecksOrLoads: readonly CgPathCheck[] | readonly Load[] = [],
): CategoryBalance[] {
  assertCgEnvelopes(profile);
  let violations: readonly Violation[];
  let pathChecks: readonly CgPathCheck[] = [];
  if (isViolationList(input)) {
    violations = input;
    pathChecks = pathChecksOrLoads as readonly CgPathCheck[];
  } else if (isLoadingPhases(input)) {
    violations = findViolations(
      profile,
      input,
      pathChecksOrLoads as readonly Load[],
    );
  } else {
    violations = findViolations(
      profile,
      findLoadingPhases(profile, input),
      input.loads,
    );
    pathChecks = checkCgPath(profile, input);
  }
  const errors = violations.filter(({ severity }) => severity === 'error');

  if (profile.cgEnvelopes.length === 0) {
    return [
      {
        isInBalance:
          errors.length === 0 &&
          !pathChecks.some((check) => isOutsideInFlight(check)),
      },
    ];
  }

  const categories = new Set(
    profile.cgEnvelopes.map(({ category }) => category),
  );
  const isForCategory = (named: string, category: string) =>
    named === category || !categories.has(named);

  return profile.cgEnvelopes.map(({ category }) => ({
    category,
    isInBalance:
      !errors.some(
        (violation) =>
          !('category' in violation) ||
          isForCategory(violation.category, category),
      ) &&
      !pathChecks.some(
        (check) =>
          isForCategory(check.category, category) && isOutsideInFlight(check),
      ),
  }));
}

function isOutsideInFlight({
  stretchesOutside,
  lateralStretchesOutside = [],
}: CgPathCheck): boolean {
  return [...stretchesOutside, ...lateralStretchesOutside].some(
    ({ isBeforeTakeoff }) => isBeforeTakeoff === undefined,
  );
}

function isViolationList(
  value: Loading | readonly Violation[] | LoadingPhases,
): value is readonly Violation[] {
  return Array.isArray(value);
}

function isLoadingPhases(
  value: Loading | LoadingPhases,
): value is LoadingPhases {
  return 'zeroFuel' in value;
}
