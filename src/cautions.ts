import { findCgLimits, findEnvelopeMaxWeight } from '@/cg-envelope.js';
import { findGearUpPhases } from '@/gear-retraction.js';
import type { LoadingPhaseName, LoadingPhases } from '@/loading-phases.js';
import { checkLoadingPhases } from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CautionThresholds } from '@/schemas/caution-thresholds.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { Load } from '@/schemas/load.js';
import { checkStationWeights } from '@/station-checks.js';

/** A phase's weight at or below its maximum by no more than the threshold. `margin` is the maximum minus the weight. */
export interface PhaseWeightCaution {
  code: 'nearMaxWeight';
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  margin: number;
}

/** A phase within an envelope but near one of its limits. Near the envelope's top, `limit` and `actual` are weights; near a forward or aft limit, they are CG arms. `margin` is how far inside the limit, never negative. `isGearUp` marks a takeoff or landing CG near a limit with the landing gear retracted. */
export interface EnvelopeCaution {
  code: 'nearEnvelopeTop' | 'nearForwardLimit' | 'nearAftLimit';
  phase: LoadingPhaseName;
  category: string;
  limit: number;
  actual: number;
  margin: number;
  isGearUp?: true;
}

/** A station's weight at or below its maximum by no more than the threshold. `margin` is the maximum minus the weight. */
export interface StationWeightCaution {
  code: 'nearStationMaxWeight';
  stationId: string;
  limit: number;
  actual: number;
  margin: number;
}

/** The weight across a combined limit's stations at or below its maximum by no more than the threshold. `margin` is the maximum minus the weight. */
export interface CombinedLimitCaution {
  code: 'nearCombinedMaxWeight';
  combinedLimitId: string;
  limit: number;
  actual: number;
  margin: number;
}

/** A limit that holds with no more room than its threshold. */
export type Caution =
  | PhaseWeightCaution
  | EnvelopeCaution
  | StationWeightCaution
  | CombinedLimitCaution;

/** What kind of limit a caution is near. */
export type CautionCode = Caution['code'];

const phaseNames: readonly LoadingPhaseName[] = [
  'zeroFuel',
  'ramp',
  'takeoff',
  'landing',
];

/** Returns every limit that holds with a margin no greater than its threshold, in the order findViolations uses: for each phase in flight order, its maximum weight and then each envelope's maximum weight, forward limit and aft limit in profile order, and at takeoff and landing, when the profile has a gear retraction moment change, each envelope's CG limits again with the gear retracted; then each station and each combined limit in profile order. A loading on a limit has a margin of zero. A broken limit is a violation, not a caution. The ramp has no caution for an envelope's maximum weight, and a ramp weight above it is checked against the CG limits there. */
export function findCautions(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
  thresholds: CautionThresholds,
): Caution[] {
  const { cgArm, phaseWeight, stationWeight } = thresholds;
  const phaseChecks = checkLoadingPhases(profile, phases);
  const gearUpPhases =
    cgArm === undefined || profile.gearRetractionMomentChange === undefined
      ? undefined
      : findGearUpPhases(profile, phases);
  const cautions: Caution[] = [];

  for (const phase of phaseNames) {
    const { weight, arm } = phases[phase];
    const check = phaseChecks[phase];

    if (
      isNear(check.weightMargin, phaseWeight) &&
      (phase !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined)
    ) {
      cautions.push({
        code: 'nearMaxWeight',
        phase,
        limit: check.maxWeight,
        actual: weight,
        margin: check.weightMargin,
      });
    }

    profile.cgEnvelopes.forEach((envelope, index) => {
      const envelopeCheck = check.envelopes[index];
      if (envelopeCheck === undefined) {
        return;
      }

      const maxWeight = findEnvelopeMaxWeight(envelope);
      if (
        envelopeCheck.weightMargin !== undefined &&
        isNear(envelopeCheck.weightMargin, phaseWeight)
      ) {
        cautions.push({
          code: 'nearEnvelopeTop',
          phase,
          category: envelope.category,
          limit: maxWeight,
          actual: weight,
          margin: envelopeCheck.weightMargin,
        });
      }

      const checkedWeight =
        phase === 'ramp' ? Math.min(weight, maxWeight) : weight;
      cautions.push(
        ...findCgLimitCautions(envelope, phase, checkedWeight, arm, cgArm),
      );
    });

    if (
      gearUpPhases !== undefined &&
      (phase === 'takeoff' || phase === 'landing')
    ) {
      const gearUp = gearUpPhases[phase];
      for (const envelope of profile.cgEnvelopes) {
        for (const caution of findCgLimitCautions(
          envelope,
          phase,
          gearUp.weight,
          gearUp.arm,
          cgArm,
        )) {
          cautions.push({ ...caution, isGearUp: true });
        }
      }
    }
  }

  const stationChecks = checkStationWeights(profile, loads);

  for (const station of stationChecks.stations) {
    if (isNear(station.weightMargin, stationWeight)) {
      cautions.push({
        code: 'nearStationMaxWeight',
        stationId: station.stationId,
        limit: station.maxWeight,
        actual: station.weight,
        margin: station.weightMargin,
      });
    }
  }

  for (const combinedLimit of stationChecks.combinedLimits) {
    if (isNear(combinedLimit.weightMargin, stationWeight)) {
      cautions.push({
        code: 'nearCombinedMaxWeight',
        combinedLimitId: combinedLimit.combinedLimitId,
        limit: combinedLimit.maxWeight,
        actual: combinedLimit.weight,
        margin: combinedLimit.weightMargin,
      });
    }
  }

  return cautions;
}

function findCgLimitCautions(
  envelope: CgEnvelope,
  phase: LoadingPhaseName,
  weight: number,
  arm: number,
  threshold: number | undefined,
): EnvelopeCaution[] {
  const limits = findCgLimits(envelope, weight);
  if (limits === undefined) {
    return [];
  }

  const { category } = envelope;
  const cautions: EnvelopeCaution[] = [];
  const forwardMargin = arm - limits.forwardArm;
  if (isNear(forwardMargin, threshold)) {
    cautions.push({
      code: 'nearForwardLimit',
      phase,
      category,
      limit: limits.forwardArm,
      actual: arm,
      margin: forwardMargin,
    });
  }
  const aftMargin = limits.aftArm - arm;
  if (isNear(aftMargin, threshold)) {
    cautions.push({
      code: 'nearAftLimit',
      phase,
      category,
      limit: limits.aftArm,
      actual: arm,
      margin: aftMargin,
    });
  }
  return cautions;
}

function isNear(margin: number, threshold: number | undefined): boolean {
  return threshold !== undefined && margin >= 0 && margin <= threshold;
}
