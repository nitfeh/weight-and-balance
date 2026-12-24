import {
  type AdverseLoading,
  type AdverseLoadings,
  assertAdverseLoadingOptions,
  findAdverseLoadings,
} from '@/adverse-loadings.js';
import {
  type EmptyWeight,
  findEmptyWeight,
  hasLateralData,
} from '@/aircraft-profile.js';
import { assertCategory } from '@/assertions.js';
import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import {
  type PathValues,
  assertLateralMoment,
  findEnvelopePathStretches,
  findExhaustedPath,
  findGearUpRuns,
  findLandingPath,
  findLateralPathCuts,
  findLateralPathStretches,
  interpolatePath,
} from '@/cg-path-stretches.js';
import type { CgPathPoint } from '@/cg-path.js';
import { checkEmptyWeightCgRange } from '@/empty-weight-cg-range.js';
import { hasCargoHook, isCheckedAtEnvelopeTop } from '@/external-load.js';
import { checkFloorLoads } from '@/floor-loading.js';
import {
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
  isLateralBandEnvelope,
} from '@/lateral-envelope.js';
import {
  type LoadingPhase,
  type LoadingPhaseName,
  type LoadingPhases,
  findLoadingPhases,
} from '@/loading-phases.js';
import {
  type PhaseCheck,
  checkLoadingPhases,
  isMaxWeightChecked,
} from '@/phase-checks.js';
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

/** The least ballast weight that meets the goal, and the loading with it aboard. A weight of zero means the loading meets the goal as it is, and `loading` is the loading given. `maxWeight` is the most ballast that still meets it with no weight found between the two that doesn't: a weight rounded up for display must not pass it. */
export interface BallastFound {
  status: 'found';
  weight: number;
  maxWeight: number;
  loading: Loading;
}

/** No ballast weight meets the goal within the weight limits. `cgOnlyWeight`, when there, is the least weight that brings the CG within the goal's limits with every weight limit left out. */
export interface BallastNotFound {
  status: 'none';
  cgOnlyWeight?: number;
}

/** Violations the ballast can't change, which hold whatever weight is added: a station or combined limit the ballast isn't part of, over its maximum, or a seat below its minimum, which ballast doesn't count toward. */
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

/** The least permanent ballast that brings the empty weight within the category's envelopes, the empty weight with it aboard, and the adverse loadings checked with it (FAA p. 7-7): `adverseLoadings` by the rule asked for, and `mostAdverseLoadings` by `everyCombination`, the same object when that is the rule. An adverse loading is within when its check is `within` and it has no violations. `found` when every one is within: then no loading at takeoff with that equipment, a pilot at the occupant weight and occupants of at most it is outside the category's uncurtailed limits. `adverseLoadingOutside` when one that isn't below a minimum is outside: the empty weight is within the envelopes, but this ballast doesn't make every legal loading so, unless the loading found breaks a combined limit that overlaps another. `adverseLoadingNotJudged` when none is outside but a legal loading may still be: the rule's loading is below a minimum, the most adverse one is below a minimum and outside, the category has a lateral envelope in weight bands, whose most left and most right loadings aren't searched, the profile has a cargo hook and a maximum external-load gross weight, which lets a loading weigh more than the search goes, or an adverse loading is `isOverMaxWeight`, so that no legal loading exists. */
export interface EnvelopeBallast {
  status: 'found' | 'adverseLoadingOutside' | 'adverseLoadingNotJudged';
  weight: number;
  emptyWeight: EmptyWeight;
  adverseLoadings: AdverseLoadings;
  mostAdverseLoadings: AdverseLoadings;
}

/** The least permanent ballast that brings the empty weight within the category's envelopes and the empty weight with it aboard, when findAdverseLoadings throws for the adverse loadings: `error` is its message, and whether every legal loading is within is unknown. */
export interface EnvelopeBallastNotChecked {
  status: 'adverseLoadingError';
  weight: number;
  emptyWeight: EmptyWeight;
  error: string;
}

