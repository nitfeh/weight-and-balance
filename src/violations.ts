import { assertLateralArm } from '@/assertions.js';
import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findUncurtailedCgLimits,
} from '@/cg-envelope.js';
import {
  findWeightOnLandingGear,
  isCheckedAtEnvelopeTop,
} from '@/external-load.js';
import { findGearUpPhases } from '@/gear-retraction.js';
import {
  findLateralEnvelopeMaxWeight,
  findLateralLimits,
  isLateralBandEnvelope,
} from '@/lateral-envelope.js';
import type { LoadingPhaseName, LoadingPhases } from '@/loading-phases.js';
import { checkLoadingPhases } from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Load } from '@/schemas/load.js';
import { checkStationWeights } from '@/station-checks.js';

/** How serious a violation is. CG outside an envelope or a lateral envelope at zero fuel or ramp is a `warning`; every other violation is an `error`. */
export type ViolationSeverity = 'error' | 'warning';

/** A phase's weight above its maximum. `actual` is the weight on the landing gear, which leaves out external loads on a profile with a maximum external-load gross weight. `excess` is the weight minus the maximum. */
export interface PhaseWeightViolation {
  code: 'overMaxWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  excess: number;
}

/** A takeoff or landing weight, external load included, above the maximum external-load gross weight. `excess` is the weight minus the maximum. */
export interface ExternalLoadGrossWeightViolation {
  code: 'overMaxExternalLoadGrossWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  excess: number;
}

/** A phase outside an envelope. Above the envelope's top, `limit` and `actual` are weights; forward or aft of a limit, they are CG arms. `excess` is how far past the limit, always positive. On a curtailed envelope, `limit` is the curtailed limit and `uncurtailedLimit` the manufacturer's. `isGearUp` marks a takeoff or landing CG out of limits with the landing gear retracted. */
export interface EnvelopeViolation {
  code: 'aboveEnvelope' | 'forwardOfLimit' | 'aftOfLimit';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  category: string;
  limit: number;
  uncurtailedLimit?: number;
  actual: number;
  excess: number;
  isGearUp?: true;
}

/** A phase outside a lateral envelope. Above the lateral envelope's top, `limit` and `actual` are weights; left or right of a limit, they are lateral CG arms. `excess` is how far past the limit, always positive. `isGearUp` marks a takeoff or landing lateral CG out of limits with the landing gear retracted, which only weight bands check, since their limits move with the longitudinal CG. */
export interface LateralEnvelopeViolation {
  code: 'aboveLateralEnvelope' | 'leftOfLimit' | 'rightOfLimit';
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
  | ExternalLoadGrossWeightViolation
  | EnvelopeViolation
  | LateralEnvelopeViolation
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

/** Returns every broken limit: for each phase in flight order, its maximum weight, at takeoff and landing the maximum external-load gross weight, and then each envelope in profile order, and at takeoff and landing, when the profile has a gear retraction moment change, each envelope's CG limits again with the gear retracted; then each lateral envelope in profile order, and at takeoff and landing with the gear retracted, each lateral envelope in weight bands again; then each station and each combined limit in profile order. A phase's weight is not checked at zero fuel when the profile has no maximum zero-fuel weight. A ramp weight above an envelope's or a lateral envelope's top is checked against the limits at that top, and so is any phase's weight, gear up too, with an external load on a profile with a maximum external-load gross weight when that top is at or above the phase's maximum weight. An empty list means every limit holds. Throws a RangeError for a phase with no lateral CG when the profile has lateral envelopes. */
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
    const isAtTop = (envelopeMaxWeight: number) =>
      phase === 'ramp' ||
      isCheckedAtEnvelopeTop(
        profile,
        phases[phase],
        envelopeMaxWeight,
        check.maxWeight,
      );

    if (
      !check.isWithinMaxWeight &&
      (phase !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined)
    ) {
      violations.push({
        code: 'overMaxWeight',
        severity: 'error',
        phase,
        limit: check.maxWeight,
        actual: findWeightOnLandingGear(profile, phases[phase]),
        excess: -check.weightMargin,
      });
    }

