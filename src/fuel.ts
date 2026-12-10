import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { FuelLoad } from '@/schemas/fuel-load.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { Loading } from '@/schemas/loading.js';

/** Why a fuel load can't be in its tank. */
export type FuelProblemCode =
  'unknownTank' | 'tankListedTwice' | 'overCapacity' | 'belowUnusableFuel';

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
    return fuelLoad.weight > tank.capacity - tank.unusableFuel
      ? 'overCapacity'
      : undefined;
  }
  if (fuelLoad.weight > tank.capacity) {
    return 'overCapacity';
  }
  return fuelLoad.weight < tank.unusableFuel ? 'belowUnusableFuel' : undefined;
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

/** Why the fuel used can't come out of the fuel loaded: start and taxi fuel is more than the usable fuel, or fuel burned is more than what is left after start and taxi. */
export type FuelUsedProblemCode =
  'startAndTaxiFuelOverUsableFuel' | 'fuelBurnedOverRemainingFuel';

/** Fuel used that can't come out of the fuel loaded. */
export interface FuelUsedProblem {
  code: FuelUsedProblemCode;
}

/** Returns the problem with the fuel used, if any. Only fuel loads findFuelProblems doesn't flag count as loaded. An empty list means the fuel used fits the usable fuel. */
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
  ).reduce((sum, { weight }) => sum + weight, 0);

  if (loading.startAndTaxiFuel > usableFuel) {
    return [{ code: 'startAndTaxiFuelOverUsableFuel' }];
  }
  if (loading.fuelBurned > usableFuel - loading.startAndTaxiFuel) {
    return [{ code: 'fuelBurnedOverRemainingFuel' }];
  }
  return [];
}
