import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import type { CgPathPoint, CgPathStretch } from '@/cg-path.js';
import {
  findFuelMoment,
  findMomentTableRange,
  findRemainingFuel,
  findTankBallastFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { findLoadingAtFuelUsed, findLoadingPhases } from '@/loading-phases.js';
import { findQuadraticRoots } from '@/quadratic.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgCurtailment, CgEnvelope } from '@/schemas/cg-envelope.js';
import type { Loading } from '@/schemas/loading.js';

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

/** Returns findCgPath's points. */
export function findPathPoints(
  profile: AircraftProfile,
  loading: Loading,
): CgPathPoint[] {
  findLoadingAtFuelUsed(profile, loading, 0);

  return findBreakpoints(profile, loading).map((fuelUsed) => ({
    fuelUsed,
    ...findLoadingAtFuelUsed(profile, loading, fuelUsed),
  }));
}

/** Returns the CG path from the ramp to the last landing, in runs: findCgPath's, or when the loading's destination alternates take it past the destination's landing, findExhaustedPath's up to the farthest alternate's landing, so a tank's fuel below its moment table past the destination's landing splits the path where findCgPath throws. Throws a RangeError as findCgPath does, or past the destination's landing as findExhaustedPath does. */
export function findLandingPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathPoint[][] {
  const lastFuelUsed = findLastLandingFuelUsed(loading);
  return lastFuelUsed > loading.startAndTaxiFuel + loading.fuelBurned
    ? findExhaustedPath(profile, loading, lastFuelUsed)
    : [findPathPoints(profile, loading)];
}

/** The fuel used at the last landing: the farthest destination alternate's, or the destination's when the loading has none. */
function findLastLandingFuelUsed(loading: Loading): number {
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  return Math.max(
    landingFuelUsed,
    ...(loading.alternates ?? []).map(
      ({ alternateFuel }) => landingFuelUsed + alternateFuel,
    ),
  );
}

/**
 * Returns the CG path from the ramp until no usable fuel is left, or only to `toFuelUsed`, in runs. Fuel burns as findLoadingPhases burns it, and past the destination's landing goes on by the burn sequence, each step burning at most what its tanks hold, then from every tank together; with no burn sequence, from every tank in proportion to its usable fuel. Points fall where a step ends and where a tank's fuel, with its ballast fuel, reaches a moment table row, each as findLoadingPhases finds it on the loading burned to it, or from the fuel left in each tank where that throws; weight and moment change in a straight line between neighbouring points of a run. Below a moment table's lowest row the table gives no moment, so a run ends where a tank reaches that row and the next starts where it is empty.
 * Throws a RangeError for any problem findLoadingPhases throws for, when a step ends with a tank below its moment table, and when a tank is below its moment table before landing, as findCgPath does.
 */
export function findExhaustedPath(
  profile: AircraftProfile,
  loading: Loading,
  toFuelUsed = Infinity,
): CgPathPoint[][] {
  const { zeroFuel } = findLoadingPhases(profile, loading);
  // Past the last landing the loading is burned on to each point, which its destination alternates' fuel would overrun.
  const { alternates: _alternates, ...withoutAlternates } = loading;
  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const ballast = findTankBallastFuel(loading);
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  const lastLandingFuelUsed = findLastLandingFuelUsed(loading);
  let fuel = new Map(
    resolveUsableFuel(profile, loading.fuelLoads).map(({ tankId, weight }) => [
      tankId,
      weight,
    ]),
  );
  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const steps = [...(burnSequence ?? []), { tankIds: [...fuel.keys()] }];

  // The point from the fuel left in each tank, where the engine can't find it: a tank the burn leaves a hair above empty, below its moment table, or a step asking for more than its tanks hold.
  const findPointFromFuelLeft = (
    fuelUsed: number,
    fuelLeft: ReadonlyMap<string, number>,
  ): CgPathPoint => {
    let fuelWeight = 0;
    let fuelMoment = 0;
    for (const [tankId, weight] of fuelLeft) {
      const tank = tanks.get(tankId);
      if (tank === undefined) {
        continue;
      }
      const ballastWeight = ballast.get(tankId) ?? 0;
      fuelWeight += weight;
      fuelMoment +=
        ballastWeight > 0 && hasMomentTable(tank)
          ? findFuelMoment(tank, weight + ballastWeight) -
            findFuelMoment(tank, ballastWeight)
          : findFuelMoment(tank, weight);
    }
    const weight = zeroFuel.weight + fuelWeight;
    const moment = zeroFuel.moment + fuelMoment;
    return {
      fuelUsed,
      weight,
      moment,
      arm: moment / weight,
      ...(zeroFuel.externalLoadWeight !== undefined && {
        externalLoadWeight: zeroFuel.externalLoadWeight,
      }),
    };
  };
  // The point as findLoadingPhases finds it: up to the last landing on the loading, past it on the loading burned on to that point.
  const findPoint = (
    fuelUsed: number,
    fuelLeft: ReadonlyMap<string, number>,
  ): CgPathPoint => {
    try {
      return {
        ...(fuelUsed <= lastLandingFuelUsed
          ? findLoadingAtFuelUsed(profile, loading, fuelUsed)
          : findLoadingPhases(profile, {
              ...withoutAlternates,
              ...(burnSequence !== undefined && { burnSequence: steps }),
              fuelBurned: fuelUsed - loading.startAndTaxiFuel,
            }).landing),
        fuelUsed,
      };
    } catch (error) {
      if (error instanceof RangeError) {
        return findPointFromFuelLeft(fuelUsed, fuelLeft);
      }
      throw error;
    }
  };
  const isComputable = (fuelLeft: ReadonlyMap<string, number>): boolean => {
    try {
      findPointFromFuelLeft(0, fuelLeft);
      return true;
    } catch (error) {
      if (error instanceof RangeError) {
        return false;
      }
      throw error;
    }
  };

  const runs: CgPathPoint[][] = [[findPoint(0, fuel)]];
  let fuelUsed = 0;
  for (const { tankIds, weight: stepWeight } of steps) {
    if (fuelUsed >= toFuelUsed) {
      break;
    }
    const start = new Map(
      tankIds
        .map((tankId): [string, number] => [tankId, fuel.get(tankId) ?? 0])
        .filter(([, weight]) => weight > 0),
    );
    const stepFuel = [...start.values()].reduce(
      (sum, weight) => sum + weight,
      0,
    );
    if (stepFuel === 0) {
      continue;
    }
    // The step that reaches `toFuelUsed` ends there, at exactly that fuel used.
    const isLastStep =
      toFuelUsed - fuelUsed <= Math.min(stepWeight ?? stepFuel, stepFuel);
    const burned = isLastStep
      ? toFuelUsed - fuelUsed
      : Math.min(stepWeight ?? stepFuel, stepFuel);
    const endFuelUsed = isLastStep ? toFuelUsed : fuelUsed + burned;
    const fuelAfter = (fraction: number): Map<string, number> => {
      const fuelLeft = new Map(fuel);
      for (const [tankId, weight] of start) {
        fuelLeft.set(
          tankId,
          fraction === 1 && burned === stepFuel
            ? 0
            : (weight * (stepFuel - fraction * burned)) / stepFuel,
        );
      }
      return fuelLeft;
    };

    // The fractions of the step's burn at which a tank's fuel, with its ballast fuel, reaches a moment table row, and the fuel it holds there.
    const end = fuelAfter(1);
    const rows = new Map<number, [string, number][]>([[1, []]]);
    for (const [tankId, weight] of start) {
      const tank = tanks.get(tankId);
      if (tank === undefined || !hasMomentTable(tank)) {
        continue;
      }
      const ballastWeight = ballast.get(tankId) ?? 0;
      const from = weight + ballastWeight;
      const to = (end.get(tankId) ?? 0) + ballastWeight;
      for (const { weight: row } of tank.momentTable) {
        if (row > to && row < from) {
          const fraction = (from - row) / (from - to);
          rows.set(fraction, [
            ...(rows.get(fraction) ?? []),
            [tankId, row - ballastWeight],
          ]);
        }
      }
    }

    // A row another tank reaches while below its own table is skipped; the end of a step must be found.
    let previous = 0;
    let isGap = false;
    for (const [fraction, atRows] of [...rows].sort(([a], [b]) => a - b)) {
      const fuelLeft = fuelAfter(fraction);
      for (const [tankId, weight] of atRows) {
        fuelLeft.set(tankId, weight);
      }
      if (fraction < 1 && !isComputable(fuelLeft)) {
        isGap = true;
        continue;
      }
      if (isGap || !isComputable(fuelAfter((previous + fraction) / 2))) {
        const gapFuelUsed = fuelUsed + previous * burned;
        if (gapFuelUsed < landingFuelUsed) {
          throw new RangeError(
            `Usable fuel passes below a moment table before landing, from fuel used ${gapFuelUsed}`,
          );
        }
        runs.push([]);
      }
      runs
        .at(-1)
        ?.push(
          findPoint(
            fraction === 1 ? endFuelUsed : fuelUsed + fraction * burned,
            fuelLeft,
          ),
        );
      previous = fraction;
      isGap = false;
    }
    fuel = end;
    fuelUsed = endFuelUsed;
  }

  return runs;
}

function findBreakpoints(profile: AircraftProfile, loading: Loading): number[] {
  const usableFuel = resolveUsableFuel(profile, loading.fuelLoads);
  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  const alternateFuelUsed = (loading.alternates ?? []).map(
    ({ alternateFuel }) => landingFuelUsed + alternateFuel,
  );
  const lastFuelUsed = Math.max(landingFuelUsed, ...alternateFuelUsed);
  const cuts = new Set([
    0,
    loading.startAndTaxiFuel,
    landingFuelUsed,
    ...alternateFuelUsed,
  ]);

  if (burnSequence !== undefined) {
    let fuelUsed = 0;
    for (const { tankIds, weight } of burnSequence) {
      if (fuelUsed >= lastFuelUsed) {
        break;
      }
      const remaining = findRemainingFuel(usableFuel, fuelUsed, burnSequence);
      const fuelInTanks = remaining
        .filter(({ tankId }) => tankIds.includes(tankId))
        .reduce((sum, { weight: inTank }) => sum + inTank, 0);
      fuelUsed = Math.min(lastFuelUsed, fuelUsed + (weight ?? fuelInTanks));
      cuts.add(fuelUsed);
    }
  }

  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const ballast = findTankBallastFuel(loading);
  const sorted = [...cuts].sort((a, b) => a - b);
  for (const [index, from] of sorted.entries()) {
    const to = sorted[index + 1];
    if (to === undefined) {
      break;
    }
    const before = findRemainingFuel(usableFuel, from, burnSequence);
    const after = findRemainingFuel(usableFuel, to, burnSequence);

    before.forEach(({ tankId, weight: usableStart }, tankIndex) => {
      const usableEnd = after[tankIndex]?.weight ?? usableStart;
      const tank = tanks.get(tankId);
      if (
        tank === undefined ||
        !hasMomentTable(tank) ||
        usableEnd >= usableStart
      ) {
        return;
      }
      // The moment table is read at the fuel in the tank, ballast fuel included.
      const ballastWeight = ballast.get(tankId) ?? 0;
      const start = usableStart + ballastWeight;
      const end = usableEnd + ballastWeight;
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
