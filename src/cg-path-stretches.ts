import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import type {
  CgPathPoint,
  CgPathStretch,
  LateralCgPathStretch,
} from '@/cg-path.js';
import { isCheckedAtEnvelopeTop } from '@/external-load.js';
import {
  findFuelMoment,
  findMomentTableRange,
  findRemainingFuel,
  findTankBallastFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import {
  findLateralEnvelopeMaxWeight,
  findLateralEnvelopeStatus,
  findLateralLimits,
  isLateralBandEnvelope,
} from '@/lateral-envelope.js';
import { findLoadingAtFuelUsed, findLoadingPhases } from '@/loading-phases.js';
import { findQuadraticRoots } from '@/quadratic.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgCurtailment, CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Loading } from '@/schemas/loading.js';

/** Returns every stretch of a CG path's runs over which it is outside an envelope, in order of fuel used: the path as findStretchesOutside checks it, gear down, and on a profile with a gear retraction moment change the path from takeoff on again with the gear retracted, forward or aft of a limit, marked `isGearUp`. Before takeoff, or all the way with an external load as checkCgPath holds it, a weight above the envelope's maximum weight is checked at that maximum weight. A stretch that ends before takeoff, or at it from before it, is marked `isBeforeTakeoff`. */
export function findEnvelopePathStretches(
  profile: AircraftProfile,
  envelope: CgEnvelope,
  runs: readonly (readonly CgPathPoint[])[],
  takeoffFuelUsed: number,
): CgPathStretch[] {
  const ramp = runs[0]?.[0];
  const isAtTopInFlight =
    ramp !== undefined &&
    isCheckedAtEnvelopeTop(
      profile,
      ramp,
      findEnvelopeMaxWeight(envelope),
      Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
    );
  const findIn = (path: readonly CgPathPoint[]) =>
    findStretchesOutside(envelope, path, takeoffFuelUsed, isAtTopInFlight);
  const momentChange = profile.gearRetractionMomentChange;
  const gearUp =
    momentChange === undefined
      ? []
      : findGearUpRuns(runs, momentChange, takeoffFuelUsed).flatMap((run) =>
          findIn(run)
            .filter(({ status }) => status !== 'aboveEnvelope')
            .map((stretch): CgPathStretch => ({ ...stretch, isGearUp: true })),
        );
  return markBeforeTakeoff(
    [...runs.flatMap(findIn), ...gearUp],
    takeoffFuelUsed,
  );
}

/** Returns every stretch of a CG path's runs over which its lateral CG is outside a lateral envelope, in order of fuel used, as findEnvelopePathStretches does for an envelope: gear down, and for a lateral envelope in weight bands, whose limits move with the CG arm, gear up from takeoff on, left or right of a limit. Throws a RangeError for a point with no lateral moment. */
export function findLateralPathStretches(
  profile: AircraftProfile,
  envelope: AnyLateralEnvelope,
  runs: readonly (readonly CgPathPoint[])[],
  takeoffFuelUsed: number,
): LateralCgPathStretch[] {
  const ramp = runs[0]?.[0];
  const isAtTopInFlight =
    ramp !== undefined &&
    isCheckedAtEnvelopeTop(
      profile,
      ramp,
      findLateralEnvelopeMaxWeight(envelope),
      Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
    );
  const findIn = (path: readonly CgPathPoint[]) =>
    findLateralStretchesOutside(
      envelope,
      path,
      takeoffFuelUsed,
      isAtTopInFlight,
    );
  const momentChange = profile.gearRetractionMomentChange;
  const gearUp =
    momentChange === undefined || !isLateralBandEnvelope(envelope)
      ? []
      : findGearUpRuns(runs, momentChange, takeoffFuelUsed).flatMap((run) =>
          findIn(run)
            .filter(({ status }) => status !== 'aboveEnvelope')
            .map((stretch): LateralCgPathStretch => ({
              ...stretch,
              isGearUp: true,
            })),
        );
  return markBeforeTakeoff(
    [...runs.flatMap(findIn), ...gearUp],
    takeoffFuelUsed,
  );
}

function markBeforeTakeoff<
  Stretch extends {
    fromFuelUsed: number;
    toFuelUsed: number;
    isBeforeTakeoff?: true;
  },
>(stretches: Stretch[], takeoffFuelUsed: number): Stretch[] {
  return stretches
    .map((stretch) =>
      stretch.fromFuelUsed < takeoffFuelUsed &&
      stretch.toFuelUsed <= takeoffFuelUsed
        ? { ...stretch, isBeforeTakeoff: true as const }
        : stretch,
    )
    .sort((a, b) => a.fromFuelUsed - b.fromFuelUsed);
}

/** Returns every stretch of a CG path over which it is outside an envelope, from its first point to its last, which needn't be the ramp and landing. Weight and moment change in a straight line between neighbouring points. Before takeoff, or all the way when `isAtTopInFlight`, a weight above the envelope's maximum weight is checked against the CG limits at that maximum weight. A point on a limit is within. */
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
    ...findWeightCrossings(path, limitWeights),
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

/** The fuel used strictly between neighbouring points of a CG path at which its weight, straight in fuel used between them, equals one of some weights. */
function findWeightCrossings(
  path: readonly CgPathPoint[],
  weights: readonly number[],
): number[] {
  return path.flatMap((lower, index) => {
    const upper = path[index + 1];
    if (upper === undefined || upper.weight === lower.weight) {
      return [];
    }
    return weights
      .map((weight) => (weight - lower.weight) / (upper.weight - lower.weight))
      .filter((t) => t > 0 && t < 1)
      .map((t) => lower.fuelUsed + t * (upper.fuelUsed - lower.fuelUsed));
  });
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
  // A piece is cut where the weight reaches the envelope's top, so it lies wholly above the top or wholly below it. Its middle says which: an end's weight can be a rounding error either side of the top.
  const isAboveTop = (start.weight + end.weight) / 2 > maxWeight;
  if (isAboveTop && !isAtTop) {
    return [];
  }
  const startWeight = Math.min(start.weight, maxWeight);
  const endWeight = Math.min(end.weight, maxWeight);
  const startLimits = findCgLimits(envelope, startWeight);
  const endLimits = findCgLimits(envelope, endWeight);
  if (startLimits === undefined || endLimits === undefined) {
    return [];
  }

  const weightChange = end.weight - start.weight;
  const momentChange = end.moment - start.moment;
  // A curtailment adds a moment to a line that is straight in arm, so the line is read without it and the moment taken off, unless the limits are held at the top, where they are constant.
  const { curtailment, ...uncurtailed } = envelope;
  const limitPairs: [number, number, number][] =
    curtailment === undefined ||
    isAboveTop ||
    envelope.interpolation === 'moment'
      ? [
          [startLimits.forwardArm, endLimits.forwardArm, 0],
          [startLimits.aftArm, endLimits.aftArm, 0],
        ]
      : findUncurtailedPairs(uncurtailed, startWeight, endWeight, curtailment);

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

/** The weight and moment of a CG path at an amount of fuel used, and the lateral moment when the path's points have one. */
export interface PathValues {
  weight: number;
  moment: number;
  lateralMoment?: number;
}

/** Returns the weight, moment and lateral moment of a CG path at an amount of fuel used, in a straight line between neighbouring points. Throws a RangeError past the path's last point. */
export function interpolatePath(
  path: readonly CgPathPoint[],
  fuelUsed: number,
): PathValues {
  const upperIndex = path.findIndex((point) => point.fuelUsed >= fuelUsed);
  const upper = path[upperIndex];
  const lower = path[upperIndex - 1];
  if (upper === undefined) {
    throw new RangeError(`Fuel used ${fuelUsed} is past the end of the path`);
  }
  if (upper.fuelUsed === fuelUsed || lower === undefined) {
    return {
      weight: upper.weight,
      moment: upper.moment,
      ...(upper.lateralMoment !== undefined && {
        lateralMoment: upper.lateralMoment,
      }),
    };
  }
  const t = (fuelUsed - lower.fuelUsed) / (upper.fuelUsed - lower.fuelUsed);
  return {
    weight: lower.weight + t * (upper.weight - lower.weight),
    moment: lower.moment + t * (upper.moment - lower.moment),
    ...(lower.lateralMoment !== undefined &&
      upper.lateralMoment !== undefined && {
        lateralMoment:
          lower.lateralMoment + t * (upper.lateralMoment - lower.lateralMoment),
      }),
  };
}

/** Returns the runs of a CG path from takeoff on with the landing gear retracted: each point's moment plus `momentChange`, its weight and lateral moment unchanged. A run that starts before takeoff starts at takeoff, at a point found between its neighbours; a run that ends before takeoff is left out. */
export function findGearUpRuns(
  runs: readonly (readonly CgPathPoint[])[],
  momentChange: number,
  takeoffFuelUsed: number,
): CgPathPoint[][] {
  return runs
    .map((run) => {
      const inFlight = run.filter(
        ({ fuelUsed }) => fuelUsed >= takeoffFuelUsed,
      );
      const [first] = inFlight;
      const [runStart] = run;
      if (
        first !== undefined &&
        runStart !== undefined &&
        runStart.fuelUsed < takeoffFuelUsed &&
        first.fuelUsed > takeoffFuelUsed
      ) {
        inFlight.unshift({
          ...first,
          ...toPoint(takeoffFuelUsed, interpolatePath(run, takeoffFuelUsed)),
        });
      }
      return inFlight.map((point) => ({
        ...point,
        ...toPoint(point.fuelUsed, {
          weight: point.weight,
          moment: point.moment + momentChange,
          ...(point.lateralMoment !== undefined && {
            lateralMoment: point.lateralMoment,
          }),
        }),
      }));
    })
    .filter((run) => run.length > 0);
}

function toPoint(
  fuelUsed: number,
  { weight, moment, lateralMoment }: PathValues,
): Omit<CgPathPoint, 'externalLoadWeight'> {
  return {
    fuelUsed,
    weight,
    moment,
    arm: moment / weight,
    ...(lateralMoment !== undefined && {
      lateralMoment,
      lateralArm: lateralMoment / weight,
    }),
  };
}

/** Returns every stretch of a CG path over which its lateral CG is outside a lateral envelope, as findStretchesOutside does for an envelope: weight, moment and lateral moment change in a straight line between neighbouring points, and before takeoff, or all the way when `isAtTopInFlight`, a weight above the envelope's maximum weight is checked against the lateral limits at that maximum weight. A point on a limit is within. Throws a RangeError for a point with no lateral moment. */
export function findLateralStretchesOutside(
  envelope: AnyLateralEnvelope,
  path: readonly CgPathPoint[],
  takeoffFuelUsed: number,
  isAtTopInFlight: boolean,
): LateralCgPathStretch[] {
  const [first] = path;
  if (first === undefined) {
    return [];
  }

  const findStatus = (fuelUsed: number, isAtTop: boolean) => {
    const point = interpolatePath(path, fuelUsed);
    const { weight, moment } = point;
    return findLateralEnvelopeStatus(
      envelope,
      isAtTop
        ? Math.min(weight, findLateralEnvelopeMaxWeight(envelope))
        : weight,
      moment / weight,
      assertLateralMoment(point) / weight,
    );
  };

  if (path.length === 1) {
    const status = findStatus(first.fuelUsed, isAtTopInFlight);
    return status === 'within'
      ? []
      : [{ status, fromFuelUsed: first.fuelUsed, toFuelUsed: first.fuelUsed }];
  }

  const stretches: LateralCgPathStretch[] = [];
  const pieces = findLateralPathCuts(envelope, path, [takeoffFuelUsed]);
  for (const [index, from] of pieces.entries()) {
    const to = pieces[index + 1];
    if (to === undefined) {
      break;
    }
    const isAtTop = isAtTopInFlight || to <= takeoffFuelUsed;
    const subCuts = [
      from,
      ...findLateralMarginRoots(envelope, path, from, to, isAtTop),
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

/** Returns the fuel used, from a path's first point to its last, at which its lateral limits change form: the path's points, the extra cuts given, where the weight reaches the envelope's maximum weight, a limit point's weight or a band's maximum weight, and for weight bands where the CG arm reaches a band limit point's arm. Between neighbouring cuts each lateral margin times the weight is a quadratic in fuel used, or a straight line. */
export function findLateralPathCuts(
  envelope: AnyLateralEnvelope,
  path: readonly CgPathPoint[],
  extraCuts: readonly number[],
): number[] {
  const [first] = path;
  const last = path.at(-1);
  if (first === undefined || last === undefined) {
    return [];
  }
  const limitWeights = isLateralBandEnvelope(envelope)
    ? envelope.bands.map(({ maxWeight }) => maxWeight)
    : [
        findLateralEnvelopeMaxWeight(envelope),
        ...envelope.leftLimits.map(({ weight }) => weight),
        ...envelope.rightLimits.map(({ weight }) => weight),
      ];
  const limitArms = isLateralBandEnvelope(envelope)
    ? envelope.bands.flatMap(({ leftLimits, rightLimits }) =>
        [...leftLimits, ...rightLimits].map(({ arm }) => arm),
      )
    : [];
  const armCuts = path.flatMap((lower, index) => {
    const upper = path[index + 1];
    if (upper === undefined) {
      return [];
    }
    return limitArms.flatMap((arm) =>
      findQuadraticRoots(
        0,
        upper.moment - lower.moment - arm * (upper.weight - lower.weight),
        lower.moment - arm * lower.weight,
      )
        .filter((t) => t > 0 && t < 1)
        .map((t) => lower.fuelUsed + t * (upper.fuelUsed - lower.fuelUsed)),
    );
  });

  return [
    ...new Set([
      ...path.map(({ fuelUsed }) => fuelUsed),
      ...extraCuts,
      ...findWeightCrossings(path, limitWeights),
      ...armCuts,
    ]),
  ]
    .filter(
      (fuelUsed) => fuelUsed >= first.fuelUsed && fuelUsed <= last.fuelUsed,
    )
    .sort((a, b) => a - b);
}

/** Returns the lateral moment of a path point, or throws a RangeError when it has none, as on a profile with lateral envelopes but no lateral data. */
export function assertLateralMoment(point: PathValues): number {
  if (point.lateralMoment === undefined) {
    throw new RangeError(
      'The profile has lateral envelopes but the CG path has no lateral CG',
    );
  }
  return point.lateralMoment;
}

/** The fuel used strictly inside a piece at which the lateral CG arm equals a lateral limit. Within a piece each margin times the weight is a quadratic in fuel used, found from its value at a quarter, a half and three quarters of the way: weight bands' limits jump where a band ends, so a piece's ends can belong to its neighbours. */
function findLateralMarginRoots(
  envelope: AnyLateralEnvelope,
  path: readonly CgPathPoint[],
  from: number,
  to: number,
  isAtTop: boolean,
): number[] {
  const maxWeight = findLateralEnvelopeMaxWeight(envelope);
  const marginsAt = (fraction: number): [number, number] | undefined => {
    const point = interpolatePath(path, from + fraction * (to - from));
    const { weight, moment } = point;
    const limits = findLateralLimits(
      envelope,
      isAtTop ? Math.min(weight, maxWeight) : weight,
      moment / weight,
    );
    if (limits === undefined) {
      return undefined;
    }
    const lateralMoment = assertLateralMoment(point);
    return [
      lateralMoment - limits.leftArm * weight,
      limits.rightArm * weight - lateralMoment,
    ];
  };
  const quarter = marginsAt(0.25);
  const half = marginsAt(0.5);
  const threeQuarters = marginsAt(0.75);
  if (
    quarter === undefined ||
    half === undefined ||
    threeQuarters === undefined
  ) {
    return [];
  }

  return [0, 1].flatMap((side) => {
    const a = quarter[side] ?? 0;
    const b = half[side] ?? 0;
    const c = threeQuarters[side] ?? 0;
    // The quadratic through the three, in the fraction of the way t: with u = 4t − 2, b + (c − a) u / 2 + (a + c − 2b) u² / 2.
    const curvature = a + c - 2 * b;
    return findQuadraticRoots(
      8 * curvature,
      2 * (c - a) - 8 * curvature,
      b - (c - a) + 2 * curvature,
    )
      .filter((t) => t > 0 && t < 1)
      .map((t) => from + t * (to - from));
  });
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
    let fuelLateralMoment = 0;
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
      fuelLateralMoment += weight * (tank.lateralArm ?? 0);
    }
    const weight = zeroFuel.weight + fuelWeight;
    const moment = zeroFuel.moment + fuelMoment;
    const lateralMoment =
      zeroFuel.lateralMoment === undefined
        ? undefined
        : zeroFuel.lateralMoment + fuelLateralMoment;
    return {
      fuelUsed,
      weight,
      moment,
      arm: moment / weight,
      ...(lateralMoment !== undefined && {
        lateralMoment,
        lateralArm: lateralMoment / weight,
      }),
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
