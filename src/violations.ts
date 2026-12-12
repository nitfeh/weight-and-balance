import { findCgLimits, findEnvelopeMaxWeight } from '@/cg-envelope.js';
import { findGearUpPhases } from '@/gear-retraction.js';
import type { LoadingPhaseName, LoadingPhases } from '@/loading-phases.js';
import { checkLoadingPhases } from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { Load } from '@/schemas/load.js';
import { checkStationWeights } from '@/station-checks.js';

/** How serious a violation is. CG outside an envelope at zero fuel or ramp is a `warning`; every other violation is an `error`. */
export type ViolationSeverity = 'error' | 'warning';

/** A phase's weight above its maximum. `excess` is the weight minus the maximum. */
export interface PhaseWeightViolation {
  code: 'overMaxWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  excess: number;
}

/** A phase outside an envelope. Above the envelope's top, `limit` and `actual` are weights; forward or aft of a limit, they are CG arms. `excess` is how far past the limit, always positive. `isGearUp` marks a takeoff or landing CG out of limits with the landing gear retracted. */
export interface EnvelopeViolation {
  code: 'aboveEnvelope' | 'forwardOfLimit' | 'aftOfLimit';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  category: string;
  limit: number;
  actual: number;
  excess: number;
  isGearUp?: true;
}

/** A station's weight above its maximum. `excess` is the weight minus the maximum. */
export interface StationWeightViolation {
  code: 'overStationMaxWeight';
  severity: ViolationSeverity;
  stationId: string;
  limit: number;
  actual: number;
  excess: number;
}

/** The weight across a combined limit's stations above its maximum. `excess` is the weight minus the maximum. */
export interface CombinedLimitViolation {
  code: 'overCombinedMaxWeight';
  severity: ViolationSeverity;
  combinedLimitId: string;
  limit: number;
  actual: number;
  excess: number;
}

/** A broken limit. */
export type Violation =
  | PhaseWeightViolation
  | EnvelopeViolation
  | StationWeightViolation
  | CombinedLimitViolation;

/** What kind of limit a violation breaks. */
export type ViolationCode = Violation['code'];

const phaseNames: readonly LoadingPhaseName[] = [
  'zeroFuel',
  'ramp',
  'takeoff',
  'landing',
];

/** Returns every broken limit: for each phase in flight order, its maximum weight and then each envelope in profile order, and at takeoff and landing, when the profile has a gear retraction moment change, each envelope's CG limits again with the gear retracted; then each station and each combined limit in profile order. A phase's weight is not checked at zero fuel when the profile has no maximum zero-fuel weight. A ramp weight above an envelope's top is checked against the CG limits at that top. An empty list means every limit holds. */
export function findViolations(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
): Violation[] {
  const phaseChecks = checkLoadingPhases(profile, phases);
  const gearUpPhases =
    profile.gearRetractionMomentChange === undefined
      ? undefined
      : findGearUpPhases(profile, phases);
  const violations: Violation[] = [];

  for (const phase of phaseNames) {
    const { weight, arm } = phases[phase];
    const check = phaseChecks[phase];

    if (
      !check.isWithinMaxWeight &&
      (phase !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined)
    ) {
      violations.push({
        code: 'overMaxWeight',
        severity: 'error',
        phase,
        limit: check.maxWeight,
        actual: weight,
        excess: -check.weightMargin,
      });
    }

    const severity: ViolationSeverity =
      phase === 'zeroFuel' || phase === 'ramp' ? 'warning' : 'error';

    profile.cgEnvelopes.forEach((envelope, index) => {
      const envelopeCheck = check.envelopes[index];
      if (envelopeCheck === undefined || envelopeCheck.status === 'within') {
        return;
      }

      const { category, status } = envelopeCheck;
      const maxWeight = findEnvelopeMaxWeight(envelope);

      if (status === 'aboveEnvelope') {
        violations.push({
          code: status,
          severity,
          phase,
          category,
          limit: maxWeight,
          actual: weight,
          excess: weight - maxWeight,
        });
        return;
      }

      const checkedWeight =
        phase === 'ramp' ? Math.min(weight, maxWeight) : weight;
      const violation = findCgLimitViolation(
        envelope,
        phase,
        severity,
        checkedWeight,
        arm,
      );
      if (violation !== undefined) {
        violations.push(violation);
      }
    });

    if (
      gearUpPhases !== undefined &&
      (phase === 'takeoff' || phase === 'landing')
    ) {
      const gearUp = gearUpPhases[phase];
      for (const envelope of profile.cgEnvelopes) {
        const violation = findCgLimitViolation(
          envelope,
          phase,
          severity,
          gearUp.weight,
          gearUp.arm,
        );
        if (violation !== undefined) {
          violations.push({ ...violation, isGearUp: true });
        }
      }
    }
  }

  const stationChecks = checkStationWeights(profile, loads);

  for (const station of stationChecks.stations) {
    if (!station.isWithinMaxWeight) {
      violations.push({
        code: 'overStationMaxWeight',
        severity: 'error',
        stationId: station.stationId,
        limit: station.maxWeight,
        actual: station.weight,
        excess: -station.weightMargin,
      });
    }
  }

  for (const combinedLimit of stationChecks.combinedLimits) {
    if (!combinedLimit.isWithinMaxWeight) {
      violations.push({
        code: 'overCombinedMaxWeight',
        severity: 'error',
        combinedLimitId: combinedLimit.combinedLimitId,
        limit: combinedLimit.maxWeight,
        actual: combinedLimit.weight,
        excess: -combinedLimit.weightMargin,
      });
    }
  }

  return violations;
}

function findCgLimitViolation(
  envelope: CgEnvelope,
  phase: LoadingPhaseName,
  severity: ViolationSeverity,
  weight: number,
  arm: number,
): EnvelopeViolation | undefined {
  const limits = findCgLimits(envelope, weight);
  if (limits === undefined) {
    return undefined;
  }

  const { category } = envelope;
  if (arm < limits.forwardArm) {
    return {
      code: 'forwardOfLimit',
      severity,
      phase,
      category,
      limit: limits.forwardArm,
      actual: arm,
      excess: limits.forwardArm - arm,
    };
  }
  if (arm > limits.aftArm) {
    return {
      code: 'aftOfLimit',
      severity,
      phase,
      category,
      limit: limits.aftArm,
      actual: arm,
      excess: arm - limits.aftArm,
    };
  }
  return undefined;
}
