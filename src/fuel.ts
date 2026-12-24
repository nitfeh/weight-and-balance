import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { BurnSequence } from '@/schemas/burn-sequence.js';
import type { FuelLoad } from '@/schemas/fuel-load.js';
import type { FuelTank, VariableArmFuelTank } from '@/schemas/fuel-tank.js';
import type { Loading } from '@/schemas/loading.js';

/** Whether a tank's fuel moment comes from a moment table rather than a fixed arm. */
export function hasMomentTable(tank: FuelTank): tank is VariableArmFuelTank {
  return 'momentTable' in tank;
}

/** Returns the lowest and highest weight of a moment table. */
export function findMomentTableRange(tank: VariableArmFuelTank): {
  lowestWeight: number;
  highestWeight: number;
} {
  const weights = tank.momentTable.map(({ weight }) => weight);
  return {
    lowestWeight: Math.min(...weights),
    highestWeight: Math.max(...weights),
  };
}

/** Whether the tank's moment can be found for a usable fuel weight: always for a fixed arm or no fuel, otherwise when the weight is within its moment table. */
export function isWithinMomentTable(
  tank: FuelTank,
  usableWeight: number,
): boolean {
  if (!hasMomentTable(tank) || usableWeight === 0) {
    return true;
  }
  const { lowestWeight, highestWeight } = findMomentTableRange(tank);
  return usableWeight >= lowestWeight && usableWeight <= highestWeight;
}

/** Returns the full moment of a usable fuel weight in a tank: the weight times a fixed arm, or the moment table's row at that weight, interpolated in a straight line between neighbouring rows. No fuel has no moment. Throws a RangeError for a weight outside the moment table. */
export function findFuelMoment(tank: FuelTank, usableWeight: number): number {
  if (!hasMomentTable(tank)) {
    return usableWeight * tank.arm;
  }
  if (usableWeight === 0) {
    return 0;
  }

  const rows = [...tank.momentTable].sort((a, b) => a.weight - b.weight);
  const upperIndex = rows.findIndex(({ weight }) => weight >= usableWeight);
  const upper = rows[upperIndex];
  if (upper?.weight === usableWeight) {
    return upper.moment;
  }
  const lower = rows[upperIndex - 1];
  if (upper === undefined || lower === undefined) {
    throw new RangeError(
      `Usable fuel ${usableWeight} in tank "${tank.id}" is outside its moment table`,
    );
  }
  return (
    lower.moment +
    ((usableWeight - lower.weight) * (upper.moment - lower.moment)) /
      (upper.weight - lower.weight)
  );
}

/** Why a fuel load can't be in its tank. */
export type FuelProblemCode =
  | 'unknownTank'
  | 'tankListedTwice'
  | 'overCapacity'
  | 'belowUnusableFuel'
  | 'outsideMomentTable';

/** A fuel load that can't be in its tank, by its index in the fuel load list. */
export interface FuelProblem {
  code: FuelProblemCode;
  loadIndex: number;
  tankId: string;
}

/** Returns every problem with the fuel loads, in load order. An empty list means every load fits its tank. */
export function findFuelProblems(
  profile: AircraftProfile,
  fuelLoads: readonly FuelLoad[],
): FuelProblem[] {
  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );
  const listedTankIds = new Set<string>();
  const problems: FuelProblem[] = [];

  fuelLoads.forEach((fuelLoad, loadIndex) => {
    const code = findFuelProblemCode(
      tanks.get(fuelLoad.tankId),
      fuelLoad,
      listedTankIds,
    );
    if (code !== undefined) {
      problems.push({ code, loadIndex, tankId: fuelLoad.tankId });
    }
  });

  return problems;
}

