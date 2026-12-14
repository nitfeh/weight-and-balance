import {
  type AdverseLoadings,
  findAdverseLoadings,
} from '@/adverse-loadings.js';
import {
  type EmptyWeight,
  findEmptyWeight,
  hasLateralData,
} from '@/aircraft-profile.js';
import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import { findStretchesOutside, interpolatePath } from '@/cg-path-stretches.js';
import { type CgPathPoint, findCgPath } from '@/cg-path.js';
import { checkEmptyWeightCgRange } from '@/empty-weight-cg-range.js';
import { isCheckedAtEnvelopeTop } from '@/external-load.js';
import {
  findFuelMoment,
  findMomentTableRange,
  findTankBallastFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { findGearUpPhases } from '@/gear-retraction.js';
import {
  findLateralEnvelopeMaxWeight,
  findLateralEnvelopeStatus,
  findLateralLimits,
} from '@/lateral-envelope.js';
import {
  type LoadingPhase,
  type LoadingPhaseName,
  type LoadingPhases,
  findLoadingAtFuelUsed,
  findLoadingPhases,
} from '@/loading-phases.js';
import { checkLoadingPhases } from '@/phase-checks.js';
import { findQuadraticRoots } from '@/quadratic.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type {
  BallastFuel,
  PermanentBallastOptions,
  TemporaryBallastGoal,
} from '@/schemas/ballast.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Loading } from '@/schemas/loading.js';
import type { Station } from '@/schemas/station.js';
import { checkStationWeights } from '@/station-checks.js';
import { type Violation, findViolations } from '@/violations.js';
import { findBallastWeight } from '@/weight-shift.js';

/** The least ballast weight that meets the goal, and the loading with it aboard. A weight of zero means the loading meets the goal as it is, and `loading` is the loading given. */
export interface BallastFound {
  status: 'found';
  weight: number;
  loading: Loading;
}

/** No ballast weight meets the goal within the weight limits. `cgOnlyWeight`, when there, is the least weight that brings the CG within the goal's limits with every weight limit left out. */
export interface BallastNotFound {
  status: 'none';
  cgOnlyWeight?: number;
}

/** Violations the ballast can't change, which hold whatever weight is added: a station or combined limit the ballast isn't part of, over its maximum. */
export interface BallastBlocked {
  status: 'blocked';
  violations: Violation[];
}

/** The outcome of a ballast search. */
export type BallastResult = BallastFound | BallastNotFound | BallastBlocked;

/** The least permanent ballast that brings the empty-weight CG within the profile's empty-weight CG range, the most it takes before the CG leaves the range on the other side, when it can, and the empty weight with the least aboard. */
export interface EmptyWeightCgRangeBallastFound {
  status: 'found';
  minWeight: number;
  maxWeight?: number;
  emptyWeight: EmptyWeight;
}

/** The least permanent ballast that brings the empty weight within the category's envelopes, the empty weight with it aboard, and the adverse loadings checked with it (FAA p. 7-7). `found` when the category's adverse loadings are within its envelopes too. `adverseLoadingOutside` when one isn't: the empty weight is within the envelopes, but this ballast doesn't make every legal loading so. */
export interface EnvelopeBallast {
  status: 'found' | 'adverseLoadingOutside';
  weight: number;
  emptyWeight: EmptyWeight;
  adverseLoadings: AdverseLoadings;
}

/** Permanent ballast for an empty weight: the empty weight without it, the ballast for the empty-weight CG range when the profile has one, and the ballast for the category's envelopes. `none` means no weight at the ballast's arm meets that target. */
export interface PermanentBallast {
  emptyWeight: EmptyWeight;
  emptyWeightCgRange?: EmptyWeightCgRangeBallastFound | { status: 'none' };
  envelope: EnvelopeBallast | { status: 'none' };
}

/**
 * Returns the least temporary ballast at a station that brings a loading within one envelope category's limits for a goal, with the loading carrying it as an object load. `withinFlightLimits` clears every error, and the CG path from takeoff to landing; `withinAllLimits` clears every warning as well, and the whole CG path. Envelope and lateral-envelope violations of other categories are left out. Each weight is judged by findViolations and checkCgPath; the least is the lowest weight they pass, to the last floating-point number.
 * Returns `blocked` with the violations the ballast can't change when another station or a combined limit without the station is over its maximum.
 * Throws a RangeError for any problem findLoadingPhases throws for, when the category has no envelope, and when the station is unknown, isn't a seat, seat row or cargo station, has a fixed weight, or is a seat or seat row with no free seat.
 */