    if (
      check.externalLoad !== undefined &&
      !check.externalLoad.isWithinMaxGrossWeight
    ) {
      violations.push({
        code: 'overMaxExternalLoadGrossWeight',
        severity: 'error',
        phase,
        limit: check.externalLoad.maxGrossWeight,
        actual: weight,
        excess: -check.externalLoad.grossWeightMargin,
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

      const checkedWeight = isAtTop(maxWeight)
        ? Math.min(weight, maxWeight)
        : weight;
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
          isAtTop(findEnvelopeMaxWeight(envelope))
            ? Math.min(gearUp.weight, findEnvelopeMaxWeight(envelope))
            : gearUp.weight,
          gearUp.arm,
        );
        if (violation !== undefined) {
          violations.push({ ...violation, isGearUp: true });
        }
      }
    }

    const lateralEnvelopes = profile.lateralEnvelopes ?? [];
    if (lateralEnvelopes.length > 0) {
      const lateralArm = assertLateralArm(phases[phase].lateralArm);

      for (const envelope of lateralEnvelopes) {
        const maxWeight = findLateralEnvelopeMaxWeight(envelope);
        if (!isAtTop(maxWeight) && weight > maxWeight) {
          violations.push({
            code: 'aboveLateralEnvelope',
            severity,
            phase,
            category: envelope.category,
            limit: maxWeight,
            actual: weight,
            excess: weight - maxWeight,
          });
          continue;
        }

        const checkedWeight = isAtTop(maxWeight)
          ? Math.min(weight, maxWeight)
          : weight;
        const violation = findLateralLimitViolation(
          envelope,
          phase,
          severity,
          checkedWeight,
          arm,
          lateralArm,
        );
        if (violation !== undefined) {
          violations.push(violation);
        }
      }

      if (
        gearUpPhases !== undefined &&
        (phase === 'takeoff' || phase === 'landing')
      ) {
        const gearUp = gearUpPhases[phase];
        const gearUpLateralArm = assertLateralArm(gearUp.lateralArm);
        for (const envelope of lateralEnvelopes) {
          if (!isLateralBandEnvelope(envelope)) {
            continue;
          }
          const violation = findLateralLimitViolation(
            envelope,
            phase,
            severity,
            isAtTop(findLateralEnvelopeMaxWeight(envelope))
              ? Math.min(gearUp.weight, findLateralEnvelopeMaxWeight(envelope))
              : gearUp.weight,
            gearUp.arm,
            gearUpLateralArm,
          );
          if (violation !== undefined) {
            violations.push({ ...violation, isGearUp: true });
          }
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
  const uncurtailed =
    envelope.curtailment === undefined
      ? undefined
      : findUncurtailedCgLimits(envelope, weight);
  if (arm < limits.forwardArm) {
    return {
      code: 'forwardOfLimit',
      severity,
      phase,
      category,
      limit: limits.forwardArm,
      ...(uncurtailed && { uncurtailedLimit: uncurtailed.forwardArm }),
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
      ...(uncurtailed && { uncurtailedLimit: uncurtailed.aftArm }),
      actual: arm,
      excess: arm - limits.aftArm,
    };
  }
  return undefined;
}

function findLateralLimitViolation(
  envelope: AnyLateralEnvelope,
  phase: LoadingPhaseName,
  severity: ViolationSeverity,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeViolation | undefined {
  const limits = findLateralLimits(envelope, weight, arm);
  if (limits === undefined) {
    return undefined;
  }

  const { category } = envelope;
  if (lateralArm < limits.leftArm) {
    return {
      code: 'leftOfLimit',
      severity,
      phase,
      category,
      limit: limits.leftArm,
      actual: lateralArm,
      excess: limits.leftArm - lateralArm,
    };
  }
  if (lateralArm > limits.rightArm) {
    return {
      code: 'rightOfLimit',
      severity,
      phase,
      category,
      limit: limits.rightArm,
      actual: lateralArm,
      excess: lateralArm - limits.rightArm,
    };
  }
  return undefined;
}