/** Permanent ballast for an empty weight: the empty weight without it, the ballast for the empty-weight CG range when the profile has one, and the ballast for the category's envelopes. `none` means no weight at the ballast's arm meets that target. */
export interface PermanentBallast {
  emptyWeight: EmptyWeight;
  emptyWeightCgRange?: EmptyWeightCgRangeBallastFound | { status: 'none' };
  envelope: EnvelopeBallast | EnvelopeBallastNotChecked | { status: 'none' };
}

/**
 * Returns the least temporary ballast at a station that brings a loading within one envelope category's limits for a goal, with the loading carrying it as an object load. `withinFlightLimits` clears every error, and the CG path from takeoff to the last landing, the farthest destination alternate's when the loading has alternates. `withinAllLimits` clears every warning as well, and holds until flight fuel is exhausted, as findBallastFuel does: the CG at zero fuel gear up too, the zero fuel weight against the maximum landing weight line, and the whole CG path from the ramp until no usable fuel is left, as checkCgPath checks it with `toFuelExhausted`. The CG path is checked as checkCgPath checks it: gear down, gear up from takeoff on, and against the category's lateral envelope and any lateral envelope whose category no CG envelope has. Envelope and lateral-envelope violations of other categories are left out. Each weight is judged by findViolations and checkCgPath; the least is a weight they pass, with none found below it that passes, its boundary narrowed until the next floating-point number down fails. Within the checks' rounding, a few dozen units in the last place, passing and failing can alternate, so a weight a little lower may pass too. `maxWeight` is found the same way upward.
 * Returns `blocked` with the violations the ballast can't change when another station, a combined limit without the station, another station's average floor load or a load's floor load is over its maximum, or a seat is below its minimum: ballast is an object, which a seat's minimum doesn't count. Ballast counts in zero fuel weight, so it can clear the minimum weight. The ballast load has no contact area, so its own floor load is not checked; its weight counts in the station's average floor load.
 * Throws a RangeError for any problem findLoadingPhases throws for, when the category has no envelope, for an unknown goal, and when the station is unknown, isn't a seat, seat row or cargo station, has a fixed weight, or is a seat or seat row with no free seat.
 */