export function findTemporaryBallast(
  profile: AircraftProfile,
  loading: Loading,
  stationId: string,
  category: string,
  goal: TemporaryBallastGoal,
): BallastResult {
  assertCategory(profile, category);
  const station = findBallastStation(profile, loading, stationId);
  const phases = findLoadingPhases(profile, loading);

  const blocking = findViolations(profile, phases, loading.loads).filter(
    (violation) =>
      (violation.code === 'overStationMaxWeight' &&
        violation.stationId !== station.id) ||
      (violation.code === 'overCombinedMaxWeight' &&
        !(profile.combinedLimits ?? []).some(
          ({ id, stationIds }) =>
            id === violation.combinedLimitId && stationIds.includes(station.id),
        )),
  );
  if (blocking.length > 0) {
    return { status: 'blocked', violations: blocking };
  }

  const withBallast = (weight: number): Loading =>
    weight === 0
      ? loading
      : {
          ...loading,
          loads: [
            ...loading.loads,
            { stationId: station.id, kind: 'object', weight },
          ],
        };

  const stationChecks = checkStationWeights(profile, loading.loads);
  const room = Math.min(
    findPhaseWeightRoom(profile, loading),
    ...stationChecks.stations
      .filter((check) => check.stationId === station.id)
      .map(({ weightMargin }) => weightMargin),
    ...stationChecks.combinedLimits
      .filter(({ combinedLimitId }) =>
        (profile.combinedLimits ?? []).some(
          ({ id, stationIds }) =>
            id === combinedLimitId && stationIds.includes(station.id),
        ),
      )
      .map(({ weightMargin }) => weightMargin),
  );

  const goalSpec: Goal = {
    category,
    isCounted:
      goal === 'withinFlightLimits'
        ? (violation) =>
            violation.severity === 'error' && isInCategory(violation, category)
        : (violation) => isInCategory(violation, category),
    isFlightPathOnly: goal === 'withinFlightLimits',
    isToFuelExhausted: false,
  };

  return solveBallast(
    profile,
    withBallast,
    goalSpec,
    room,
    findCgOnlyRoom(profile, category, phases.zeroFuel.weight),
  );
}

/**
 * Returns the least ballast fuel, shared among the given tanks in proportion to their usable capacity, that keeps a loading within one envelope category's limits all the way to flight fuel exhausted: every error, every violation at zero fuel, the CG at zero fuel with the landing gear retracted on a profile with a gear retraction moment change, as at takeoff and landing, and the CG path from takeoff until no usable fuel is left. Past landing the fuel burns by the burn sequence, each step burning at most what its tanks hold, and then from every tank together. Where a tank's fuel, with its ballast fuel, is below its moment table's lowest row, the table gives no moment, so the path there is checked only where the tank reaches that row and where it is empty; a weight with a tank below its table where a step ends, or before landing, doesn't meet the goal. Ballast fuel is added to any the loading already lists. Each weight is judged by findViolations and the CG path's stretches outside each envelope; the least is the lowest weight they pass, to the last floating-point number.
 * Returns `blocked` with the violations ballast fuel can't change when a station or combined limit is over its maximum.
 * Throws a RangeError for any problem findLoadingPhases throws for, when the category has no envelope, and when no tank is given or a tank is unknown or given twice.
 */
export function findBallastFuel(
  profile: AircraftProfile,
  loading: Loading,
  tankIds: readonly string[],
  category: string,
): BallastResult {
  assertCategory(profile, category);
  const tanks = tankIds.map((tankId) => {
    const tank = profile.fuelTanks.find(({ id }) => id === tankId);
    if (tank === undefined) {
      throw new RangeError(`No fuel tank with id "${tankId}"`);
    }
    return tank;
  });
  if (tanks.length === 0) {
    throw new RangeError('No tank given for ballast fuel');
  }
  if (new Set(tankIds).size !== tankIds.length) {
    throw new RangeError('A tank is given twice for ballast fuel');
  }
  const phases = findLoadingPhases(profile, loading);

  const blocking = findViolations(profile, phases, loading.loads).filter(
    ({ code }) =>
      code === 'overStationMaxWeight' || code === 'overCombinedMaxWeight',
  );
  if (blocking.length > 0) {
    return { status: 'blocked', violations: blocking };
  }

  const usable = new Map(
    resolveUsableFuel(profile, loading.fuelLoads).map(({ tankId, weight }) => [
      tankId,
      weight,
    ]),
  );
  const ballast = findTankBallastFuel(loading);
  const capacities = tanks.map(
    ({ capacity, unusableFuel }) => capacity - unusableFuel,
  );
  const totalCapacity = capacities.reduce((sum, capacity) => sum + capacity, 0);
  const shares = capacities.map((capacity) => capacity / totalCapacity);

  const withBallast = (weight: number): Loading => {
    if (weight === 0) {
      return loading;
    }
    const added = new Map<string, number>();
    let left = weight;
    tanks.forEach(({ id }, index) => {
      const share =
        index === tanks.length - 1
          ? Math.max(left, 0)
          : weight * (shares[index] ?? 0);
      added.set(id, share);
      left -= share;
    });
    const ballastFuel: BallastFuel[] = (loading.ballastFuel ?? []).map(
      (entry) => ({
        ...entry,
        weight: entry.weight + (added.get(entry.tankId) ?? 0),
      }),
    );
    for (const [tankId, addedWeight] of added) {
      if (!ballastFuel.some((entry) => entry.tankId === tankId)) {
        ballastFuel.push({ tankId, weight: addedWeight });
      }
    }
    return { ...loading, ballastFuel };
  };

  // The ballast fuel each tank can still take, as a total shared by usable capacity.
  let tankRoom = Number.POSITIVE_INFINITY;
  tanks.forEach((tank, index) => {
    const inTank = (usable.get(tank.id) ?? 0) + (ballast.get(tank.id) ?? 0);
    let room = (capacities[index] ?? 0) - inTank;
    if (hasMomentTable(tank)) {
      room = Math.min(room, findMomentTableRange(tank).highestWeight - inTank);
    }
    tankRoom = Math.min(tankRoom, room / (shares[index] ?? 1));
  });

  const goalSpec: Goal = {
    category,
    isCounted: (violation) =>
      (violation.severity === 'error' ||
        ('phase' in violation && violation.phase === 'zeroFuel')) &&
      isInCategory(violation, category),
    isFlightPathOnly: true,
    isToFuelExhausted: true,
  };

  return solveBallast(
    profile,
    withBallast,
    goalSpec,
    Math.min(tankRoom, findPhaseWeightRoom(profile, loading)),
    Math.min(
      tankRoom,
      findCgOnlyRoom(profile, category, phases.zeroFuel.weight),
    ),
  );
}

