import { resolveWeightLimits } from './aircraft-profile.js';
import {
  checkCgEnvelope,
  findCgMargins,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
  type EnvelopeCheck,
} from './cg-envelope.js';
import type { LoadingPhase, LoadingPhases } from './loading-phases.js';
import type { AircraftProfile } from './schemas/aircraft-profile.js';
import type { CgEnvelope } from './schemas/cg-envelope.js';

/** One phase checked against its maximum weight and every envelope. `weightMargin` is the maximum weight minus the phase's weight: positive within, negative over. */
export interface PhaseCheck {
  maxWeight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
  envelopes: EnvelopeCheck[];
}

/** The checks at zero fuel, ramp, takeoff and landing. */
export interface LoadingPhaseChecks {
  zeroFuel: PhaseCheck;
  ramp: PhaseCheck;
  takeoff: PhaseCheck;
  landing: PhaseCheck;
}

/** Checks each phase's weight against its maximum and its CG against every envelope, with the margin to each limit. A ramp weight above an envelope's maximum weight is checked against the CG limits at that maximum weight, and the ramp has no weight margin to an envelope. A weight equal to a limit is within it. */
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
  { weight, arm }: LoadingPhase,
  maxWeight: number,
  isRamp = false,
): PhaseCheck {
  return {
    maxWeight,
    weightMargin: maxWeight - weight,
    isWithinMaxWeight: weight <= maxWeight,
    envelopes: profile.cgEnvelopes.map((envelope) =>
      isRamp
        ? checkRampEnvelope(envelope, weight, arm)
        : checkCgEnvelope(envelope, weight, arm),
    ),
  };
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
