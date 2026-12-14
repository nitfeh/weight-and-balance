import { assertCgEnvelopes } from '@/assertions.js';
import type { LoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';
import { type Violation, findViolations } from '@/violations.js';

/** Whether a loading is in balance in one envelope's category, or with no `category`, on a profile with no CG envelope, for the whole aircraft. */
export interface CategoryBalance {
  category?: string;
  isInBalance: boolean;
}

/** Returns whether the loading is in balance in each envelope's category, in profile order. A category is out of balance when an error names it or names no category; warnings leave it in balance. On a profile with no CG envelope, returns one balance with no category, out of balance on any error: it judges the weight, seat, station, combined, floor and aerodrome limits, since the profile gives no CG range. Takes the violations findViolations returned, or the phases and loads to find them. Throws a RangeError on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one. */
export function findCategoryBalances(
  profile: AircraftProfile,
  violations: readonly Violation[],
): CategoryBalance[];
export function findCategoryBalances(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
): CategoryBalance[];
export function findCategoryBalances(
  profile: AircraftProfile,
  violationsOrPhases: readonly Violation[] | LoadingPhases,
  loads: readonly Load[] = [],
): CategoryBalance[] {
  assertCgEnvelopes(profile);
  const violations = isViolationList(violationsOrPhases)
    ? violationsOrPhases
    : findViolations(profile, violationsOrPhases, loads);
  const errors = violations.filter(({ severity }) => severity === 'error');

  if (profile.cgEnvelopes.length === 0) {
    return [{ isInBalance: errors.length === 0 }];
  }

  return profile.cgEnvelopes.map(({ category }) => ({
    category,
    isInBalance: !errors.some(
      (violation) =>
        !('category' in violation) || violation.category === category,
    ),
  }));
}

function isViolationList(
  value: readonly Violation[] | LoadingPhases,
): value is readonly Violation[] {
  return Array.isArray(value);
}