/**
 * Returns the permanent ballast at an arm for an empty weight with the given optional equipment installed: the least weight, and the most, that brings the empty-weight CG within the profile's empty-weight CG range, and the least that brings the empty weight within the category's envelopes and lateral envelopes, with no curtailment, with the adverse loadings run on the empty weight carrying it and that equipment (FAA pp. 7-7 and 7-8). Ballast becomes part of the basic empty weight. Each weight is judged by checkEmptyWeightCgRange or the envelopes' limits; the least is the lowest weight they pass and the most the highest, to the last floating-point number.
 * The envelope ballast is sized on the empty weight alone. Its status is `found` only when the category's adverse loadings are within its envelopes as well; otherwise it is `adverseLoadingOutside`, and that ballast doesn't make the aircraft acceptable to load. The search doesn't look for a weight the adverse loadings pass.
 * Throws a RangeError when the category has no envelope, on a profile with lateral data when no lateral arm is given, for an id that names no item, and for any problem findAdverseLoadings throws for.
 */
export function findPermanentBallast(
  profile: AircraftProfile,
  options: PermanentBallastOptions,
): PermanentBallast {
  assertCategory(profile, options.category);
  const isLateral = hasLateralData(profile);
  if (isLateral && options.lateralArm === undefined) {
    throw new RangeError(
      'The profile has lateral data but the ballast has no lateral arm',
    );
  }
  const emptyWeight = findEmptyWeight(profile, options.installedEquipmentIds);

  const withBallast = (weight: number): AircraftProfile => {
    if (weight === 0) {
      return profile;
    }
    const basicEmptyWeight = profile.basicEmptyWeight + weight;
    const ballasted: AircraftProfile = {
      ...profile,
      basicEmptyWeight,
      basicEmptyArm:
        (profile.basicEmptyWeight * profile.basicEmptyArm +
          weight * options.arm) /
        basicEmptyWeight,
    };
    if (profile.basicEmptyLateralArm !== undefined) {
      ballasted.basicEmptyLateralArm =
        (profile.basicEmptyWeight * profile.basicEmptyLateralArm +
          weight * (options.lateralArm ?? 0)) /
        basicEmptyWeight;
    }
    return ballasted;
  };
  const findBallastedEmptyWeight = (weight: number): EmptyWeight =>
    findEmptyWeight(withBallast(weight), options.installedEquipmentIds);

  const result: PermanentBallast = {
    emptyWeight,
    envelope: { status: 'none' },
  };

  if (profile.emptyWeightCgRange !== undefined) {
    const isWithinRange = (weight: number): boolean =>
      checkEmptyWeightCgRange(
        withBallast(weight),
        options.installedEquipmentIds,
      )?.isWithinRange === true;
    const range = findRangeBallast(
      emptyWeight,
      options.arm,
      profile.emptyWeightCgRange,
      isWithinRange,
    );
    result.emptyWeightCgRange =
      range === undefined
        ? { status: 'none' }
        : {
            status: 'found',
            minWeight: range.minWeight,
            ...(range.maxWeight !== undefined && {
              maxWeight: range.maxWeight,
            }),
            emptyWeight: findBallastedEmptyWeight(range.minWeight),
          };
  }

  const envelopes = profile.cgEnvelopes
    .filter((envelope) => envelope.category === options.category)
    .map(
      ({ curtailment: _curtailment, ...uncurtailed }): CgEnvelope =>
        uncurtailed,
    );
  const lateralEnvelopes = (profile.lateralEnvelopes ?? []).filter(
    (envelope) => envelope.category === options.category,
  );
  const findMarginsAt = (weight: number): Map<string, number> => {
    const margins = new Map<string, number>();
    const point = findBallastedEmptyWeight(weight);
    envelopes.forEach((envelope, index) => {
      addCgMargins(margins, `envelope:${index}`, envelope, point, false);
    });
    lateralEnvelopes.forEach((envelope, index) => {
      addLateralMargins(margins, `lateral:${index}`, envelope, point, false);
    });
    return margins;
  };
  const isWithinEnvelopes = (weight: number): boolean =>
    isEmptyWeightWithin(
      findBallastedEmptyWeight(weight),
      envelopes,
      lateralEnvelopes,
    );

  const weight = findLeastPassingWeight(
    isWithinEnvelopes,
    findMarginsAt,
    Math.min(...envelopes.map(findEnvelopeMaxWeight)) - emptyWeight.weight,
  );
  if (weight !== undefined) {
    const adverseLoadings = findAdverseLoadings(
      withEquipmentInBasicEmptyWeight(
        withBallast(weight),
        options.installedEquipmentIds,
      ),
      options.adverseLoading,
    );
    const isAdverseWithin = adverseLoadings.envelopes.every(
      ({ category, forward, aft }) =>
        category !== options.category ||
        (forward.check.status === 'within' && aft.check.status === 'within'),
    );
    result.envelope = {
      status: isAdverseWithin ? 'found' : 'adverseLoadingOutside',
      weight,
      emptyWeight: findBallastedEmptyWeight(weight),
      adverseLoadings,
    };
  }

  return result;
}

