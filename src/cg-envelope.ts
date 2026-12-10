import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope, CgLimitPoint } from '@/schemas/cg-envelope.js';

/** The forward and aft CG limits at one weight. */
export interface CgLimits {
  forwardArm: number;
  aftArm: number;
}

/** Returns the highest weight both of an envelope's lines reach. */
export function findEnvelopeMaxWeight(envelope: CgEnvelope): number {
  return Math.min(
    findHighestWeight(envelope.forwardLimits),
    findHighestWeight(envelope.aftLimits),
  );
}

/** Returns the forward and aft CG limits at a weight, interpolated along each line. Below a line's lowest point, that point's arm applies. Returns undefined above the envelope's maximum weight. */
export function findCgLimits(
  envelope: CgEnvelope,
  weight: number,
): CgLimits | undefined {
  if (weight > findEnvelopeMaxWeight(envelope)) {
    return undefined;
  }
  return {
    forwardArm: findLimitArm(envelope.forwardLimits, weight),
    aftArm: findLimitArm(envelope.aftLimits, weight),
  };
}

/** Where a weight and CG arm fall against an envelope. A point on a limit is within. */
export type EnvelopeStatus =
  'within' | 'forwardOfLimit' | 'aftOfLimit' | 'aboveEnvelope';

/** Returns where a weight and CG arm fall against an envelope, comparing exactly. */
export function findEnvelopeStatus(
  envelope: CgEnvelope,
  weight: number,
  arm: number,
): EnvelopeStatus {
  const limits = findCgLimits(envelope, weight);
  if (limits === undefined) {
    return 'aboveEnvelope';
  }
  if (arm < limits.forwardArm) {
    return 'forwardOfLimit';
  }
  if (arm > limits.aftArm) {
    return 'aftOfLimit';
  }
  return 'within';
}

/** How far a CG arm is inside each CG limit: positive within, negative outside, zero on the limit. */
export interface CgMargins {
  forward: number;
  aft: number;
}

/** Returns the CG arm minus the forward limit and the aft limit minus the CG arm, at a weight. Returns undefined above the envelope's maximum weight. */
export function findCgMargins(
  envelope: CgEnvelope,
  weight: number,
  arm: number,
): CgMargins | undefined {
  const limits = findCgLimits(envelope, weight);
  if (limits === undefined) {
    return undefined;
  }
  return {
    forward: arm - limits.forwardArm,
    aft: limits.aftArm - arm,
  };
}

/** An envelope's status for one weight and CG arm, with its margins. `weightMargin` is the envelope's maximum weight minus the weight. `cgMargins` is absent above the envelope's maximum weight. */
export interface EnvelopeCheck {
  category: string;
  status: EnvelopeStatus;
  weightMargin?: number;
  cgMargins?: CgMargins;
}

/** Returns the status of a weight and CG arm against an envelope, with the weight margin to its maximum weight and the CG margins. */
export function checkCgEnvelope(
  envelope: CgEnvelope,
  weight: number,
  arm: number,
): EnvelopeCheck {
  const check: EnvelopeCheck = {
    category: envelope.category,
    status: findEnvelopeStatus(envelope, weight, arm),
    weightMargin: findEnvelopeMaxWeight(envelope) - weight,
  };

  const cgMargins = findCgMargins(envelope, weight, arm);
  if (cgMargins !== undefined) {
    check.cgMargins = cgMargins;
  }

  return check;
}

/** Returns the check of a weight and CG arm against each of the profile's envelopes, in profile order. */
export function checkCgEnvelopes(
  profile: AircraftProfile,
  weight: number,
  arm: number,
): EnvelopeCheck[] {
  return profile.cgEnvelopes.map((envelope) =>
    checkCgEnvelope(envelope, weight, arm),
  );
}

function findHighestWeight(points: readonly CgLimitPoint[]): number {
  return Math.max(...points.map(({ weight }) => weight));
}

function findLimitArm(points: readonly CgLimitPoint[], weight: number): number {
  const sorted = [...points].sort((a, b) => a.weight - b.weight);
  let lower: CgLimitPoint | undefined;

  for (const upper of sorted) {
    if (weight <= upper.weight) {
      if (weight === upper.weight || lower === undefined) {
        return upper.arm;
      }
      return (
        lower.arm +
        ((upper.arm - lower.arm) * (weight - lower.weight)) /
          (upper.weight - lower.weight)
      );
    }
    lower = upper;
  }

  if (lower === undefined) {
    throw new RangeError('A CG limit line has no points');
  }
  return lower.arm;
}