function findFuelProblemCode(
  tank: FuelTank | undefined,
  fuelLoad: FuelLoad,
  listedTankIds: Set<string>,
): FuelProblemCode | undefined {
  if (tank === undefined) {
    return 'unknownTank';
  }
  if (listedTankIds.has(tank.id)) {
    return 'tankListedTwice';
  }
  listedTankIds.add(tank.id);

  if (fuelLoad.basis === 'total') {
    if (fuelLoad.weight > tank.capacity) {
      return 'overCapacity';
    }
    if (fuelLoad.weight < tank.unusableFuel) {
      return 'belowUnusableFuel';
    }
  } else if (fuelLoad.weight > tank.capacity - tank.unusableFuel) {
    return 'overCapacity';
  }

  const usableWeight =
    fuelLoad.basis === 'total'
      ? fuelLoad.weight - tank.unusableFuel
      : fuelLoad.weight;
  return isWithinMomentTable(tank, usableWeight)
    ? undefined
    : 'outsideMomentTable';
}

/** Why ballast fuel can't be in its tank. */
export type BallastFuelProblemCode =
  'unknownTank' | 'tankListedTwice' | 'overCapacity' | 'outsideMomentTable';

/** Ballast fuel that can't be in its tank, by its index in the loading's ballast fuel list. */
export interface BallastFuelProblem {
  code: BallastFuelProblemCode;
  ballastIndex: number;
  tankId: string;
}

/** Returns every problem with a loading's ballast fuel, in list order: a tank the profile doesn't have, a tank listed twice, ballast fuel and the tank's usable fuel load together above its usable capacity, and ballast fuel outside a variable-arm tank's moment table, alone or with the tank's usable fuel load. A fuel load findFuelProblems flags counts as none. An empty list means every entry fits its tank. */
export function findBallastFuelProblems(
  profile: AircraftProfile,
  loading: Loading,
): BallastFuelProblem[] {
  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );
  const flagged = new Set(
    findFuelProblems(profile, loading.fuelLoads).map(
      ({ loadIndex }) => loadIndex,
    ),
  );
  const usableFuel = new Map(
    resolveUsableFuel(
      profile,
      loading.fuelLoads.filter((_, loadIndex) => !flagged.has(loadIndex)),
    ).map(({ tankId, weight }) => [tankId, weight]),
  );
  const listedTankIds = new Set<string>();
  const problems: BallastFuelProblem[] = [];

  (loading.ballastFuel ?? []).forEach(({ tankId, weight }, ballastIndex) => {
    const tank = tanks.get(tankId);
    let code: BallastFuelProblemCode | undefined;
    if (tank === undefined) {
      code = 'unknownTank';
    } else if (listedTankIds.has(tankId)) {
      code = 'tankListedTwice';
    } else {
      listedTankIds.add(tankId);
      const inTank = (usableFuel.get(tankId) ?? 0) + weight;
      if (inTank > tank.capacity - tank.unusableFuel) {
        code = 'overCapacity';
      } else if (
        !isWithinMomentTable(tank, weight) ||
        !isWithinMomentTable(tank, inTank)
      ) {
        code = 'outsideMomentTable';
      }
    }
    if (code !== undefined) {
      problems.push({ code, ballastIndex, tankId });
    }
  });

  return problems;
}

/** Returns the ballast fuel in each tank a loading lists, summed by tank. */
export function findTankBallastFuel(loading: Loading): Map<string, number> {
  const ballast = new Map<string, number>();
  for (const { tankId, weight } of loading.ballastFuel ?? []) {
    ballast.set(tankId, (ballast.get(tankId) ?? 0) + weight);
  }
  return ballast;
}

/** Usable fuel in a tank, and how much unusable fuel was taken off a total to get it. */
export interface UsableFuel {
  tankId: string;
  weight: number;
  unusableSubtracted: number;
}

/** Returns the usable fuel of each fuel load, in load order, subtracting the tank's unusable fuel from a total. Throws a RangeError for the first problem findFuelProblems finds. */
export function resolveUsableFuel(
  profile: AircraftProfile,
  fuelLoads: readonly FuelLoad[],
): UsableFuel[] {
  const [problem] = findFuelProblems(profile, fuelLoads);
  if (problem !== undefined) {
    throw new RangeError(
      `Fuel load ${problem.loadIndex} in tank "${problem.tankId}": ${problem.code}`,
    );
  }

  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );

  return fuelLoads.map(({ tankId, weight, basis }) => {
    const unusableSubtracted =
      basis === 'total' ? (tanks.get(tankId)?.unusableFuel ?? 0) : 0;
    return { tankId, weight: weight - unusableSubtracted, unusableSubtracted };
  });
}

