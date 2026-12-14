import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import type { CgPathPoint, CgPathStretch } from '@/cg-path.js';
import { findQuadraticRoots } from '@/quadratic.js';
import type { CgCurtailment, CgEnvelope } from '@/schemas/cg-envelope.js';

/** Returns every stretch of a CG path over which it is outside an envelope, from its first point to its last, which needn't be the ramp and landing. Weight and moment change in a straight line between neighbouring points, and weight falls by the fuel used. Before takeoff, or all the way when `isAtTopInFlight`, a weight above the envelope's maximum weight is checked against the CG limits at that maximum weight. A point on a limit is within. */
export function findStretchesOutside(
  envelope: CgEnvelope,
  path: readonly CgPathPoint[],
  takeoffFuelUsed: number,
  isAtTopInFlight: boolean,
): CgPathStretch[] {
  const [first] = path;
  const last = path.at(-1);
  if (first === undefined || last === undefined) {
    return [];
  }

  const maxWeight = findEnvelopeMaxWeight(envelope);
  const findStatus = (fuelUsed: number, isAtTop: boolean) => {
    const { weight, moment } = interpolatePath(path, fuelUsed);
    const checkedWeight = isAtTop ? Math.min(weight, maxWeight) : weight;
    return findEnvelopeStatus(envelope, checkedWeight, moment / weight);
  };

  if (path.length === 1) {
    const status = findStatus(first.fuelUsed, isAtTopInFlight);
    return status === 'within'
      ? []
      : [
          {
            status,
            fromFuelUsed: first.fuelUsed,
            toFuelUsed: first.fuelUsed,
          },
        ];
  }

  const limitWeights = [
    maxWeight,
    ...envelope.forwardLimits.map(({ weight }) => weight),
    ...envelope.aftLimits.map(({ weight }) => weight),
  ];
  const cuts = new Set([
    ...path.map(({ fuelUsed }) => fuelUsed),
    takeoffFuelUsed,
    ...limitWeights.map((weight) => first.fuelUsed + (first.weight - weight)),
  ]);
  const pieces = [...cuts]
    .filter(
      (fuelUsed) => fuelUsed >= first.fuelUsed && fuelUsed <= last.fuelUsed,
    )
    .sort((a, b) => a - b);

  const stretches: CgPathStretch[] = [];
  for (const [index, from] of pieces.entries()) {
    const to = pieces[index + 1];
    if (to === undefined) {
      break;
    }
    const isAtTop = isAtTopInFlight || to <= takeoffFuelUsed;
    const subCuts = [
      from,
      ...findLimitCrossings(envelope, path, from, to, isAtTop),
      to,
    ].sort((a, b) => a - b);

    for (const [subIndex, subFrom] of subCuts.entries()) {
      const subTo = subCuts[subIndex + 1];
      if (subTo === undefined || subTo === subFrom) {
        continue;
      }
      const status = findStatus((subFrom + subTo) / 2, isAtTop);
      if (status === 'within') {
        continue;
      }
      const previous = stretches.at(-1);
      if (previous?.status === status && previous.toFuelUsed === subFrom) {
        previous.toFuelUsed = subTo;
      } else {
        stretches.push({ status, fromFuelUsed: subFrom, toFuelUsed: subTo });
      }
    }
  }

  return stretches;
}

/** The fuel used strictly inside a piece at which the CG arm equals a limit. Within a piece, weight and moment are straight lines in fuel used. A limit straight in arm makes moment − limit arm × weight a quadratic; a limit straight in moment makes it a straight line. */
function findLimitCrossings(
  envelope: CgEnvelope,
  path: readonly CgPathPoint[],
  from: number,
  to: number,
  isAtTop: boolean,
): number[] {
  const start = interpolatePath(path, from);
  const end = interpolatePath(path, to);
  const maxWeight = findEnvelopeMaxWeight(envelope);
  const limitsAt = (weight: number) =>
    findCgLimits(envelope, isAtTop ? Math.min(weight, maxWeight) : weight);
  const startLimits = limitsAt(start.weight);
  const endLimits = limitsAt(end.weight);
  if (startLimits === undefined || endLimits === undefined) {
    return [];
  }

  const weightChange = end.weight - start.weight;
  const momentChange = end.moment - start.moment;
  // A curtailment adds a moment to a line that is straight in arm, so the line is read without it and the moment taken off, unless the limits are held at the top, where they are constant.
  const { curtailment, ...uncurtailed } = envelope;
  const isHeld = isAtTop && Math.min(start.weight, end.weight) >= maxWeight;
  const limitPairs: [number, number, number][] =
    curtailment === undefined || isHeld || envelope.interpolation === 'moment'
      ? [
          [startLimits.forwardArm, endLimits.forwardArm, 0],
          [startLimits.aftArm, endLimits.aftArm, 0],
        ]
      : findUncurtailedPairs(
          uncurtailed,
          isAtTop ? Math.min(start.weight, maxWeight) : start.weight,
          isAtTop ? Math.min(end.weight, maxWeight) : end.weight,
          curtailment,
        );

  return limitPairs.flatMap(([startArm, endArm, shift]) => {
    if (envelope.interpolation === 'moment') {
      const startLimitMoment = startArm * start.weight;
      const endLimitMoment = endArm * end.weight;
      return findQuadraticRoots(
        0,
        momentChange - (endLimitMoment - startLimitMoment),
        start.moment - startLimitMoment,
      )
        .filter((t) => t > 0 && t < 1)
        .map((t) => from + t * (to - from));
    }
    const armChange = endArm - startArm;
    const roots = findQuadraticRoots(
      -armChange * weightChange,
      momentChange - startArm * weightChange - armChange * start.weight,
      start.moment - startArm * start.weight - shift,
    );
    return roots
      .filter((t) => t > 0 && t < 1)
      .map((t) => from + t * (to - from));
  });
}

function findUncurtailedPairs(
  envelope: CgEnvelope,
  startWeight: number,
  endWeight: number,
  curtailment: CgCurtailment,
): [number, number, number][] {
  const startLimits = findCgLimits(envelope, startWeight);
  const endLimits = findCgLimits(envelope, endWeight);
  if (startLimits === undefined || endLimits === undefined) {
    return [];
  }
  return [
    [startLimits.forwardArm, endLimits.forwardArm, curtailment.forwardMoment],
    [startLimits.aftArm, endLimits.aftArm, -curtailment.aftMoment],
  ];
}

/** Returns the weight and moment of a CG path at an amount of fuel used, in a straight line between neighbouring points. Throws a RangeError past the path's last point. */
export function interpolatePath(
  path: readonly CgPathPoint[],
  fuelUsed: number,
): { weight: number; moment: number } {
  const upperIndex = path.findIndex((point) => point.fuelUsed >= fuelUsed);
  const upper = path[upperIndex];
  const lower = path[upperIndex - 1];
  if (upper === undefined) {
    throw new RangeError(`Fuel used ${fuelUsed} is past the end of the path`);
  }
  if (upper.fuelUsed === fuelUsed || lower === undefined) {
    return { weight: upper.weight, moment: upper.moment };
  }
  const t = (fuelUsed - lower.fuelUsed) / (upper.fuelUsed - lower.fuelUsed);
  return {
    weight: lower.weight + t * (upper.weight - lower.weight),
    moment: lower.moment + t * (upper.moment - lower.moment),
  };
}
