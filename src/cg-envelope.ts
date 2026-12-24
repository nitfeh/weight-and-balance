import { assertAmount, assertCgEnvelopes, assertFinite } from '@/assertions.js';
import { findLimitLineValue } from '@/limit-line.js';
import { findMomentIndex } from '@/moment-index.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type {
  CgCurtailment,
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

/** Returns the forward and aft CG limits at a weight, interpolated along each line in arm, or in moment when the envelope's `interpolation` is `moment`. Below a line's lowest point, that point's arm applies. With a `curtailment`, the forward limit is then moved aft by its forward moment divided by the weight, and the aft limit forward by its aft moment divided by the weight. Returns undefined above the envelope's maximum weight. */
export function findCgLimits(
  envelope: CgEnvelope,
  weight: number,
): CgLimits | undefined {
  if (weight > findEnvelopeMaxWeight(envelope)) {
    return undefined;
  }
  const forwardArm = findLimitArm(
    envelope.forwardLimits,
    weight,
    envelope.interpolation,
  );
  const aftArm = findLimitArm(
    envelope.aftLimits,
    weight,
    envelope.interpolation,
  );
  const { curtailment } = envelope;
  if (curtailment === undefined) {
    return { forwardArm, aftArm };
  }
  return {
    forwardArm: shiftArm(forwardArm, curtailment.forwardMoment, weight),
    aftArm: shiftArm(aftArm, -curtailment.aftMoment, weight),
  };
}

/** Returns the forward and aft CG limits at a weight as findCgLimits does, leaving out any curtailment: the manufacturer's limits. */
export function findUncurtailedCgLimits(
  envelope: CgEnvelope,
  weight: number,
): CgLimits | undefined {
  const { curtailment: _curtailment, ...uncurtailed } = envelope;
  return findCgLimits(uncurtailed, weight);
}

/** Where a weight and CG arm fall against an envelope. A point on a limit is within. */
export type EnvelopeStatus =
  'within' | 'forwardOfLimit' | 'aftOfLimit' | 'aboveEnvelope';