export function findTemporaryBallast(
  profile: AircraftProfile,
  loading: Loading,
  stationId: string,
  category: string,
  goal: TemporaryBallastGoal,
): BallastResult {
  assertCategory(profile, category);
  const givenGoal: string = goal;
  if (givenGoal !== 'withinFlightLimits' && givenGoal !== 'withinAllLimits') {
    throw new RangeError(`No temporary ballast goal "${givenGoal}"`);
  }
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
        )) ||
      (violation.code === 'overMaxAverageFloorLoad' &&
        violation.stationId !== station.id) ||
      violation.code === 'overMaxFloorLoad' ||
      violation.code === 'belowStationMinWeight',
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
    ...checkFloorLoads(profile, loading.loads)
      .stations.filter((check) => check.stationId === station.id)
      .map(
        ({ maxFloorLoad, floorArea, weight }) =>
          maxFloorLoad * floorArea - weight,
      ),
  );

  const goalSpec: Goal = {
    category,
    isCounted:
      goal === 'withinFlightLimits'
        ? (violation) =>
            violation.severity === 'error' &&
            isInCategory(profile, violation, category)
        : (violation) => isInCategory(profile, violation, category),
    isFlightPathOnly: goal === 'withinFlightLimits',
    isToFuelExhausted: goal === 'withinAllLimits',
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
 * Returns the least ballast fuel, shared among the given tanks in proportion to their usable capacity, that keeps a loading within one envelope category's limits all the way to flight fuel exhausted: every error, at each destination alternate's landing and its aerodrome too, every violation at zero fuel, the CG at zero fuel with the landing gear retracted on a profile with a gear retraction moment change, as at takeoff and landing, the zero fuel weight against the maximum landing weight line on a profile with one, as at landing, and the CG path from takeoff until no usable fuel is left, as checkCgPath checks it with `toFuelExhausted`. Past the destination's landing the fuel burns by the burn sequence, each step burning at most what its tanks hold, and then from every tank together. Where a tank's fuel, with its ballast fuel, is below its moment table's lowest row, the table gives no moment, so the path there is checked only where the tank reaches that row and where it is empty; a weight with a tank below its table where a step ends, or before landing, doesn't meet the goal. Ballast fuel is added to any the loading already lists. Each weight is judged by findViolations and the CG path's stretches outside the category's envelope and lateral envelope, gear down and gear up, as checkCgPath finds them; the least is a weight they pass, with none found below it that passes, its boundary narrowed until the next floating-point number down fails. Within the checks' rounding, a few dozen units in the last place, passing and failing can alternate, so a weight a little lower may pass too.
 * Returns `blocked` with the violations ballast fuel can't change when a station, a combined limit, a station's average floor load or a load's floor load is over its maximum, or a seat is below its minimum. Ballast fuel counts in zero fuel weight, so it clears the minimum weight.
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
      code === 'overStationMaxWeight' ||
      code === 'overCombinedMaxWeight' ||
      code === 'overMaxAverageFloorLoad' ||
      code === 'overMaxFloorLoad' ||
      code === 'belowStationMinWeight',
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
      isInCategory(profile, violation, category),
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
 * Returns the permanent ballast at an arm for an empty weight with the given optional equipment installed: the least weight, and the most, that brings the empty-weight CG within the profile's empty-weight CG range, and the least that brings the empty weight within the category's envelopes and lateral envelopes, with no curtailment, with the adverse loadings run on the empty weight carrying it and that equipment (FAA pp. 7-7 and 7-8). Ballast becomes part of the basic empty weight. Each weight is judged by checkEmptyWeightCgRange or the envelopes' limits; the least and the most are weights they pass, each boundary narrowed until the next floating-point number past it fails. Within the checks' rounding, a few dozen units in the last place, passing and failing can alternate, so a weight a little past either may pass too.
 * The envelope ballast is sized on the empty weight alone, against the category's lateral envelopes and any whose category no CG envelope has. The adverse loadings are run by the rule asked for and by `everyCombination`, each judged gear down and gear up and against those lateral envelopes. Its status is `found` only when every one is within the category's limits: then, at takeoff with that equipment, a pilot at the occupant weight and occupants of at most it, no loading is outside the uncurtailed limits. An adverse loading below a minimum weight is not a legal loading and is not judged. When one that is judged is outside, the status is `adverseLoadingOutside`, and that ballast doesn't make the aircraft acceptable to load; otherwise, when a legal loading may still be outside, it is `adverseLoadingNotJudged`. When findAdverseLoadings throws for the profile, a moment table it fills outside or too many ways to fill them, it is `adverseLoadingError`, and the range ballast is still given. The adverse loadings are judged at takeoff alone: with `isCgLimitedAtZeroFuel`, a loading can still be out of limits at zero fuel, which findViolations finds for each loading. The search doesn't look for a weight the adverse loadings pass.
 * Throws a RangeError when the category has no envelope, when the arm or lateral arm isn't finite, on a profile with lateral data when no lateral arm is given, for an id that names no item, and for any problem findAdverseLoadings throws for in the adverse-loading options.
 */
export function findPermanentBallast(
  profile: AircraftProfile,
  options: PermanentBallastOptions,
): PermanentBallast {
  assertCategory(profile, options.category);
  if (
    !Number.isFinite(options.arm) ||
    (options.lateralArm !== undefined && !Number.isFinite(options.lateralArm))
  ) {
    throw new RangeError(
      `Ballast arm ${options.arm} or lateral arm ${String(options.lateralArm)} is not finite`,
    );
  }
  const isLateral = hasLateralData(profile);
  if (isLateral && options.lateralArm === undefined) {
    throw new RangeError(
      'The profile has lateral data but the ballast has no lateral arm',
    );
  }
  assertAdverseLoadingOptions(profile, options.adverseLoading);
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
  const lateralEnvelopes = (profile.lateralEnvelopes ?? []).filter((envelope) =>
    isLateralInCategory(profile, envelope, options.category),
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
  if (weight === undefined) {
    return result;
  }

  const ballasted = withEquipmentInBasicEmptyWeight(
    withBallast(weight),
    options.installedEquipmentIds,
  );
  let adverseLoadings: AdverseLoadings;
  let mostAdverseLoadings: AdverseLoadings;
  try {
    adverseLoadings = findAdverseLoadings(ballasted, options.adverseLoading);
    mostAdverseLoadings =
      adverseLoadings.rule === 'everyCombination'
        ? adverseLoadings
        : findAdverseLoadings(ballasted, {
            ...options.adverseLoading,
            rule: 'everyCombination',
          });
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    result.envelope = {
      status: 'adverseLoadingError',
      weight,
      emptyWeight: findBallastedEmptyWeight(weight),
      error: error.message,
    };
    return result;
  }

  const findCategoryLoadings = (loadings: AdverseLoadings): AdverseLoading[] =>
    loadings.envelopes
      .filter(({ category }) => category === options.category)
      .flatMap(({ forward, aft, left, right }) =>
        [forward, aft, left, right].flatMap((loading) =>
          loading === undefined ? [] : [loading],
        ),
      );
  const isOutside = ({ check, violations }: AdverseLoading): boolean =>
    check.status !== 'within' || violations.length > 0;
  const ruleLoadings = findCategoryLoadings(adverseLoadings);
  const mostAdverse = findCategoryLoadings(mostAdverseLoadings);
  const isJudged = (loading: AdverseLoading): boolean =>
    loading.isBelowMinimum !== true && loading.isOverMaxWeight !== true;
  const isJudgedOutside = [...ruleLoadings, ...mostAdverse].some(
    (loading) => isJudged(loading) && isOutside(loading),
  );
  const isAnyNotJudged =
    ruleLoadings.some(({ isBelowMinimum }) => isBelowMinimum === true) ||
    [...ruleLoadings, ...mostAdverse].some(
      ({ isOverMaxWeight }) => isOverMaxWeight === true,
    ) ||
    mostAdverse.some(
      (loading) => loading.isBelowMinimum === true && isOutside(loading),
    ) ||
    (isLateral && lateralEnvelopes.some(isLateralBandEnvelope)) ||
    (hasCargoHook(profile) && profile.maxExternalLoadGrossWeight !== undefined);
  result.envelope = {
    status: isJudgedOutside
      ? 'adverseLoadingOutside'
      : isAnyNotJudged
        ? 'adverseLoadingNotJudged'
        : 'found',
    weight,
    emptyWeight: findBallastedEmptyWeight(weight),
    adverseLoadings,
    mostAdverseLoadings,
  };
  return result;
}

/** What a ballast search must clear: the violations it counts, against one category, and the CG path, from takeoff on or from the ramp, to the last landing or to flight fuel exhausted. */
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
  const isPassing = (ballast: number): boolean =>
    isWithinGoal(profile, withBallast(ballast), goal);
  const findMargins = (ballast: number): Map<string, number> =>
    findGoalMargins(profile, withBallast(ballast), goal);
  const weight = findLeastPassingWeight(isPassing, findMargins, room);
  if (weight !== undefined) {
    return {
      status: 'found',
      weight,
      maxWeight: findMostPassingWeight(isPassing, findMargins, weight, room),
      loading: withBallast(weight),
    };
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
        findExhaustedViolations(profile, phases, loading.loads).some(
          goal.isCounted,
        ))
    ) {
      return false;
    }
    const runs = findGoalPath(profile, loading, goal);
    // To fuel exhausted each point is checked on its own as well: the stretches between points can leave out a point that alone is outside, such as where a run starts.
    const checked = goal.isToFuelExhausted
      ? [...runs, ...runs.flat().map((point) => [point])]
      : runs;
    const isPassed = ({ toFuelUsed }: { toFuelUsed: number }): boolean =>
      goal.isFlightPathOnly && toFuelUsed <= loading.startAndTaxiFuel;
    return (
      profile.cgEnvelopes.every(
        (envelope) =>
          envelope.category !== goal.category ||
          findEnvelopePathStretches(
            profile,
            envelope,
            checked,
            loading.startAndTaxiFuel,
          ).every(isPassed),
      ) &&
      (profile.lateralEnvelopes ?? []).every(
        (envelope) =>
          !isLateralInCategory(profile, envelope, goal.category) ||
          findLateralPathStretches(
            profile,
            envelope,
            checked,
            loading.startAndTaxiFuel,
          ).every(isPassed),
      )
    );
  } catch (error) {
    if (error instanceof RangeError) {
      return false;
    }
    throw error;
  }
}

