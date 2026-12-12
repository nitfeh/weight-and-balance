import type { LoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';
import { type Violation, findViolations } from '@/violations.js';

/** Whether a loading is in balance in one envelope's category. */
export interface CategoryBalance {
  category: string;
  isInBalance: boolean;
}

/** Returns whether the loading is in balance in each envelope's category, in profile order. A category is out of balance when an error names it or names no category; warnings leave it in balance. Takes the violations findViolations returned, or the phases and loads to find them. */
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
  const violations = isViolationList(violationsOrPhases)
    ? violationsOrPhases
    : findViolations(profile, violationsOrPhases, loads);
  const errors = violations.filter(({ severity }) => severity === 'error');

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
