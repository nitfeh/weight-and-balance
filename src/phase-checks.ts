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
  findWeightOnLandingGear,
  isCheckedAtEnvelopeTop,
} from '@/external-load.js';
import {
  type LateralEnvelopeCheck,
  checkLateralEnvelope,
  findLateralEnvelopeMaxWeight,
} from '@/lateral-envelope.js';
import type {
  LoadingPhase,
  LoadingPhaseName,
  LoadingPhases,
} from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';

/** A phase's whole weight, external load included, against the maximum external-load gross weight. `grossWeightMargin` is the maximum minus the phase's weight: positive within, negative over. */
export interface ExternalLoadCheck {
  weight: number;
  maxGrossWeight: number;
  grossWeightMargin: number;
  isWithinMaxGrossWeight: boolean;
}

/** One phase checked against its maximum weight and every envelope. `weightMargin` is the maximum weight minus the phase's weight on the landing gear: positive within, negative over. `externalLoad` is present at takeoff and landing when the phase carries an external load on a profile with a maximum external-load gross weight. `lateralEnvelopes` is present when the profile has lateral envelopes. */
export interface PhaseCheck {
  maxWeight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
  externalLoad?: ExternalLoadCheck;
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

/** Whether a phase's weight is checked against its maximum: every phase but zero fuel, and zero fuel only when the profile has a maximum zero-fuel weight. */
export function isMaxWeightChecked(
  profile: AircraftProfile,
  phase: LoadingPhaseName,
): boolean {
  return phase !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined;
}

/** Checks each phase's weight against its maximum and its CG against every envelope, with the margin to each limit, and its lateral CG against every lateral envelope. On a profile with a maximum external-load gross weight, a phase's maximum applies to its weight on the landing gear, and takeoff and landing with an external load also check their whole weight against the external-load maximum. A ramp weight above an envelope's or a lateral envelope's maximum weight is checked against the limits at that maximum weight, and so is any phase's weight with an external load on a profile with a maximum external-load gross weight when that maximum weight is at or above the phase's own; such a phase has no weight margin to that envelope. A weight equal to a limit is within it. Throws a RangeError for a phase with no lateral CG when the profile has lateral envelopes. */
export function checkLoadingPhases(
  profile: AircraftProfile,
  phases: LoadingPhases,
): LoadingPhaseChecks {
  const limits = resolveWeightLimits(profile);

  return {
    zeroFuel: checkPhase(
      profile,
      'zeroFuel',
      phases.zeroFuel,
      limits.maxZeroFuelWeight,
    ),
    ramp: checkPhase(profile, 'ramp', phases.ramp, limits.maxRampWeight),
    takeoff: checkPhase(
      profile,
      'takeoff',
      phases.takeoff,
      limits.maxTakeoffWeight,
    ),
    landing: checkPhase(
      profile,
      'landing',
      phases.landing,
      limits.maxLandingWeight,
    ),
  };
}

function checkPhase(
  profile: AircraftProfile,
  phaseName: LoadingPhaseName,
  phase: LoadingPhase,
  maxWeight: number,
): PhaseCheck {
  const { weight, arm, lateralArm } = phase;
  const weightOnGear = findWeightOnLandingGear(profile, phase);
  const isAtTop = (envelopeMaxWeight: number) =>
    phaseName === 'ramp' ||
    isCheckedAtEnvelopeTop(profile, phase, envelopeMaxWeight, maxWeight);
  const check: PhaseCheck = {
    maxWeight,
    weightMargin: maxWeight - weightOnGear,
    isWithinMaxWeight: weightOnGear <= maxWeight,
    envelopes: profile.cgEnvelopes.map((envelope) =>
      isAtTop(findEnvelopeMaxWeight(envelope))
        ? checkRampEnvelope(envelope, weight, arm)
        : checkCgEnvelope(envelope, weight, arm),
    ),
  };

  const maxGrossWeight = profile.maxExternalLoadGrossWeight;
  const externalLoadWeight = phase.externalLoadWeight ?? 0;
  if (
    maxGrossWeight !== undefined &&
    externalLoadWeight > 0 &&
    (phaseName === 'takeoff' || phaseName === 'landing')
  ) {
    check.externalLoad = {
      weight: externalLoadWeight,
      maxGrossWeight,
      grossWeightMargin: maxGrossWeight - weight,
      isWithinMaxGrossWeight: weight <= maxGrossWeight,
    };
  }

  const { lateralEnvelopes } = profile;
  if (lateralEnvelopes !== undefined) {
    const lateral = assertLateralArm(lateralArm);
    check.lateralEnvelopes = lateralEnvelopes.map((envelope) =>
      isAtTop(findLateralEnvelopeMaxWeight(envelope))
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
