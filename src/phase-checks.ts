import { resolveWeightLimits } from './aircraft-profile.js';
import {
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
  type EnvelopeCheck,
} from './cg-envelope.js';
import type { LoadingPhase, LoadingPhases } from './loading-phases.js';
import type { AircraftProfile } from './schemas/aircraft-profile.js';

/** One phase checked against its maximum weight and every envelope. */
export interface PhaseCheck {
  maxWeight: number;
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

/** Checks each phase's weight against its maximum and its CG against every envelope. A ramp weight above an envelope's maximum weight is checked against the CG limits at that maximum weight. A weight equal to a limit is within it. */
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
    isWithinMaxWeight: weight <= maxWeight,
    envelopes: profile.cgEnvelopes.map((envelope) => ({
      category: envelope.category,
      status: findEnvelopeStatus(
        envelope,
        isRamp ? Math.min(weight, findEnvelopeMaxWeight(envelope)) : weight,
        arm,
      ),
    })),
  };
}