/** Usable fuel left in a tank. */
export interface RemainingFuel {
  tankId: string;
  weight: number;
}

/** Returns the usable fuel left in each tank, in the order given, after fuel used. With no burn sequence, fuel used comes out of every tank in proportion to its usable fuel. With one, it comes out step by step: each step burns its weight, or its tanks empty when it has none, from its tanks in proportion to the fuel in each when the step starts. A tank with no usable fuel given holds none. Throws a RangeError when a step asks for more than its tanks hold, or fuel is still to be used after the last step. */
export function findRemainingFuel(
  usableFuel: readonly UsableFuel[],
  fuelUsed: number,
  burnSequence?: BurnSequence,
): RemainingFuel[] {
  if (burnSequence === undefined) {
    const total = usableFuel.reduce((sum, { weight }) => sum + weight, 0);
    return usableFuel.map(({ tankId, weight }) => ({
      tankId,
      weight: fuelUsed === 0 ? weight : (weight * (total - fuelUsed)) / total,
    }));
  }

  const burn = burnInSequence(usableFuel, fuelUsed, burnSequence);
  if (!Array.isArray(burn)) {
    const where =
      burn.code === 'burnStepOverFuel' ? ` step ${burn.stepIndex}` : '';
    throw new RangeError(`Burn sequence${where}: ${burn.code}`);
  }
  return burn;
}

/** Fuel used that a burn sequence can't supply, before the phase is known. */
type BurnShortfall =
  | Omit<BurnStepOverFuelProblem, 'phase'>
  | Omit<FuelUsedBeyondBurnSequenceProblem, 'phase'>;

function burnInSequence(
  usableFuel: readonly UsableFuel[],
  fuelUsed: number,
  burnSequence: BurnSequence,
): RemainingFuel[] | BurnShortfall {
  const fuel = new Map(
    usableFuel.map(({ tankId, weight }) => [tankId, weight]),
  );
  let leftToUse = fuelUsed;

  for (const [stepIndex, { tankIds, weight }] of burnSequence.entries()) {
    if (leftToUse === 0) {
      break;
    }
    const fuelInTanks = tankIds.reduce(
      (sum, tankId) => sum + (fuel.get(tankId) ?? 0),
      0,
    );
    const burned = Math.min(leftToUse, weight ?? fuelInTanks);
    if (weight !== undefined && burned > fuelInTanks) {
      return { code: 'burnStepOverFuel', stepIndex, weight, fuelInTanks };
    }
    if (burned > 0) {
      for (const tankId of tankIds) {
        const inTank = fuel.get(tankId);
        if (inTank !== undefined) {
          fuel.set(tankId, (inTank * (fuelInTanks - burned)) / fuelInTanks);
        }
      }
    }
    leftToUse -= burned;
  }

  if (leftToUse > 0) {
    return {
      code: 'fuelUsedBeyondBurnSequence',
      fuelUsed,
      sequenceFuel: fuelUsed - leftToUse,
    };
  }
  return usableFuel.map(({ tankId }) => ({
    tankId,
    weight: fuel.get(tankId) ?? 0,
  }));
}

/** A burn sequence step naming a tank the profile doesn't have. */
export interface BurnSequenceUnknownTankProblem {
  code: 'unknownTank';
  stepIndex: number;
  tankId: string;
}

/** A profile tank no step of the burn sequence names, so its fuel is never burned. */
export interface BurnSequenceTankLeftOutProblem {
  code: 'tankNotInBurnSequence';
  tankId: string;
}

/** A burn sequence that doesn't match the profile's tanks. */
export type BurnSequenceProblem =
  BurnSequenceUnknownTankProblem | BurnSequenceTankLeftOutProblem;

