import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import { isCheckedAtEnvelopeTop } from '@/external-load.js';
import {
  findMomentTableRange,
  findRemainingFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { type LoadingPhase, findLoadingAtFuelUsed } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgCurtailment, CgEnvelope } from '@/schemas/cg-envelope.js';
import type { Loading } from '@/schemas/loading.js';

/** A point of the CG path: the loading after an amount of fuel used. */
export interface CgPathPoint extends LoadingPhase {
  fuelUsed: number;
}

/** A stretch of the CG path outside an envelope, between two amounts of fuel used. */
export interface CgPathStretch {
  status: 'forwardOfLimit' | 'aftOfLimit' | 'aboveEnvelope';
  fromFuelUsed: number;
  toFuelUsed: number;
}

/** The CG path checked against one envelope. An empty `stretchesOutside` means the path stays within it. */
export interface CgPathCheck {
  category: string;
  stretchesOutside: CgPathStretch[];
}

/** Returns the loading from ramp to landing at every point where the way fuel comes out changes: takeoff, the end of each burn sequence step, and each moment table row a tank's fuel reaches. Fuel used rises from point to point, and weight and moment change in a straight line between neighbouring points. Throws a RangeError for any problem findLoadingPhases throws for, and when a tank's fuel passes below its moment table on the way to empty. */
export function findCgPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathPoint[] {
  findLoadingAtFuelUsed(profile, loading, 0);

  return findBreakpoints(profile, loading).map((fuelUsed) => ({
    fuelUsed,
    ...findLoadingAtFuelUsed(profile, loading, fuelUsed),
  }));
}

/** Checks the CG path against each envelope, in profile order, giving every stretch of fuel used over which it is outside. Before takeoff, a weight above an envelope's maximum weight is checked against the CG limits at that maximum weight, as the ramp is, and all the way to landing when the loading has an external load on a profile with a maximum external-load gross weight and the envelope's maximum weight is at or above both maximum takeoff and maximum landing weight; when maximum landing weight is lower, the path may show an envelope outside at landing that the landing check holds at its top. A point on a limit is within. Throws a RangeError as findCgPath does. */
export function checkCgPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathCheck[] {
  const path = findCgPath(profile, loading);
  const [ramp] = path;

  return profile.cgEnvelopes.map((envelope) => ({
    category: envelope.category,
    stretchesOutside: findStretchesOutside(
      envelope,
      path,
      loading.startAndTaxiFuel,
      ramp !== undefined &&
        isCheckedAtEnvelopeTop(
          profile,
          ramp,
          findEnvelopeMaxWeight(envelope),
          Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
        ),
    ),
  }));
}

function findBreakpoints(profile: AircraftProfile, loading: Loading): number[] {
  const usableFuel = resolveUsableFuel(profile, loading.fuelLoads);
  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  const cuts = new Set([0, loading.startAndTaxiFuel, landingFuelUsed]);

  if (burnSequence !== undefined) {
    let fuelUsed = 0;
    for (const { tankIds, weight } of burnSequence) {
      if (fuelUsed >= landingFuelUsed) {
        break;
      }
      const remaining = findRemainingFuel(usableFuel, fuelUsed, burnSequence);
      const fuelInTanks = remaining
        .filter(({ tankId }) => tankIds.includes(tankId))
        .reduce((sum, { weight: inTank }) => sum + inTank, 0);
      fuelUsed = Math.min(landingFuelUsed, fuelUsed + (weight ?? fuelInTanks));
      cuts.add(fuelUsed);
    }
  }

  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const sorted = [...cuts].sort((a, b) => a - b);
  for (const [index, from] of sorted.entries()) {
    const to = sorted[index + 1];
    if (to === undefined) {
      break;
    }
    const before = findRemainingFuel(usableFuel, from, burnSequence);
    const after = findRemainingFuel(usableFuel, to, burnSequence);

    before.forEach(({ tankId, weight: start }, tankIndex) => {
      const end = after[tankIndex]?.weight ?? start;
      const tank = tanks.get(tankId);
      if (tank === undefined || !hasMomentTable(tank) || end >= start) {
        return;
      }
      const { lowestWeight } = findMomentTableRange(tank);
      if (end < lowestWeight && start > 0) {
        throw new RangeError(
          `Usable fuel in tank "${tankId}" passes below its moment table between fuel used ${from} and ${to}`,
        );
      }
      for (const { weight: row } of tank.momentTable) {
        if (row > end && row < start) {
          cuts.add(from + ((start - row) * (to - from)) / (start - end));
        }
      }
    });
  }

  return [...cuts].sort((a, b) => a - b);
}

function findStretchesOutside(
  envelope: CgEnvelope,
  path: readonly CgPathPoint[],
  takeoffFuelUsed: number,
  isAtTopInFlight: boolean,
): CgPathStretch[] {
  const [ramp] = path;
  const landing = path.at(-1);
  if (ramp === undefined || landing === undefined) {
    return [];
  }

  const maxWeight = findEnvelopeMaxWeight(envelope);
  const findStatus = (fuelUsed: number, isAtTop: boolean) => {
    const { weight, moment } = interpolatePath(path, fuelUsed);
    const checkedWeight = isAtTop ? Math.min(weight, maxWeight) : weight;
    return findEnvelopeStatus(envelope, checkedWeight, moment / weight);
  };

  if (path.length === 1) {
    const status = findStatus(0, isAtTopInFlight);
    return status === 'within'
      ? []
      : [{ status, fromFuelUsed: 0, toFuelUsed: 0 }];
  }

  const limitWeights = [
    maxWeight,
    ...envelope.forwardLimits.map(({ weight }) => weight),
    ...envelope.aftLimits.map(({ weight }) => weight),
  ];
  const cuts = new Set([
    ...path.map(({ fuelUsed }) => fuelUsed),
    takeoffFuelUsed,
    ...limitWeights.map((weight) => ramp.weight - weight),
  ]);
  const pieces = [...cuts]
    .filter((fuelUsed) => fuelUsed >= 0 && fuelUsed <= landing.fuelUsed)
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
      const last = stretches.at(-1);
      if (last?.status === status && last.toFuelUsed === subFrom) {
        last.toFuelUsed = subTo;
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
      return findRoots(
        0,
        momentChange - (endLimitMoment - startLimitMoment),
        start.moment - startLimitMoment,
      )
        .filter((t) => t > 0 && t < 1)
        .map((t) => from + t * (to - from));
    }
    const armChange = endArm - startArm;
    const roots = findRoots(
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

/** Real roots of a t² + b t + c. */
function findRoots(a: number, b: number, c: number): number[] {
  if (a === 0) {
    return b === 0 ? [] : [-c / b];
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) {
    return [];
  }
  const root = Math.sqrt(discriminant);
  // Written so neither root loses precision when b is much larger than a and c.
  const q = -(b + Math.sign(b || 1) * root) / 2;
  return q === 0 ? [0] : [q / a, c / q];
}

function interpolatePath(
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