/** What a ballast search must clear: the violations it counts, against one category, and the CG path, from takeoff on or from the ramp, to landing or to flight fuel exhausted. */
interface Goal {
  category: string;
  isCounted: (violation: Violation) => boolean;
  isFlightPathOnly: boolean;
  isToFuelExhausted: boolean;
}

const cgViolationCodes = new Set<Violation['code']>([
  'aboveEnvelope',
  'forwardOfLimit',
  'aftOfLimit',
  'aboveLateralEnvelope',
  'leftOfLimit',
  'rightOfLimit',
]);

const phaseNames: readonly LoadingPhaseName[] = [
  'zeroFuel',
  'ramp',
  'takeoff',
  'landing',
];

function solveBallast(
  profile: AircraftProfile,
  withBallast: (weight: number) => Loading,
  goal: Goal,
  room: number,
  cgOnlyRoom: number,
): BallastResult {
  const weight = findLeastPassingWeight(
    (ballast) => isWithinGoal(profile, withBallast(ballast), goal),
    (ballast) => findGoalMargins(profile, withBallast(ballast), goal),
    room,
  );
  if (weight !== undefined) {
    return { status: 'found', weight, loading: withBallast(weight) };
  }

  const cgOnly: Goal = {
    ...goal,
    isCounted: (violation) =>
      cgViolationCodes.has(violation.code) && goal.isCounted(violation),
  };
  const cgOnlyWeight = findLeastPassingWeight(
    (ballast) => isWithinGoal(profile, withBallast(ballast), cgOnly),
    (ballast) => findGoalMargins(profile, withBallast(ballast), cgOnly),
    cgOnlyRoom,
  );
  return cgOnlyWeight === undefined
    ? { status: 'none' }
    : { status: 'none', cgOnlyWeight };
}