/** Returns every tank a burn sequence names that the profile doesn't have, steps in order and tanks in each step's order, then every profile tank it leaves out, in profile order. An empty list means it names every tank and nothing else, as does no sequence. */
export function findBurnSequenceProblems(
  profile: AircraftProfile,
  burnSequence: BurnSequence | undefined,
): BurnSequenceProblem[] {
  if (burnSequence === undefined) {
    return [];
  }
  const tankIds = new Set(profile.fuelTanks.map(({ id }) => id));
  const named = new Set(burnSequence.flatMap(({ tankIds }) => tankIds));

  return [
    ...burnSequence.flatMap(({ tankIds: stepTankIds }, stepIndex) =>
      stepTankIds
        .filter((tankId) => !tankIds.has(tankId))
        .map((tankId): BurnSequenceUnknownTankProblem => ({
          code: 'unknownTank',
          stepIndex,
          tankId,
        })),
    ),
    ...profile.fuelTanks
      .filter(({ id }) => !named.has(id))
      .map(({ id }): BurnSequenceTankLeftOutProblem => ({
        code: 'tankNotInBurnSequence',
        tankId: id,
      })),
  ];
}

/** A phase whose fuel used is checked: takeoff or landing. */
export type FuelUsedPhase = 'takeoff' | 'landing';

/** Fuel used that is more than the fuel loaded: start and taxi fuel more than the usable fuel, or fuel burned more than what is left after start and taxi. */
export interface FuelUsedOverFuelProblem {
  code: 'startAndTaxiFuelOverUsableFuel' | 'fuelBurnedOverRemainingFuel';
}

/** A destination alternate whose alternate fuel is more than the usable fuel left at landing: start and taxi fuel, fuel burned and alternate fuel, summed in that order, more than the usable fuel. */
export interface AlternateFuelOverRemainingFuelProblem {
  code: 'alternateFuelOverRemainingFuel';
  alternateIndex: number;
}

/** Fuel left in a tank at takeoff or landing that, with the tank's ballast fuel, is above zero and below the lowest row of its moment table. `weight` is the fuel left, ballast fuel not included. `alternateIndex` marks a landing at a destination alternate. */
export interface RemainingFuelBelowMomentTableProblem {
  code: 'remainingFuelBelowMomentTable';
  phase: FuelUsedPhase;
  alternateIndex?: number;
  tankId: string;
  weight: number;
  lowestWeight: number;
}

/** A burn sequence step whose weight is more than its tanks hold when the fuel used at takeoff or landing reaches it. `alternateIndex` marks a landing at a destination alternate. */
export interface BurnStepOverFuelProblem {
  code: 'burnStepOverFuel';
  phase: FuelUsedPhase;
  alternateIndex?: number;
  stepIndex: number;
  weight: number;
  fuelInTanks: number;
}

/** Fuel used at takeoff or landing beyond what every step of the burn sequence burns. `alternateIndex` marks a landing at a destination alternate. */
export interface FuelUsedBeyondBurnSequenceProblem {
  code: 'fuelUsedBeyondBurnSequence';
  phase: FuelUsedPhase;
  alternateIndex?: number;
  fuelUsed: number;
  sequenceFuel: number;
}

/** Fuel used that can't come out of the fuel loaded. */
export type FuelUsedProblem =
  | FuelUsedOverFuelProblem
  | AlternateFuelOverRemainingFuelProblem
  | BurnSequenceProblem
  | BurnStepOverFuelProblem
  | FuelUsedBeyondBurnSequenceProblem
  | RemainingFuelBelowMomentTableProblem;

/** Why the fuel used can't come out of the fuel loaded. */
export type FuelUsedProblemCode = FuelUsedProblem['code'];