/** Returns where a weight and CG arm fall against an envelope, comparing exactly. Throws a RangeError for a weight that is negative or not finite, or a CG arm that is not finite. */
export function findEnvelopeStatus(
  envelope: CgEnvelope,
  weight: number,
  arm: number,
): EnvelopeStatus {
  assertFinite('Weight', weight);
  assertAmount('Weight', weight);
  assertFinite('CG arm', arm);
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

/** Returns the status of a weight and CG arm against an envelope, with the weight margin to its maximum weight and the CG margins. Throws a RangeError as findEnvelopeStatus does. */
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

/** Returns the check of a weight and CG arm against each of the profile's envelopes, in profile order. Throws a RangeError as findEnvelopeStatus does, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one. */
export function checkCgEnvelopes(
  profile: AircraftProfile,
  weight: number,
  arm: number,
): EnvelopeCheck[] {
  assertCgEnvelopes(profile);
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

/** One envelope's polygon, named by its category and by `envelopeIndex`, the envelope's index in the profile. */
export interface EnvelopePolygon {
  category: string;
  envelopeIndex: number;
  points: EnvelopePolygonPoint[];
}

/** Returns an envelope's corners: up the forward line from the bottom, then down the aft line from the top. The top is the envelope's maximum weight. The bottom is the lowest point of either line, or the floor weight when that is lower; below a line's lowest point its arm holds. When the envelope's lines are straight in moment, a sloping edge curves in arm, and it carries the control point of a quadratic Bézier curve that meets the limit at both corners with the same slope. The limit itself is a hyperbola, so the curve is close to it, not exact. A curtailment moves each corner as `findCgLimits` does. A curtailed edge along a line straight in moment is drawn as above; one along a line straight in arm carries the control point where the curtailed limit's tangents at its two corners meet, again close to the limit, not exact. With a curtailment the polygon is the band of findEnvelopePolygonParts that reaches the highest weight, and empty when the lines are apart at no weight. */
export function findEnvelopePolygon(
  envelope: CgEnvelope,
  floorWeight?: number,
): EnvelopePolygonPoint[] {
  return findEnvelopePolygonParts(envelope, floorWeight).at(-1) ?? [];
}

/** Returns an envelope's polygon for each band of weight in which its lines are apart, lowest first, each drawn as findEnvelopePolygon draws one. Without a curtailment there is one band, from the bottom to the top. With one, a band ends at a weight where the curtailed lines meet, and the lines can meet and part again more than once; there is no band when they are apart at no weight. */
export function findEnvelopePolygonParts(
  envelope: CgEnvelope,
  floorWeight?: number,
): EnvelopePolygonPoint[][] {
  return findPolygonBands(envelope, floorWeight).map(({ forward, aft }) =>
    drawEnvelopePolygon(envelope, forward, aft),
  );
}

function drawEnvelopePolygon(
  envelope: CgEnvelope,
  forward: readonly ArmPoint[],
  aft: readonly ArmPoint[],
): EnvelopePolygonPoint[] {
  const curtailment = findDrawnCurtailment(envelope);
  if (curtailment !== undefined) {
    return findCurtailedPolygon(envelope, forward, aft, curtailment);
  }

  const corners = [...forward, ...[...aft].reverse()];

  if (envelope.interpolation !== 'moment') {
    return corners;
  }
  return addMomentLineControls(corners);
}

function addMomentLineControls(
  corners: readonly ArmPoint[],
): EnvelopePolygonPoint[] {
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

/** Returns each envelope's polygons in profile order, down to basic empty weight, or to the minimum weight when the profile's is higher: one for each band of findEnvelopePolygonParts, lowest first, and one with no points for an envelope that has none. Pair them with envelopes by `envelopeIndex`, not by position. */
export function findEnvelopePolygons(
  profile: AircraftProfile,
): EnvelopePolygon[] {
  return profile.cgEnvelopes.flatMap((envelope, envelopeIndex) => {
    const parts = findEnvelopePolygonParts(
      envelope,
      Math.max(profile.basicEmptyWeight, profile.minWeight ?? 0),
    );
    return (parts.length === 0 ? [[]] : parts).map((points) => ({
      category: envelope.category,
      envelopeIndex,
      points,
    }));
  });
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

/** One envelope's moment envelope, named by its category and by `envelopeIndex`, the envelope's index in the profile. */
export interface MomentEnvelope {
  category: string;
  envelopeIndex: number;
  points: MomentEnvelopeCorner[];
}

/** Returns an envelope's corners as weight and moment, in the order and down to the floor of findEnvelopePolygon, and with a curtailment for the same band. A limit line that is straight in arm and slopes curves in moment, so each such edge carries the control point that makes it a quadratic Bézier curve, which is exact. A line straight in moment has no curved edges. A curtailment moves the forward line's moments up by its forward moment and the aft line's down by its aft moment, control points too, so the edges keep their shape and stay exact. Moments are divided by `reductionFactor`, 1 when it is left out. */
export function findMomentEnvelope(
  envelope: CgEnvelope,
  floorWeight?: number,
  reductionFactor: ReductionFactor = 1,
): MomentEnvelopeCorner[] {
  return (
    findMomentEnvelopeParts(envelope, floorWeight, reductionFactor).at(-1) ?? []
  );
}

/** Returns an envelope's moment envelope for each band of findEnvelopePolygonParts, lowest first, each drawn as findMomentEnvelope draws one. */
export function findMomentEnvelopeParts(
  envelope: CgEnvelope,
  floorWeight?: number,
  reductionFactor: ReductionFactor = 1,
): MomentEnvelopeCorner[][] {
  return findPolygonBands(envelope, floorWeight).map(({ forward, aft }) =>
    drawMomentEnvelope(envelope, forward, aft, reductionFactor),
  );
}

function drawMomentEnvelope(
  envelope: CgEnvelope,
  forward: readonly ArmPoint[],
  aft: readonly ArmPoint[],
  reductionFactor: ReductionFactor,
): MomentEnvelopeCorner[] {
  const forwardShift = envelope.curtailment?.forwardMoment ?? 0;
  const aftShift = -(envelope.curtailment?.aftMoment ?? 0);
  const polygon = [
    ...forward.map((corner) => ({ ...corner, shift: forwardShift })),
    ...[...aft].reverse().map((corner) => ({ ...corner, shift: aftShift })),
  ];

  return polygon.map(({ weight, arm, shift }, index) => {
    const corner: MomentEnvelopeCorner = {
      weight,
      moment: findMomentIndex(weight * arm + shift, reductionFactor),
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
          (previous.weight * arm + weight * previous.arm) / 2 + shift,
          reductionFactor,
        ),
      };
    }
    return corner;
  });
}

/** Returns each envelope's moment envelopes in profile order, down to basic empty weight, or to the minimum weight when the profile's is higher, with moments divided by `reductionFactor`, 1 when it is left out: one for each band of findEnvelopePolygonParts, lowest first, and one with no points for an envelope that has none. Pair them with envelopes by `envelopeIndex`, not by position. */
export function findMomentEnvelopes(
  profile: AircraftProfile,
  reductionFactor: ReductionFactor = 1,
): MomentEnvelope[] {
  return profile.cgEnvelopes.flatMap((envelope, envelopeIndex) => {
    const parts = findMomentEnvelopeParts(
      envelope,
      Math.max(profile.basicEmptyWeight, profile.minWeight ?? 0),
      reductionFactor,
    );
    return (parts.length === 0 ? [[]] : parts).map((points) => ({
      category: envelope.category,
      envelopeIndex,
      points,
    }));
  });
}

/** The envelope's curtailment, or undefined when it has none or both its moments are zero, which draws as none. */
function findDrawnCurtailment(envelope: CgEnvelope): CgCurtailment | undefined {
  const { curtailment } = envelope;
  return curtailment === undefined ||
    (curtailment.forwardMoment === 0 && curtailment.aftMoment === 0)
    ? undefined
    : curtailment;
}

interface PolygonSides {
  forward: ArmPoint[];
  aft: ArmPoint[];
}

interface WeightBand {
  low: number;
  high: number;
}

function findPolygonBands(
  envelope: CgEnvelope,
  floorWeight: number | undefined,
): PolygonSides[] {
  if (floorWeight !== undefined) {
    assertAmount('Floor weight', floorWeight);
  }

  const top = findEnvelopeMaxWeight(envelope);
  const lowest = Math.min(
    findLowestWeight(envelope.forwardLimits),
    findLowestWeight(envelope.aftLimits),
  );
  const floor =
    floorWeight === undefined ? lowest : Math.min(lowest, floorWeight);
  const curtailment = findDrawnCurtailment(envelope);
  const bands =
    curtailment === undefined
      ? [{ low: floor, high: top }]
      : findOpenBands(envelope, curtailment, floor, top);

  return bands.map(({ low, high }) => ({
    forward: findPolygonSide(envelope, envelope.forwardLimits, low, high),
    aft: findPolygonSide(envelope, envelope.aftLimits, low, high),
  }));
}

/** The bands of weight from the floor to the top in which a curtailed envelope's lines are apart or meet, as findCgLimits gives them, lowest first. Between neighbouring limit points the curtailed gap is the uncurtailed gap less both moments over the weight, so the lines meet where the uncurtailed gap times the weight equals both moments; each stretch between those weights is open or shut throughout. */
function findOpenBands(
  envelope: CgEnvelope,
  curtailment: CgCurtailment,
  floor: number,
  top: number,
): WeightBand[] {
  const weights = [
    ...new Set([
      floor,
      ...[...envelope.forwardLimits, ...envelope.aftLimits]
        .map(({ weight }) => weight)
        .filter((weight) => weight > floor && weight < top),
      top,
    ]),
  ].sort((a, b) => a - b);
  const isOpenAt = (weight: number) => {
    const limits = findCgLimits(envelope, weight);
    return limits !== undefined && limits.aftArm >= limits.forwardArm;
  };
  if (weights.length === 1) {
    return isOpenAt(floor) ? [{ low: floor, high: floor }] : [];
  }

  const both = curtailment.forwardMoment + curtailment.aftMoment;
  const bands: WeightBand[] = [];
  for (const [index, high] of weights.entries()) {
    const low = weights[index - 1];
    if (low === undefined) {
      continue;
    }
    const cuts = [low, ...findMeetingWeights(envelope, both, low, high), high];
    for (const [cutIndex, to] of cuts.entries()) {
      const from = cuts[cutIndex - 1];
      if (from === undefined || !isOpenAt((from + to) / 2)) {
        continue;
      }
      const last = bands.at(-1);
      if (last?.high === from) {
        last.high = to;
      } else {
        bands.push({ low: from, high: to });
      }
    }
  }
  return bands;
}

/** The weights strictly between two neighbouring limit weights where the uncurtailed gap times the weight equals `both`, lowest first. That product is straight in weight for lines straight in moment, and a quadratic for lines straight in arm. */
function findMeetingWeights(
  envelope: CgEnvelope,
  both: number,
  low: number,
  high: number,
): number[] {
  const gapAt = (weight: number) => {
    const limits = findUncurtailedCgLimits(envelope, weight);
    return limits === undefined ? 0 : limits.aftArm - limits.forwardArm;
  };
  const span = high - low;
  const lowGap = gapAt(low);
  const highGap = gapAt(high);

  let offsets: number[];
  if (envelope.interpolation === 'moment') {
    const lowMoment = lowGap * low;
    const highMoment = highGap * high;
    offsets =
      highMoment === lowMoment
        ? []
        : [((both - lowMoment) * span) / (highMoment - lowMoment)];
  } else {
    // With t the weight above low: slope × t² + (lowGap + slope × low) × t + lowGap × low − both = 0.
    const slope = (highGap - lowGap) / span;
    offsets = solveQuadratic(slope, lowGap + slope * low, lowGap * low - both);
  }

  return offsets
    .map((offset) => low + offset)
    .filter((weight) => weight > low && weight < high)
    .sort((a, b) => a - b);
}

/** The real roots of a × t² + b × t + c = 0, worked so that neither loses precision to cancellation. */
function solveQuadratic(a: number, b: number, c: number): number[] {
  if (a === 0) {
    return b === 0 ? [] : [-c / b];
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) {
    return [];
  }
  const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(discriminant)) / 2;
  return q === 0 ? [0] : [q / a, c / q];
}

/** The polygon of a curtailed envelope, from the uncurtailed sides: each corner's arm moved by its line's shift divided by its weight. */
function findCurtailedPolygon(
  envelope: CgEnvelope,
  forward: readonly ArmPoint[],
  aft: readonly ArmPoint[],
  curtailment: CgCurtailment,
): EnvelopePolygonPoint[] {
  const shiftSide = (side: readonly ArmPoint[], shift: number) =>
    side.map((point) => ({
      ...point,
      shift,
      curtailedArm: shiftArm(point.arm, shift, point.weight),
    }));
  const tolerance = findArmSpan(envelope) / curvedEdgeDivisions;
  const corners = [
    ...shiftSide(
      splitCurtailedSide(
        envelope,
        envelope.forwardLimits,
        forward,
        curtailment.forwardMoment,
        tolerance,
      ),
      curtailment.forwardMoment,
    ),
    ...shiftSide(
      splitCurtailedSide(
        envelope,
        envelope.aftLimits,
        aft,
        -curtailment.aftMoment,
        tolerance,
      ).reverse(),
      -curtailment.aftMoment,
    ),
  ];

  if (envelope.interpolation === 'moment') {
    return addMomentLineControls(
      corners.map(({ weight, curtailedArm }) => ({
        weight,
        arm: curtailedArm,
      })),
    );
  }

  return corners.map((corner, index): EnvelopePolygonPoint => {
    const point: EnvelopePolygonPoint = {
      weight: corner.weight,
      arm: corner.curtailedArm,
    };
    const previous = corners[index - 1];
    if (
      previous === undefined ||
      previous.weight === corner.weight ||
      corner.shift === 0
    ) {
      return point;
    }
    // Along an edge the limit is a + s × weight + shift ÷ weight; its slope at a corner is s − shift ÷ weight².
    const slope =
      (corner.arm - previous.arm) / (corner.weight - previous.weight);
    const previousSlope =
      slope - corner.shift / (previous.weight * previous.weight);
    const cornerSlope = slope - corner.shift / (corner.weight * corner.weight);
    const controlWeight =
      (corner.curtailedArm -
        previous.curtailedArm +
        previousSlope * previous.weight -
        cornerSlope * corner.weight) /
      (previousSlope - cornerSlope);
    point.control = {
      weight: controlWeight,
      arm:
        previous.curtailedArm +
        previousSlope * (controlWeight - previous.weight),
    };
    return point;
  });
}

// A curved edge of a curtailed polygon is split until its curve is within the envelope's arm span divided by this of the limit, or until it has been halved this many times.
const curvedEdgeDivisions = 1000;
const mostEdgeHalvings = 8;

function findArmSpan(envelope: CgEnvelope): number {
  const arms = [...envelope.forwardLimits, ...envelope.aftLimits].map(
    ({ arm }) => arm,
  );
  return Math.max(...arms) - Math.min(...arms);
}

/** A side of a curtailed polygon with a point added inside each edge, as often as needed for the edge's curve to stay within `tolerance` of the curtailed limit. Along an edge the curtailed limit is q + k ÷ weight plus a straight line in weight, so its slope is q − k ÷ weight², and the curve's control point is where the slopes at its ends meet, as the polygon draws it. */
function splitCurtailedSide(
  envelope: CgEnvelope,
  points: readonly CgLimitPoint[],
  side: readonly ArmPoint[],
  shift: number,
  tolerance: number,
): ArmPoint[] {
  const curtailedAt = (weight: number) =>
    shiftArm(
      findLimitArm(points, weight, envelope.interpolation),
      shift,
      weight,
    );

  const split = (
    low: ArmPoint,
    high: ArmPoint,
    slopeAt: (weight: number) => number,
    halvings: number,
  ): ArmPoint[] => {
    const lowArm = curtailedAt(low.weight);
    const highArm = curtailedAt(high.weight);
    const lowSlope = slopeAt(low.weight);
    const highSlope = slopeAt(high.weight);
    if (halvings >= mostEdgeHalvings || lowSlope === highSlope) {
      return [];
    }
    const controlWeight =
      (highArm - lowArm + lowSlope * low.weight - highSlope * high.weight) /
      (lowSlope - highSlope);
    const controlArm = lowArm + lowSlope * (controlWeight - low.weight);
    const middleWeight =
      0.25 * low.weight + 0.5 * controlWeight + 0.25 * high.weight;
    const middleArm = 0.25 * lowArm + 0.5 * controlArm + 0.25 * highArm;
    if (Math.abs(middleArm - curtailedAt(middleWeight)) <= tolerance) {
      return [];
    }
    const weight = (low.weight + high.weight) / 2;
    const middle = {
      weight,
      arm: findLimitArm(points, weight, envelope.interpolation),
    };
    return [
      ...split(low, middle, slopeAt, halvings + 1),
      middle,
      ...split(middle, high, slopeAt, halvings + 1),
    ];
  };

  if (shift === 0) {
    return [...side];
  }
  return side.flatMap((point, index) => {
    const previous = side[index - 1];
    if (previous === undefined || previous.weight === point.weight) {
      return [point];
    }
    let slopeAt: (weight: number) => number;
    if (envelope.interpolation === 'moment') {
      const slope =
        (point.weight * point.arm - previous.weight * previous.arm) /
        (point.weight - previous.weight);
      const intercept =
        previous.weight * previous.arm - slope * previous.weight;
      slopeAt = (weight) => -(intercept + shift) / (weight * weight);
    } else {
      const slope =
        (point.arm - previous.arm) / (point.weight - previous.weight);
      slopeAt = (weight) => slope - shift / (weight * weight);
    }
    return [...split(previous, point, slopeAt, 0), point];
  });
}

function shiftArm(arm: number, moment: number, weight: number): number {
  return moment === 0 ? arm : arm + moment / weight;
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
  interpolation?: CgLimitInterpolation,
): number {
  return findLimitLineValue(
    points.map(({ weight: at, arm: value }) => ({ at, value })),
    weight,
    interpolation,
  );
}
