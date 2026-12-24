import { assertAmount, assertCgEnvelopes, assertFinite } from '@/assertions.js';
import { findLimitLineValue } from '@/limit-line.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type {
  AnyLateralEnvelope,
  LateralArmLimitPoint,
  LateralBandEnvelope,
  LateralEnvelope,
  LateralLimitPoint,
  LateralMomentLimitPoint,
  LateralMomentLimits,
  LateralWeightBand,
} from '@/schemas/lateral-envelope.js';

/** The left and right lateral CG limits at one weight and longitudinal CG arm. */
export interface LateralLimits {
  leftArm: number;
  rightArm: number;
}

/** Returns whether lateral limits are given in weight bands. */
export function isLateralBandEnvelope(
  envelope: AnyLateralEnvelope,
): envelope is LateralBandEnvelope {
  return 'bands' in envelope;
}

/** Returns the highest weight a lateral envelope covers: the highest weight both its lines reach, or its highest band's maximum weight. */
export function findLateralEnvelopeMaxWeight(
  envelope: AnyLateralEnvelope,
): number {
  if (isLateralBandEnvelope(envelope)) {
    return Math.max(...envelope.bands.map(({ maxWeight }) => maxWeight));
  }
  return Math.min(
    findHighestWeight(envelope.leftLimits),
    findHighestWeight(envelope.rightLimits),
  );
}

/** Returns the left and right lateral CG limits at a weight and longitudinal CG arm. Lines by weight ignore the arm: they are interpolated in lateral arm, or in lateral moment when the envelope's `interpolation` is `moment`, and below a line's lowest point that point's lateral arm applies. Weight bands take the band with the lowest maximum weight at or above the weight, and interpolate its lines at the arm. Returns undefined above the envelope's maximum weight. */
export function findLateralLimits(
  envelope: AnyLateralEnvelope,
  weight: number,
  arm: number,
): LateralLimits | undefined {
  if (weight > findLateralEnvelopeMaxWeight(envelope)) {
    return undefined;
  }

  if (isLateralBandEnvelope(envelope)) {
    const band = findWeightBand(envelope, weight);
    return {
      leftArm: findBandLimitArm(band.leftLimits, arm),
      rightArm: findBandLimitArm(band.rightLimits, arm),
    };
  }

  return {
    leftArm: findWeightLimitArm(envelope, envelope.leftLimits, weight),
    rightArm: findWeightLimitArm(envelope, envelope.rightLimits, weight),
  };
}

/** Where a weight and CG fall against a lateral envelope. A point on a limit is within. */
export type LateralEnvelopeStatus =
  'within' | 'leftOfLimit' | 'rightOfLimit' | 'aboveEnvelope';

/** Returns where a weight, longitudinal CG arm and lateral CG arm fall against a lateral envelope, comparing exactly. Throws a RangeError for a weight that is negative or not finite, or a CG arm or lateral CG arm that is not finite. */
export function findLateralEnvelopeStatus(
  envelope: AnyLateralEnvelope,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeStatus {
  assertFinite('Weight', weight);
  assertAmount('Weight', weight);
  assertFinite('CG arm', arm);
  assertFinite('Lateral CG arm', lateralArm);
  const limits = findLateralLimits(envelope, weight, arm);
  if (limits === undefined) {
    return 'aboveEnvelope';
  }
  if (lateralArm < limits.leftArm) {
    return 'leftOfLimit';
  }
  if (lateralArm > limits.rightArm) {
    return 'rightOfLimit';
  }
  return 'within';
}

/** How far a lateral CG arm is inside each lateral limit: positive within, negative outside, zero on the limit. */
export interface LateralMargins {
  left: number;
  right: number;
}

/** Returns the lateral CG arm minus the left limit and the right limit minus the lateral CG arm, at a weight and longitudinal CG arm. Returns undefined above the envelope's maximum weight. */
export function findLateralMargins(
  envelope: AnyLateralEnvelope,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralMargins | undefined {
  const limits = findLateralLimits(envelope, weight, arm);
  if (limits === undefined) {
    return undefined;
  }
  return {
    left: lateralArm - limits.leftArm,
    right: limits.rightArm - lateralArm,
  };
}

/** A lateral envelope's status for one weight and CG, with its margins. `weightMargin` is the envelope's maximum weight minus the weight. `lateralMargins` is absent above the envelope's maximum weight. */
export interface LateralEnvelopeCheck {
  category: string;
  status: LateralEnvelopeStatus;
  weightMargin?: number;
  lateralMargins?: LateralMargins;
}

/** Returns the status of a weight, longitudinal CG arm and lateral CG arm against a lateral envelope, with the weight margin to its maximum weight and the lateral margins. Throws a RangeError as findLateralEnvelopeStatus does. */
export function checkLateralEnvelope(
  envelope: AnyLateralEnvelope,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeCheck {
  const check: LateralEnvelopeCheck = {
    category: envelope.category,
    status: findLateralEnvelopeStatus(envelope, weight, arm, lateralArm),
    weightMargin: findLateralEnvelopeMaxWeight(envelope) - weight,
  };

  const lateralMargins = findLateralMargins(envelope, weight, arm, lateralArm);
  if (lateralMargins !== undefined) {
    check.lateralMargins = lateralMargins;
  }

  return check;
}

/** Returns the check of a weight, longitudinal CG arm and lateral CG arm against each of the profile's lateral envelopes, in profile order. Throws a RangeError as findLateralEnvelopeStatus does, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one. */
export function checkLateralEnvelopes(
  profile: AircraftProfile,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeCheck[] {
  assertCgEnvelopes(profile);
  return (profile.lateralEnvelopes ?? []).map((envelope) =>
    checkLateralEnvelope(envelope, weight, arm, lateralArm),
  );
}

/** Returns weight-against-lateral-moment limits as a lateral envelope: each point's lateral arm is its lateral moment times the reduction factor, divided by its weight, and the envelope's lines stay straight in lateral moment. */
export function convertLateralMomentLimitsToArms(
  limits: LateralMomentLimits,
): LateralEnvelope {
  const reductionFactor = limits.reductionFactor ?? 1;
  const convertLine = (
    points: readonly LateralMomentLimitPoint[],
  ): LateralLimitPoint[] =>
    points.map(({ weight, lateralMoment }) => ({
      weight,
      lateralArm: (lateralMoment * reductionFactor) / weight,
    }));

  return {
    category: limits.category,
    leftLimits: convertLine(limits.leftLimits),
    rightLimits: convertLine(limits.rightLimits),
    interpolation: 'moment',
  };
}

function findWeightBand(
  envelope: LateralBandEnvelope,
  weight: number,
): LateralWeightBand {
  const sorted = [...envelope.bands].sort((a, b) => a.maxWeight - b.maxWeight);
  const band = sorted.find(({ maxWeight }) => weight <= maxWeight);
  if (band === undefined) {
    throw new RangeError(`Weight ${weight} is above every lateral band`);
  }
  return band;
}

function findHighestWeight(points: readonly LateralLimitPoint[]): number {
  return Math.max(...points.map(({ weight }) => weight));
}

function findWeightLimitArm(
  envelope: LateralEnvelope,
  points: readonly LateralLimitPoint[],
  weight: number,
): number {
  return findLimitLineValue(
    points.map(({ weight: at, lateralArm: value }) => ({ at, value })),
    weight,
    envelope.interpolation,
  );
}

function findBandLimitArm(
  points: readonly LateralArmLimitPoint[],
  arm: number,
): number {
  return findLimitLineValue(
    points.map(({ arm: at, lateralArm: value }) => ({ at, value })),
    arm,
  );
}
