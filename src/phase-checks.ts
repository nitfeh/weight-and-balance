import { resolveWeightLimits } from '@/aircraft-profile.js';
import { assertLateralArm } from '@/assertions.js';
import {
  type EnvelopeCheck,
  checkCgEnvelope,
  findCgMargins,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import {
  type LateralEnvelopeCheck,
  checkLateralEnvelope,
  findLateralEnvelopeMaxWeight,
} from '@/lateral-envelope.js';
import type { LoadingPhase, LoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';

/** One phase checked against its maximum weight and every envelope. `weightMargin` is the maximum weight minus the phase's weight: positive within, negative over. `lateralEnvelopes` is present when the profile has lateral envelopes. */
export interface PhaseCheck {
  maxWeight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
  envelopes: EnvelopeCheck[];
  lateralEnvelopes?: LateralEnvelopeCheck[];
}

/** The checks at zero fuel, ramp, takeoff and landing. */
export interface LoadingPhaseChecks {
  zeroFuel: PhaseCheck;
  ramp: PhaseCheck;
  takeoff: PhaseCheck;
  landing: PhaseCheck;
}

/** Checks each phase's weight against its maximum and its CG against every envelope, with the margin to each limit, and its lateral CG against every lateral envelope. A ramp weight above an envelope's or a lateral envelope's maximum weight is checked against the limits at that maximum weight, and the ramp has no weight margin to either. A weight equal to a limit is within it. Throws a RangeError for a phase with no lateral CG when the profile has lateral envelopes. */
export function checkLoadingPhases(
  profile: AircraftProfile,
  phases: LoadingPhases,
): LoadingPhaseChecks {
  const limits = resolveWeightLimits(profile);

  return {
    zeroFuel: checkPhase(profile, phases.zeroFuel, limits.maxZeroFuelWeight),
    ramp: checkPhase(profile, phases.ramp, limits.maxRampWeight, true),
    takeoff: checkPhase(profile, phases.takeoff, limits.maxTakeoffWeight),
    landing: checkPhase(profile, phases.landing, limits.maxLandingWeight),
  };
}

function checkPhase(
  profile: AircraftProfile,
  { weight, arm, lateralArm }: LoadingPhase,
  maxWeight: number,
  isRamp = false,
): PhaseCheck {
  const check: PhaseCheck = {
    maxWeight,
    weightMargin: maxWeight - weight,
    isWithinMaxWeight: weight <= maxWeight,
    envelopes: profile.cgEnvelopes.map((envelope) =>
      isRamp
        ? checkRampEnvelope(envelope, weight, arm)
        : checkCgEnvelope(envelope, weight, arm),
    ),
  };

  const { lateralEnvelopes } = profile;
  if (lateralEnvelopes !== undefined) {
    const lateral = assertLateralArm(lateralArm);
    check.lateralEnvelopes = lateralEnvelopes.map((envelope) =>
      isRamp
        ? checkRampLateralEnvelope(envelope, weight, arm, lateral)
        : checkLateralEnvelope(envelope, weight, arm, lateral),
    );
  }

  return check;
}

function checkRampLateralEnvelope(
  envelope: AnyLateralEnvelope,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeCheck {
  const checkedWeight = Math.min(
    weight,
    findLateralEnvelopeMaxWeight(envelope),
  );
  const { weightMargin: _, ...check } = checkLateralEnvelope(
    envelope,
    checkedWeight,
    arm,
    lateralArm,
  );
  return check;
}

function checkRampEnvelope(
  envelope: CgEnvelope,
  weight: number,
  arm: number,
): EnvelopeCheck {
  const checkedWeight = Math.min(weight, findEnvelopeMaxWeight(envelope));
  const check: EnvelopeCheck = {
    category: envelope.category,
    status: findEnvelopeStatus(envelope, checkedWeight, arm),
  };

  const cgMargins = findCgMargins(envelope, checkedWeight, arm);
  if (cgMargins !== undefined) {
    check.cgMargins = cgMargins;
  }

  return check;
}
