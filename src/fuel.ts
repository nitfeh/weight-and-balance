import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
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

  if (fuelLoad.basis === 'usable') {
    if (fuelLoad.weight > tank.capacity - tank.unusableFuel) {
      return 'overCapacity';
    }
  } else if (fuelLoad.weight > tank.capacity) {
    return 'overCapacity';
  } else if (fuelLoad.weight < tank.unusableFuel) {
    return 'belowUnusableFuel';
  }

  const usableWeight =
    fuelLoad.basis === 'usable'
      ? fuelLoad.weight
      : fuelLoad.weight - tank.unusableFuel;
  return isWithinMomentTable(tank, usableWeight)
    ? undefined
    : 'outsideMomentTable';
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
      basis === 'usable' ? 0 : (tanks.get(tankId)?.unusableFuel ?? 0);
    return { tankId, weight: weight - unusableSubtracted, unusableSubtracted };
  });
}

/** Usable fuel left in a tank. */
export interface RemainingFuel {
  tankId: string;
  weight: number;
}

/** Returns the usable fuel left in each tank, in the order given, after fuel used comes out of every tank in proportion to its usable fuel. */
export function findRemainingFuel(
  usableFuel: readonly UsableFuel[],
  fuelUsed: number,
): RemainingFuel[] {
  const total = usableFuel.reduce((sum, { weight }) => sum + weight, 0);
  return usableFuel.map(({ tankId, weight }) => ({
    tankId,
    weight: fuelUsed === 0 ? weight : (weight * (total - fuelUsed)) / total,
  }));
}

/** Fuel used that is more than the fuel loaded: start and taxi fuel more than the usable fuel, or fuel burned more than what is left after start and taxi. */
export interface FuelUsedOverFuelProblem {
  code: 'startAndTaxiFuelOverUsableFuel' | 'fuelBurnedOverRemainingFuel';
}

/** Fuel left in a tank at takeoff or landing that is above zero and below the lowest row of its moment table. */
export interface RemainingFuelBelowMomentTableProblem {
  code: 'remainingFuelBelowMomentTable';
  phase: 'takeoff' | 'landing';
  tankId: string;
  weight: number;
  lowestWeight: number;
}

/** Fuel used that can't come out of the fuel loaded. */
export type FuelUsedProblem =
  FuelUsedOverFuelProblem | RemainingFuelBelowMomentTableProblem;

/** Why the fuel used can't come out of the fuel loaded. */
export type FuelUsedProblemCode = FuelUsedProblem['code'];

/** Returns the problems with the fuel used. Only fuel loads findFuelProblems doesn't flag count as loaded. Fuel used beyond the usable fuel gives one problem. Otherwise, each tank whose fuel at takeoff, then at landing, falls below its moment table gives one, tanks in fuel load order. An empty list means the fuel used fits the usable fuel. */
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

  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );
  const phases: [RemainingFuelBelowMomentTableProblem['phase'], number][] = [
    ['takeoff', loading.startAndTaxiFuel],
    ['landing', loading.startAndTaxiFuel + loading.fuelBurned],
  ];

  return phases.flatMap(([phase, fuelUsed]) =>
    findRemainingFuel(usableFuel, fuelUsed).flatMap(
      ({ tankId, weight }): RemainingFuelBelowMomentTableProblem[] => {
        const tank = tanks.get(tankId);
        if (
          tank === undefined ||
          !hasMomentTable(tank) ||
          isWithinMomentTable(tank, weight)
        ) {
          return [];
        }
        const { lowestWeight } = findMomentTableRange(tank);
        return [
          {
            code: 'remainingFuelBelowMomentTable',
            phase,
            tankId,
            weight,
            lowestWeight,
          },
        ];
      },
    ),
  );
}