/** Returns the problems with the fuel used. Only fuel loads findFuelProblems doesn't flag count as loaded, and the loading's burn sequence replaces the profile's. Fuel used beyond the usable fuel gives one problem, the first destination alternate's alternate fuel beyond the fuel left at landing included. Otherwise, when fuel is used, every problem findBurnSequenceProblems finds with the burn sequence. Otherwise, the first step that asks for more than its tanks hold, or fuel used beyond the sequence, at takeoff, then at landing, then at each alternate's landing, gives one. Otherwise, each tank whose fuel at takeoff, then at landing, then at each alternate's landing, with its ballast fuel, falls below its moment table gives one, tanks in fuel load order. An empty list means the fuel used fits the usable fuel. */
export function findFuelUsedProblems(
  profile: AircraftProfile,
  loading: Loading,
): FuelUsedProblem[] {
  const flagged = new Set(
    findFuelProblems(profile, loading.fuelLoads).map(
      ({ loadIndex }) => loadIndex,
    ),
  );
  const usableFuel = resolveUsableFuel(
    profile,
    loading.fuelLoads.filter((_, loadIndex) => !flagged.has(loadIndex)),
  );
  const totalUsableFuel = usableFuel.reduce(
    (sum, { weight }) => sum + weight,
    0,
  );

  if (loading.startAndTaxiFuel > totalUsableFuel) {
    return [{ code: 'startAndTaxiFuelOverUsableFuel' }];
  }
  if (loading.fuelBurned > totalUsableFuel - loading.startAndTaxiFuel) {
    return [{ code: 'fuelBurnedOverRemainingFuel' }];
  }
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  const alternates = loading.alternates ?? [];
  const alternateIndex = alternates.findIndex(
    ({ alternateFuel }) => landingFuelUsed + alternateFuel > totalUsableFuel,
  );
  if (alternateIndex !== -1) {
    return [{ code: 'alternateFuelOverRemainingFuel', alternateIndex }];
  }

  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const phases: FuelUsedPoint[] = [
    { phase: 'takeoff', fuelUsed: loading.startAndTaxiFuel },
    { phase: 'landing', fuelUsed: landingFuelUsed },
    ...alternates.map(({ alternateFuel }, index): FuelUsedPoint => ({
      phase: 'landing',
      alternateIndex: index,
      fuelUsed: landingFuelUsed + alternateFuel,
    })),
  ];
  if (burnSequence === undefined) {
    return findBelowMomentTableProblems(
      profile,
      loading,
      phases.map((point) => [
        point,
        findRemainingFuel(usableFuel, point.fuelUsed),
      ]),
    );
  }

  if (phases.some(({ fuelUsed }) => fuelUsed > 0)) {
    const sequenceProblems = findBurnSequenceProblems(profile, burnSequence);
    if (sequenceProblems.length > 0) {
      return sequenceProblems;
    }
  }
  const remaining: [FuelUsedPoint, RemainingFuel[]][] = [];
  for (const point of phases) {
    const burn = burnInSequence(usableFuel, point.fuelUsed, burnSequence);
    if (!Array.isArray(burn)) {
      return [{ ...burn, ...findPointPhase(point) }];
    }
    remaining.push([point, burn]);
  }
  return findBelowMomentTableProblems(profile, loading, remaining);
}

/** A phase whose fuel used is checked, and the fuel used there. */
interface FuelUsedPoint {
  phase: FuelUsedPhase;
  alternateIndex?: number;
  fuelUsed: number;
}

function findPointPhase({
  phase,
  alternateIndex,
}: FuelUsedPoint): Pick<FuelUsedPoint, 'phase' | 'alternateIndex'> {
  return alternateIndex === undefined ? { phase } : { phase, alternateIndex };
}

function findBelowMomentTableProblems(
  profile: AircraftProfile,
  loading: Loading,
  remaining: readonly [FuelUsedPoint, RemainingFuel[]][],
): RemainingFuelBelowMomentTableProblem[] {
  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );
  const ballast = findTankBallastFuel(loading);

  return remaining.flatMap(([point, remainingFuel]) =>
    remainingFuel.flatMap(
      ({ tankId, weight }): RemainingFuelBelowMomentTableProblem[] => {
        const tank = tanks.get(tankId);
        if (
          tank === undefined ||
          !hasMomentTable(tank) ||
          isWithinMomentTable(tank, weight + (ballast.get(tankId) ?? 0))
        ) {
          return [];
        }
        const { lowestWeight } = findMomentTableRange(tank);
        return [
          {
            code: 'remainingFuelBelowMomentTable',
            ...findPointPhase(point),
            tankId,
            weight,
            lowestWeight,
          },
        ];
      },
    ),
  );
}