/** The CG path a goal checks, in runs: to the last landing as checkCgPath checks it, or for flight fuel exhausted those findExhaustedPath gives. */
function findGoalPath(
  profile: AircraftProfile,
  loading: Loading,
  goal: Goal,
): CgPathPoint[][] {
  return goal.isToFuelExhausted
    ? findExhaustedPath(profile, loading)
    : findLandingPath(profile, loading);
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
  return {
    zeroFuel: phases.zeroFuel,
    ramp: phases.ramp,
    takeoff: phases.zeroFuel,
    landing: phases.zeroFuel,
  };
}

/** The violations at flight fuel exhausted that the destination's landing doesn't already find: the CG with the landing gear retracted on a profile with a gear retraction moment change, and the weight against the maximum landing weight line on a profile with one, a landing at zero fuel weight. */
function findExhaustedViolations(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: Loading['loads'],
): Violation[] {
  if (
    profile.gearRetractionMomentChange === undefined &&
    profile.maxLandingWeightLine === undefined
  ) {
    return [];
  }
  return findViolations(profile, toFuelExhaustedPhases(phases), loads).filter(
    (violation) =>
      'isGearUp' in violation ||
      (violation.code === 'overMaxLandingWeightLine' &&
        violation.phase === 'landing'),
  );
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
      if (isMaxWeightChecked(profile, phaseName)) {
        margins.set(`weight:${phaseName}`, check.weightMargin);
      }
      if (check.externalLoad !== undefined) {
        margins.set(
          `grossWeight:${phaseName}`,
          check.externalLoad.grossWeightMargin,
        );
      }
      if (check.minWeight !== undefined) {
        margins.set(`minWeight:${phaseName}`, check.minWeight.weightMargin);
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
        if (!isLateralInCategory(profile, envelope, goal.category)) {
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

    addLineMargins(
      margins,
      'line:landing',
      checks.landing,
      phases.landing,
      goal,
    );
    if (goal.isToFuelExhausted && profile.maxLandingWeightLine !== undefined) {
      const exhausted = toFuelExhaustedPhases(phases);
      addLineMargins(
        margins,
        'line:exhausted',
        checkLoadingPhases(profile, exhausted).landing,
        exhausted.landing,
        goal,
      );
    }
    for (const phaseName of ['takeoff', 'landing'] as const) {
      const aerodrome = checks[phaseName].aerodrome;
      if (aerodrome !== undefined) {
        margins.set(`aerodrome:${phaseName}`, aerodrome.weightMargin);
      }
    }
    phases.alternateLandings?.forEach((alternate, alternateIndex) => {
      const aerodrome = checks.alternateLandings?.[alternateIndex]?.aerodrome;
      if (aerodrome !== undefined) {
        margins.set(`aerodrome:${alternateIndex}`, aerodrome.weightMargin);
      }
      const alternateCheck = checks.alternateLandings?.[alternateIndex];
      if (alternateCheck !== undefined) {
        addLineMargins(
          margins,
          `line:alternate:${alternateIndex}`,
          alternateCheck,
          alternate,
          goal,
        );
      }
      const points: [string, LoadingPhase][] = [
        [`alternate:${alternateIndex}`, alternate],
      ];
      const alternateGearUp = gearUp?.alternateLandings?.[alternateIndex];
      if (alternateGearUp !== undefined) {
        points.push([`alternate:${alternateIndex}:gearUp`, alternateGearUp]);
      }
      const isAtTop = (maxWeight: number): boolean =>
        isCheckedAtEnvelopeTop(
          profile,
          alternate,
          maxWeight,
          profile.maxLandingWeight,
        );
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
        if (!isLateralInCategory(profile, envelope, goal.category)) {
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
    });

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
    for (const { stationId, floorLoadMargin } of checkFloorLoads(
      profile,
      loading.loads,
    ).stations) {
      margins.set(`floorLoad:${stationId}`, floorLoadMargin);
    }

    const runs = findGoalPath(profile, loading, goal);
    const ramp = runs[0]?.[0];
    const momentChange = profile.gearRetractionMomentChange;
    const gearUpRuns =
      momentChange === undefined
        ? []
        : findGearUpRuns(runs, momentChange, loading.startAndTaxiFuel);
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
      for (const run of gearUpRuns) {
        addPathMargins(
          margins,
          `pathGearUp:${index}`,
          envelope,
          run,
          isAtTopInFlight(profile, ramp, envelope),
          loading.startAndTaxiFuel,
          loading.startAndTaxiFuel,
        );
      }
    });
    (profile.lateralEnvelopes ?? []).forEach((envelope, index) => {
      if (!isLateralInCategory(profile, envelope, goal.category)) {
        return;
      }
      const isHeld =
        ramp !== undefined &&
        isCheckedAtEnvelopeTop(
          profile,
          ramp,
          findLateralEnvelopeMaxWeight(envelope),
          Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
        );
      for (const run of runs) {
        addLateralPathMargins(
          margins,
          `lateralPath:${index}`,
          envelope,
          run,
          isHeld,
          goal.isFlightPathOnly ? loading.startAndTaxiFuel : 0,
          loading.startAndTaxiFuel,
        );
      }
      if (!isLateralBandEnvelope(envelope)) {
        return;
      }
      for (const run of gearUpRuns) {
        addLateralPathMargins(
          margins,
          `lateralPathGearUp:${index}`,
          envelope,
          run,
          isHeld,
          loading.startAndTaxiFuel,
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

/** The margin to the maximum landing weight line for each envelope in the goal's category, times the weight, so that it runs as a quadratic in ballast weight along each straight stretch of the line. */
function addLineMargins(
  margins: Map<string, number>,
  key: string,
  check: Pick<PhaseCheck, 'maxLandingWeightLines'>,
  point: { weight: number },
  goal: Goal,
): void {
  for (const line of check.maxLandingWeightLines ?? []) {
    if (line.category === goal.category) {
      margins.set(
        `${key}:${line.envelopeIndex}`,
        line.weightMargin * point.weight,
      );
    }
  }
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
  // Limits are read at the top for a weight above it, held or not: a path point interpolated to the top can come out a unit in the last place above it, and the margins then still exist for the search, which judges every weight by the checks themselves.
  const limits = findCgLimits(envelope, Math.min(point.weight, maxWeight));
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
    Math.min(point.weight, maxWeight),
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
  if (first === undefined) {
    return;
  }
  const limitWeights = [
    findEnvelopeMaxWeight(envelope),
    ...envelope.forwardLimits.map(({ weight }) => weight),
    ...envelope.aftLimits.map(({ weight }) => weight),
  ];
  addRunMargins(
    margins,
    run,
    isAtTopInFlight,
    fromFuelUsed,
    takeoffFuelUsed,
    [
      ...run.map(({ fuelUsed }) => fuelUsed),
      fromFuelUsed,
      takeoffFuelUsed,
      ...limitWeights.map((weight) => first.fuelUsed + (first.weight - weight)),
    ],
    (pointMargins, point, isHeld) => {
      addCgMargins(pointMargins, key, envelope, point, isHeld);
    },
  );
}

/** The least margin to each side of a lateral envelope along a run of the CG path from an amount of fuel used on, held at its top as checkCgPath holds it, kept when less than the margin already there from another run. */
function addLateralPathMargins(
  margins: Map<string, number>,
  key: string,
  envelope: AnyLateralEnvelope,
  run: readonly CgPathPoint[],
  isAtTopInFlight: boolean,
  fromFuelUsed: number,
  takeoffFuelUsed: number,
): void {
  addRunMargins(
    margins,
    run,
    isAtTopInFlight,
    fromFuelUsed,
    takeoffFuelUsed,
    findLateralPathCuts(envelope, run, [fromFuelUsed, takeoffFuelUsed]),
    (pointMargins, point, isHeld) => {
      addLateralMargins(
        pointMargins,
        key,
        envelope,
        {
          weight: point.weight,
          arm: point.moment / point.weight,
          lateralMoment: assertLateralMoment(point),
        },
        isHeld,
      );
    },
  );
}

/** The least of each margin `addPointMargins` gives along a run, from an amount of fuel used on, over the pieces between `cuts`, within each of which every margin is a quadratic in fuel used. */
function addRunMargins(
  margins: Map<string, number>,
  run: readonly CgPathPoint[],
  isAtTopInFlight: boolean,
  fromFuelUsed: number,
  takeoffFuelUsed: number,
  allCuts: readonly number[],
  addPointMargins: (
    pointMargins: Map<string, number>,
    point: PathValues,
    isHeld: boolean,
  ) => void,
): void {
  const [first] = run;
  const last = run.at(-1);
  if (first === undefined || last === undefined) {
    return;
  }
  const cuts = [...new Set(allCuts)]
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
    addPointMargins(pointMargins, point, isHeld);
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

/** The most weight from a passing weight up to `room` that `isPassing` passes with no failing weight found between: the passing end of the first boundary above it, found as findLeastPassingWeight finds one, or `room` when none is found. */
function findMostPassingWeight(
  isPassing: (weight: number) => boolean,
  findMargins: (weight: number) => Map<string, number>,
  from: number,
  room: number,
): number {
  const span = room - from;
  if (!(span > 0) || !Number.isFinite(span)) {
    return from;
  }
  const firstFailing = findLeastPassingWeight(
    (offset) => !isPassing(from + offset),
    (offset) => findMargins(from + offset),
    span,
  );
  return firstFailing === undefined
    ? room
    : narrowBoundary(from + firstFailing, from, isPassing);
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

/** Whether a violation counts against a category: it has none, it is the category's, or it is a lateral envelope's whose category no CG envelope has, which applies to every category. */
function isInCategory(
  profile: AircraftProfile,
  violation: Violation,
  category: string,
): boolean {
  return (
    !('category' in violation) ||
    violation.category === category ||
    !profile.cgEnvelopes.some(
      (envelope) => envelope.category === violation.category,
    )
  );
}

/** Whether a lateral envelope applies to a category: it is the category's, or its category is no CG envelope's. */
function isLateralInCategory(
  profile: AircraftProfile,
  envelope: AnyLateralEnvelope,
  category: string,
): boolean {
  return (
    envelope.category === category ||
    !profile.cgEnvelopes.some(
      (cgEnvelope) => cgEnvelope.category === envelope.category,
    )
  );
}

/** The weight a loading can still take before a phase is over its maximum weight or an aerodrome's maximum weight. */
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
      .filter((phaseName) => isMaxWeightChecked(profile, phaseName))
      .map((phaseName) => checks[phaseName].weightMargin),
    ...[
      checks.takeoff.aerodrome,
      checks.landing.aerodrome,
      ...(checks.alternateLandings ?? []).map(({ aerodrome }) => aerodrome),
    ].flatMap((aerodrome) =>
      aerodrome === undefined ? [] : [aerodrome.weightMargin],
    ),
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
        .filter((envelope) => isLateralInCategory(profile, envelope, category))
        .map(findLateralEnvelopeMaxWeight),
    ) - zeroFuelWeight
  );
}
