import { assertAmount } from '@/assertions.js';
import { findMomentIndex } from '@/moment-index.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type {
  CgEnvelope,
  CgLimitInterpolation,
  CgLimitPoint,
  CgMomentLimits,
  MomentLimitPoint,
} from '@/schemas/cg-envelope.js';
import type { ReductionFactor } from '@/schemas/reduction-factor.js';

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

/** Returns the forward and aft CG limits at a weight, interpolated along each line in arm, or in moment when the envelope's `interpolation` is `moment`. Below a line's lowest point, that point's arm applies. Returns undefined above the envelope's maximum weight. */
export function findCgLimits(
  envelope: CgEnvelope,
  weight: number,
): CgLimits | undefined {
  if (weight > findEnvelopeMaxWeight(envelope)) {
    return undefined;
  }
  return {
    forwardArm: findLimitArm(
      envelope.forwardLimits,
      weight,
      envelope.interpolation,
    ),
    aftArm: findLimitArm(envelope.aftLimits, weight, envelope.interpolation),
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

/** Returns weight-against-moment limits as a CG envelope: each point's arm is its moment times the reduction factor, divided by its weight, and the envelope's lines stay straight in moment. */
export function convertMomentLimitsToArms(limits: CgMomentLimits): CgEnvelope {
  const reductionFactor = limits.reductionFactor ?? 1;
  const convertLine = (points: readonly MomentLimitPoint[]): CgLimitPoint[] =>
    points.map(({ weight, moment }) => ({
      weight,
      arm: (moment * reductionFactor) / weight,
    }));

  return {
    category: limits.category,
    forwardLimits: convertLine(limits.forwardLimits),
    aftLimits: convertLine(limits.aftLimits),
    interpolation: 'moment',
  };
}

/** A point on a weight-against-arm chart. */
export interface ArmPoint {
  weight: number;
  arm: number;
}

/** A corner of an envelope polygon. `control` is the quadratic Bézier control point of the edge from the previous corner, present when that edge curves. */
export interface EnvelopePolygonPoint extends ArmPoint {
  control?: ArmPoint;
}

/** One envelope's polygon, named by its category. */
export interface EnvelopePolygon {
  category: string;
  points: EnvelopePolygonPoint[];
}

/** Returns an envelope's corners: up the forward line from the bottom, then down the aft line from the top. The top is the envelope's maximum weight. The bottom is the lowest point of either line, or the floor weight when that is lower; below a line's lowest point its arm holds. When the envelope's lines are straight in moment, a sloping edge curves in arm, and it carries the control point of a quadratic Bézier curve that meets the limit at both corners with the same slope. The limit itself is a hyperbola, so the curve is close to it, not exact. */
export function findEnvelopePolygon(
  envelope: CgEnvelope,
  floorWeight?: number,
): EnvelopePolygonPoint[] {
  if (floorWeight !== undefined) {
    assertAmount('Floor weight', floorWeight);
  }

  const top = findEnvelopeMaxWeight(envelope);
  const lowest = Math.min(
    findLowestWeight(envelope.forwardLimits),
    findLowestWeight(envelope.aftLimits),
  );
  const bottom =
    floorWeight === undefined ? lowest : Math.min(lowest, floorWeight);

  const forward = findPolygonSide(
    envelope,
    envelope.forwardLimits,
    bottom,
    top,
  );
  const aft = findPolygonSide(envelope, envelope.aftLimits, bottom, top);
  const corners = [...forward, ...aft.reverse()];

  if (envelope.interpolation !== 'moment') {
    return corners;
  }
  return corners.map((corner, index): EnvelopePolygonPoint => {
    const previous = corners[index - 1];
    if (
      previous === undefined ||
      previous.weight === corner.weight ||
      previous.arm === corner.arm
    ) {
      return corner;
    }
    const weightSum = previous.weight + corner.weight;
    return {
      ...corner,
      control: {
        weight: (2 * previous.weight * corner.weight) / weightSum,
        arm:
          (previous.weight * previous.arm + corner.weight * corner.arm) /
          weightSum,
      },
    };
  });
}

/** Returns each envelope's polygon in profile order, down to basic empty weight. */
export function findEnvelopePolygons(
  profile: AircraftProfile,
): EnvelopePolygon[] {
  return profile.cgEnvelopes.map((envelope) => ({
    category: envelope.category,
    points: findEnvelopePolygon(envelope, profile.basicEmptyWeight),
  }));
}

/** A point on a weight-against-moment chart. */
export interface MomentPoint {
  weight: number;
  moment: number;
}

/** A corner of a moment envelope. `control` is the quadratic Bézier control point of the edge from the previous corner, present when that edge curves. */
export interface MomentEnvelopeCorner extends MomentPoint {
  control?: MomentPoint;
}

/** One envelope's moment envelope, named by its category. */
export interface MomentEnvelope {
  category: string;
  points: MomentEnvelopeCorner[];
}

/** Returns an envelope's corners as weight and moment, in the order and down to the floor of findEnvelopePolygon. A limit line that is straight in arm and slopes curves in moment, so each such edge carries the control point that makes it a quadratic Bézier curve, which is exact. A line straight in moment has no curved edges. Moments are divided by `reductionFactor`, 1 when it is left out. */
export function findMomentEnvelope(
  envelope: CgEnvelope,
  floorWeight?: number,
  reductionFactor: ReductionFactor = 1,
): MomentEnvelopeCorner[] {
  const polygon = findEnvelopePolygon(envelope, floorWeight);

  return polygon.map(({ weight, arm }, index) => {
    const corner: MomentEnvelopeCorner = {
      weight,
      moment: findMomentIndex(weight * arm, reductionFactor),
    };
    const previous = polygon[index - 1];
    if (
      envelope.interpolation !== 'moment' &&
      previous !== undefined &&
      previous.weight !== weight &&
      previous.arm !== arm
    ) {
      corner.control = {
        weight: (previous.weight + weight) / 2,
        moment: findMomentIndex(
          (previous.weight * arm + weight * previous.arm) / 2,
          reductionFactor,
        ),
      };
    }
    return corner;
  });
}

/** Returns each envelope's moment envelope in profile order, down to basic empty weight, with moments divided by `reductionFactor`, 1 when it is left out. */
export function findMomentEnvelopes(
  profile: AircraftProfile,
  reductionFactor: ReductionFactor = 1,
): MomentEnvelope[] {
  return profile.cgEnvelopes.map((envelope) => ({
    category: envelope.category,
    points: findMomentEnvelope(
      envelope,
      profile.basicEmptyWeight,
      reductionFactor,
    ),
  }));
}

function findPolygonSide(
  envelope: CgEnvelope,
  points: readonly CgLimitPoint[],
  bottom: number,
  top: number,
): ArmPoint[] {
  const weights = [
    bottom,
    ...points
      .map(({ weight }) => weight)
      .filter((weight) => weight > bottom && weight < top),
    top,
  ].sort((a, b) => a - b);

  return [...new Set(weights)].map((weight) => ({
    weight,
    arm: findLimitArm(points, weight, envelope.interpolation),
  }));
}

function findLowestWeight(points: readonly CgLimitPoint[]): number {
  return Math.min(...points.map(({ weight }) => weight));
}

function findHighestWeight(points: readonly CgLimitPoint[]): number {
  return Math.max(...points.map(({ weight }) => weight));
}

function findLimitArm(
  points: readonly CgLimitPoint[],
  weight: number,
  interpolation: CgLimitInterpolation = 'arm',
): number {
  const sorted = [...points].sort((a, b) => a.weight - b.weight);
  let lower: CgLimitPoint | undefined;

  for (const upper of sorted) {
    if (weight <= upper.weight) {
      if (weight === upper.weight || lower === undefined) {
        return upper.arm;
      }
      if (interpolation === 'moment') {
        const lowerMoment = lower.weight * lower.arm;
        const upperMoment = upper.weight * upper.arm;
        return (
          (lowerMoment +
            ((upperMoment - lowerMoment) * (weight - lower.weight)) /
              (upper.weight - lower.weight)) /
          weight
        );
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