function isWithinGoal(
  profile: AircraftProfile,
  loading: Loading,
  goal: Goal,
): boolean {
  try {
    const phases = findLoadingPhases(profile, loading);
    if (
      findViolations(profile, phases, loading.loads).some(goal.isCounted) ||
      (goal.isToFuelExhausted &&
        findExhaustedGearUpViolations(profile, phases, loading.loads).some(
          goal.isCounted,
        ))
    ) {
      return false;
    }
    const runs = findGoalPath(profile, loading, goal);
    const ramp = runs[0]?.[0];
    // To fuel exhausted each point is checked on its own as well: the stretches between points can leave out a point that alone is outside, such as where a run starts.
    const checked = goal.isToFuelExhausted
      ? [...runs, ...runs.flat().map((point) => [point])]
      : runs;
    return profile.cgEnvelopes.every(
      (envelope) =>
        envelope.category !== goal.category ||
        checked.every((run) =>
          findStretchesOutside(
            envelope,
            run,
            loading.startAndTaxiFuel,
            isAtTopInFlight(profile, ramp, envelope),
          ).every(
            ({ toFuelUsed }) =>
              goal.isFlightPathOnly && toFuelUsed <= loading.startAndTaxiFuel,
          ),
        ),
    );
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
}

/** The CG path a goal checks, in runs: one to landing, or for flight fuel exhausted those findExhaustedPath gives. */
function findGoalPath(
  profile: AircraftProfile,
  loading: Loading,
  goal: Goal,
): CgPathPoint[][] {
  return goal.isToFuelExhausted
    ? findExhaustedPath(profile, loading)
    : [findCgPath(profile, loading)];
}

/** Whether the CG path is held at an envelope's top all the way, as checkCgPath holds it. */
function isAtTopInFlight(
  profile: AircraftProfile,
  ramp: LoadingPhase | undefined,
  envelope: CgEnvelope,
): boolean {
  return (
    ramp !== undefined &&
    isCheckedAtEnvelopeTop(
      profile,
      ramp,
      findEnvelopeMaxWeight(envelope),
      Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
    )
  );
}

/** The phases with zero fuel as takeoff and landing: flight fuel exhausted, a point in flight, checked as takeoff and landing are. */
function toFuelExhaustedPhases(phases: LoadingPhases): LoadingPhases {
  return { ...phases, takeoff: phases.zeroFuel, landing: phases.zeroFuel };
}

/** The violations at flight fuel exhausted with the landing gear retracted; none on a profile without a gear retraction moment change. */
function findExhaustedGearUpViolations(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: Loading['loads'],
): Violation[] {
  if (profile.gearRetractionMomentChange === undefined) {
    return [];
  }
  return findViolations(profile, toFuelExhaustedPhases(phases), loads).filter(
    (violation) => 'isGearUp' in violation,
  );
}

/**
 * The CG path from the ramp until no usable fuel is left, in runs. Fuel burns as findLoadingPhases burns it, and past landing goes on by the burn sequence, each step burning at most what its tanks hold, then from every tank together; with no burn sequence, from every tank in proportion to its usable fuel. Points fall where a step ends and where a tank's fuel, with its ballast fuel, reaches a moment table row, each as findLoadingPhases finds it on the loading burned to it, or from the fuel left in each tank where that throws; weight and moment change in a straight line between neighbouring points of a run. Below a moment table's lowest row the table gives no moment, so a run ends where a tank reaches that row and the next starts where it is empty.
 * Throws a RangeError for any problem findLoadingPhases throws for, when a step ends with a tank below its moment table, and when a tank is below its moment table before landing, as findCgPath does.
 */
function findExhaustedPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathPoint[][] {
  const { zeroFuel } = findLoadingPhases(profile, loading);
  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const ballast = findTankBallastFuel(loading);
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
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
  // The point as findLoadingPhases finds it: before landing on the loading, past it on the loading burned on to that point.
  const findPoint = (
    fuelUsed: number,
    fuelLeft: ReadonlyMap<string, number>,
  ): CgPathPoint => {
    try {
      return {
        ...(fuelUsed <= landingFuelUsed
          ? findLoadingAtFuelUsed(profile, loading, fuelUsed)
          : findLoadingPhases(profile, {
              ...loading,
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
    const burned = Math.min(stepWeight ?? stepFuel, stepFuel);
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
            fraction === 1 ? fuelUsed + burned : fuelUsed + fraction * burned,
            fuelLeft,
          ),
        );
      previous = fraction;
      isGap = false;
    }
    fuel = end;
    fuelUsed += burned;
  }

  return runs;
}

/** Margins in moment or weight units to every limit a goal checks: positive within, negative outside. A ballast weight where one changes sign is where the goal can start or stop being met. */
function findGoalMargins(
  profile: AircraftProfile,
  loading: Loading,
  goal: Goal,
): Map<string, number> {
  const margins = new Map<string, number>();
  try {
    const phases = findLoadingPhases(profile, loading);
    const checks = checkLoadingPhases(profile, phases);
    const gearUp =
      profile.gearRetractionMomentChange === undefined
        ? undefined
        : findGearUpPhases(profile, phases);
    const exhaustedGearUp =
      gearUp === undefined || !goal.isToFuelExhausted
        ? undefined
        : findGearUpPhases(profile, toFuelExhaustedPhases(phases)).takeoff;

    for (const phaseName of phaseNames) {
      const phase = phases[phaseName];
      const check = checks[phaseName];
      if (phaseName !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined) {
        margins.set(`weight:${phaseName}`, check.weightMargin);
      }
      if (check.externalLoad !== undefined) {
        margins.set(
          `grossWeight:${phaseName}`,
          check.externalLoad.grossWeightMargin,
        );
      }
      const points: [string, LoadingPhase][] = [[phaseName, phase]];
      if (
        gearUp !== undefined &&
        (phaseName === 'takeoff' || phaseName === 'landing')
      ) {
        points.push([`${phaseName}GearUp`, gearUp[phaseName]]);
      }
      if (exhaustedGearUp !== undefined && phaseName === 'zeroFuel') {
        points.push(['zeroFuelGearUp', exhaustedGearUp]);
      }
      const isAtTop = (maxWeight: number): boolean =>
        phaseName === 'ramp' ||
        isCheckedAtEnvelopeTop(profile, phase, maxWeight, check.maxWeight);

      profile.cgEnvelopes.forEach((envelope, index) => {
        if (envelope.category !== goal.category) {
          return;
        }
        const isHeld = isAtTop(findEnvelopeMaxWeight(envelope));
        for (const [key, point] of points) {
          addCgMargins(margins, `${key}:${index}`, envelope, point, isHeld);
        }
      });
      (profile.lateralEnvelopes ?? []).forEach((envelope, index) => {
        if (envelope.category !== goal.category) {
          return;
        }
        const isHeld = isAtTop(findLateralEnvelopeMaxWeight(envelope));
        for (const [key, point] of points) {
          addLateralMargins(
            margins,
            `${key}:lateral:${index}`,
            envelope,
            point,
            isHeld,
          );
        }
      });
    }

    const stationChecks = checkStationWeights(profile, loading.loads);
    for (const { stationId, weightMargin } of stationChecks.stations) {
      margins.set(`station:${stationId}`, weightMargin);
    }
    for (const {
      combinedLimitId,
      weightMargin,
    } of stationChecks.combinedLimits) {
      margins.set(`combinedLimit:${combinedLimitId}`, weightMargin);
    }

    const runs = findGoalPath(profile, loading, goal);
    const ramp = runs[0]?.[0];
    profile.cgEnvelopes.forEach((envelope, index) => {
      if (envelope.category !== goal.category) {
        return;
      }
      for (const run of runs) {
        addPathMargins(
          margins,
          `path:${index}`,
          envelope,
          run,
          isAtTopInFlight(profile, ramp, envelope),
          goal.isFlightPathOnly ? loading.startAndTaxiFuel : 0,
          loading.startAndTaxiFuel,
        );
      }
    });
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
  }
  return margins;
}

function addCgMargins(
  margins: Map<string, number>,
  key: string,
  envelope: CgEnvelope,
  point: { weight: number; moment: number },
  isHeld: boolean,
): void {
  const maxWeight = findEnvelopeMaxWeight(envelope);
  if (!isHeld) {
    margins.set(`${key}:top`, maxWeight - point.weight);
  }
  const limits = findCgLimits(
    envelope,
    isHeld ? Math.min(point.weight, maxWeight) : point.weight,
  );
  if (limits !== undefined) {
    margins.set(
      `${key}:forward`,
      point.moment - limits.forwardArm * point.weight,
    );
    margins.set(`${key}:aft`, limits.aftArm * point.weight - point.moment);
  }
}

function addLateralMargins(
  margins: Map<string, number>,
  key: string,
  envelope: AnyLateralEnvelope,
  point: {
    weight: number;
    arm: number;
    lateralMoment?: number;
  },
  isHeld: boolean,
): void {
  const maxWeight = findLateralEnvelopeMaxWeight(envelope);
  if (!isHeld) {
    margins.set(`${key}:top`, maxWeight - point.weight);
  }
  const limits = findLateralLimits(
    envelope,
    isHeld ? Math.min(point.weight, maxWeight) : point.weight,
    point.arm,
  );
  const lateralMoment = point.lateralMoment ?? 0;
  if (limits !== undefined) {
    margins.set(`${key}:left`, lateralMoment - limits.leftArm * point.weight);
    margins.set(`${key}:right`, limits.rightArm * point.weight - lateralMoment);
  }
}

/** The least margin to each side of an envelope along a run of the CG path from an amount of fuel used on, held at the envelope's top as checkCgPath holds it, kept when less than the margin already there from another run. */
function addPathMargins(
  margins: Map<string, number>,
  key: string,
  envelope: CgEnvelope,
  run: readonly CgPathPoint[],
  isAtTopInFlight: boolean,
  fromFuelUsed: number,
  takeoffFuelUsed: number,
): void {
  const [first] = run;
  const last = run.at(-1);
  if (first === undefined || last === undefined) {
    return;
  }
  const maxWeight = findEnvelopeMaxWeight(envelope);
  const limitWeights = [
    maxWeight,
    ...envelope.forwardLimits.map(({ weight }) => weight),
    ...envelope.aftLimits.map(({ weight }) => weight),
  ];
  const cuts = [
    ...new Set([
      ...run.map(({ fuelUsed }) => fuelUsed),
      fromFuelUsed,
      takeoffFuelUsed,
      ...limitWeights.map((weight) => first.fuelUsed + (first.weight - weight)),
    ]),
  ]
    .filter(
      (fuelUsed) =>
        fuelUsed >= Math.max(fromFuelUsed, first.fuelUsed) &&
        fuelUsed <= last.fuelUsed,
    )
    .sort((a, b) => a - b);

  const least = new Map<string, number>();
  const addAt = (fuelUsed: number, isHeld: boolean): Map<string, number> => {
    const point = interpolatePath(run, fuelUsed);
    const pointMargins = new Map<string, number>();
    addCgMargins(pointMargins, key, envelope, point, isHeld);
    for (const [side, margin] of pointMargins) {
      least.set(side, Math.min(least.get(side) ?? margin, margin));
    }
    return pointMargins;
  };

  if (cuts.length === 1 && cuts[0] !== undefined) {
    addAt(cuts[0], isAtTopInFlight || cuts[0] <= takeoffFuelUsed);
  }
  for (const [index, from] of cuts.entries()) {
    const to = cuts[index + 1];
    if (to === undefined) {
      break;
    }
    const isHeld = isAtTopInFlight || to <= takeoffFuelUsed;
    const middle = (from + to) / 2;
    const start = addAt(from, isHeld);
    const center = addAt(middle, isHeld);
    const end = addAt(to, isHeld);
    // Within a piece each margin is a quadratic in fuel used, least at an end or at its vertex.
    for (const [side, centerMargin] of center) {
      const startMargin = start.get(side);
      const endMargin = end.get(side);
      if (startMargin === undefined || endMargin === undefined) {
        continue;
      }
      const curvature = startMargin + endMargin - 2 * centerMargin;
      if (curvature > 0) {
        const vertex = (startMargin - endMargin) / (2 * curvature);
        if (vertex > -1 && vertex < 1) {
          addAt(middle + (vertex * (to - from)) / 2, isHeld);
        }
      }
    }
  }

  for (const [side, margin] of least) {
    const pathKey = `${side}:path`;
    margins.set(pathKey, Math.min(margins.get(pathKey) ?? margin, margin));
  }
}

/** Cells the search range starts with, and how many times a cell whose margins aren't quadratic may be halved before its ends become candidates. */
const startingCells = 16;
const maxHalvings = 16;

/**
 * The lowest weight from zero to `room` that `isPassing` passes, or undefined when none does. Candidates are the weights where a margin changes sign, from quadratics fitted over cells of the range, halving a cell where the fit fails. Each candidate and each midpoint between neighbouring candidates is judged in turn; at the first that passes, the boundary below it is narrowed to neighbouring numbers and the passing one returned.
 */
function findLeastPassingWeight(
  isPassing: (weight: number) => boolean,
  findMargins: (weight: number) => Map<string, number>,
  room: number,
): number | undefined {
  if (isPassing(0)) {
    return 0;
  }
  if (!(room > 0) || !Number.isFinite(room)) {
    return undefined;
  }

  const marginsAt = new Map<number, Map<string, number>>();
  const findMarginsOnce = (weight: number): Map<string, number> => {
    let margins = marginsAt.get(weight);
    if (margins === undefined) {
      margins = findMargins(weight);
      marginsAt.set(weight, margins);
    }
    return margins;
  };

  const candidates = new Set<number>([room]);
  const visit = (from: number, to: number, halvings: number): void => {
    const half = (to - from) / 2;
    const middle = from + half;
    const weights = [from, from + half / 2, middle, middle + half / 2, to];
    const values = weights.map(findMarginsOnce);
    const keys = new Set(values.flatMap((margins) => [...margins.keys()]));

    let isFitted = true;
    for (const key of keys) {
      const samples = values.map((margins) => margins.get(key));
      const [atFrom, atQuarter, atMiddle, atThreeQuarters, atTo] = samples;
      if (
        atFrom === undefined ||
        atQuarter === undefined ||
        atMiddle === undefined ||
        atThreeQuarters === undefined ||
        atTo === undefined
      ) {
        if (samples.some((sample) => sample !== undefined)) {
          isFitted = false;
        }
        continue;
      }
      // The quadratic through the ends and the middle, in s from -1 to 1.
      const a = (atFrom + atTo - 2 * atMiddle) / 2;
      const b = (atTo - atFrom) / 2;
      const c = atMiddle;
      const tolerance =
        1e-9 *
        (1 + Math.max(...samples.map((sample) => Math.abs(sample ?? 0))));
      if (
        Math.abs(a / 4 - b / 2 + c - atQuarter) > tolerance ||
        Math.abs(a / 4 + b / 2 + c - atThreeQuarters) > tolerance
      ) {
        isFitted = false;
        continue;
      }
      for (const s of findQuadraticRoots(a, b, c)) {
        if (s >= -1 && s <= 1) {
          candidates.add(middle + s * half);
        }
      }
    }

    if (isFitted) {
      return;
    }
    if (halvings >= maxHalvings) {
      candidates.add(from);
      candidates.add(to);
      return;
    }
    visit(from, middle, halvings + 1);
    visit(middle, to, halvings + 1);
  };
  for (let cell = 0; cell < startingCells; cell += 1) {
    visit(
      (room * cell) / startingCells,
      (room * (cell + 1)) / startingCells,
      0,
    );
  }

  const sorted = [...candidates]
    .filter((weight) => weight > 0 && weight <= room)
    .sort((a, b) => a - b);
  let failing = 0;
  for (const candidate of sorted) {
    for (const weight of [(failing + candidate) / 2, candidate]) {
      if (weight <= failing) {
        continue;
      }
      if (isPassing(weight)) {
        return narrowBoundary(failing, weight, isPassing);
      }
      failing = weight;
    }
  }
  return undefined;
}

/** The passing end of the boundary between a failing weight and a passing one, on either side of it, narrowed until no number lies between them. */
function narrowBoundary(
  failing: number,
  passing: number,
  isPassing: (weight: number) => boolean,
): number {
  let failingEnd = failing;
  let passingEnd = passing;
  for (let step = 0; step < 2000; step += 1) {
    const middle = passingEnd + (failingEnd - passingEnd) / 2;
    if (middle === passingEnd || middle === failingEnd) {
      break;
    }
    if (isPassing(middle)) {
      passingEnd = middle;
    } else {
      failingEnd = middle;
    }
  }
  return passingEnd;
}

/** The least and most permanent ballast that puts the empty-weight CG in the range. The CG moves steadily toward the ballast's arm as weight is added, so the weights that pass are one stretch, found from the weights that put the CG on each limit and narrowed by the range check itself. */
function findRangeBallast(
  emptyWeight: EmptyWeight,
  ballastArm: number,
  range: { forwardArm: number; aftArm: number },
  isWithinRange: (weight: number) => boolean,
): { minWeight: number; maxWeight?: number } | undefined {
  const { forwardArm, aftArm } = range;
  const isBallastInRange = ballastArm >= forwardArm && ballastArm <= aftArm;
  const weightTo = (limitArm: number): number | undefined => {
    try {
      return findBallastWeight(
        emptyWeight.weight,
        emptyWeight.arm,
        limitArm,
        ballastArm,
      );
    } catch (error) {
      if (error instanceof RangeError) {
        return undefined;
      }
      throw error;
    }
  };

  let passing: number;
  if (isWithinRange(0)) {
    passing = 0;
  } else {
    const nearArm = emptyWeight.arm < forwardArm ? forwardArm : aftArm;
    const farArm = nearArm === forwardArm ? aftArm : forwardArm;
    const toNear = weightTo(nearArm);
    if (toNear === undefined) {
      return undefined;
    }
    const toFar = isBallastInRange ? undefined : weightTo(farArm);
    passing = toFar === undefined ? 2 * toNear : (toNear + toFar) / 2;
    if (!isWithinRange(passing)) {
      if (isWithinRange(toNear)) {
        passing = toNear;
      } else {
        return undefined;
      }
    }
  }
  const minWeight =
    passing === 0 ? 0 : narrowBoundary(0, passing, isWithinRange);

  if (isBallastInRange) {
    return { minWeight };
  }
  const farArm = ballastArm > aftArm ? aftArm : forwardArm;
  const toFar = weightTo(farArm);
  if (toFar === undefined) {
    return { minWeight };
  }
  let failing = Math.max(2 * toFar, passing + 1);
  while (isWithinRange(failing)) {
    failing *= 2;
  }
  return {
    minWeight,
    maxWeight: narrowBoundary(failing, passing, isWithinRange),
  };
}

/** The profile with the given optional equipment, and no other, in its basic empty weight, which changes to match; the profile itself when that is already so. */
function withEquipmentInBasicEmptyWeight(
  profile: AircraftProfile,
  installedEquipmentIds: readonly string[],
): AircraftProfile {
  const installed = new Set(installedEquipmentIds);
  const equipment = profile.optionalEquipment ?? [];
  if (
    equipment.every(
      ({ id, inBasicEmptyWeight }) => installed.has(id) === inBasicEmptyWeight,
    )
  ) {
    return profile;
  }
  const emptyWeight = findEmptyWeight(profile, installedEquipmentIds);
  return {
    ...profile,
    basicEmptyWeight: emptyWeight.weight,
    basicEmptyArm: emptyWeight.arm,
    ...(emptyWeight.lateralArm !== undefined && {
      basicEmptyLateralArm: emptyWeight.lateralArm,
    }),
    optionalEquipment: equipment.map((item) => ({
      ...item,
      inBasicEmptyWeight: installed.has(item.id),
    })),
  };
}

function isEmptyWeightWithin(
  emptyWeight: EmptyWeight,
  envelopes: readonly CgEnvelope[],
  lateralEnvelopes: readonly AnyLateralEnvelope[],
): boolean {
  return (
    envelopes.every(
      (envelope) =>
        findEnvelopeStatus(envelope, emptyWeight.weight, emptyWeight.arm) ===
        'within',
    ) &&
    lateralEnvelopes.every(
      (envelope) =>
        findLateralEnvelopeStatus(
          envelope,
          emptyWeight.weight,
          emptyWeight.arm,
          emptyWeight.lateralArm ?? 0,
        ) === 'within',
    )
  );
}

function findBallastStation(
  profile: AircraftProfile,
  loading: Loading,
  stationId: string,
): Station {
  const station = profile.stations.find(({ id }) => id === stationId);
  if (station === undefined) {
    throw new RangeError(`No station with id "${stationId}"`);
  }
  if (station.type === 'aircraftItem' || station.type === 'cargoHook') {
    throw new RangeError(
      `Station "${stationId}" is not a seat, seat row or cargo station`,
    );
  }
  if ('fixedWeight' in station && station.fixedWeight !== undefined) {
    throw new RangeError(`Station "${stationId}" has a fixed weight`);
  }
  if (station.type === 'seat' || station.type === 'seatRow') {
    const seats = station.type === 'seat' ? 1 : station.seats;
    const persons = loading.loads.filter(
      (load) => load.stationId === stationId && load.kind === 'person',
    ).length;
    if (persons >= seats) {
      throw new RangeError(`Station "${stationId}" has no free seat`);
    }
  }
  return station;
}

function assertCategory(profile: AircraftProfile, category: string): void {
  if (!profile.cgEnvelopes.some((envelope) => envelope.category === category)) {
    throw new RangeError(`No envelope in category "${category}"`);
  }
}

function isInCategory(violation: Violation, category: string): boolean {
  return !('category' in violation) || violation.category === category;
}

/** The weight a loading can still take before a phase is over its maximum weight. */
function findPhaseWeightRoom(
  profile: AircraftProfile,
  loading: Loading,
): number {
  const checks = checkLoadingPhases(
    profile,
    findLoadingPhases(profile, loading),
  );
  return Math.min(
    ...phaseNames
      .filter(
        (phaseName) =>
          phaseName !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined,
      )
      .map((phaseName) => checks[phaseName].weightMargin),
  );
}

/** The weight that takes zero fuel weight to the top of the category's highest envelope or lateral envelope, past which every phase is above them. */
function findCgOnlyRoom(
  profile: AircraftProfile,
  category: string,
  zeroFuelWeight: number,
): number {
  return (
    Math.max(
      ...profile.cgEnvelopes
        .filter((envelope) => envelope.category === category)
        .map(findEnvelopeMaxWeight),
      ...(profile.lateralEnvelopes ?? [])
        .filter((envelope) => envelope.category === category)
        .map(findLateralEnvelopeMaxWeight),
    ) - zeroFuelWeight
  );
}
