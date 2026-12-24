import { assertAmount } from '@/assertions.js';
import {
  findBallastFuelProblems,
  findFuelProblems,
  findTankBallastFuel,
  resolveUsableFuel,
} from '@/fuel.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Alternate } from '@/schemas/alternate.js';
import type { FuelFillOrder } from '@/schemas/fuel-fill-order.js';
import type { FuelLoad } from '@/schemas/fuel-load.js';
import type { FuelPlan } from '@/schemas/fuel-plan.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { Loading } from '@/schemas/loading.js';
import type { LoadingFuelPlan } from '@/schemas/payload.js';

/** Returns the fuel used in a number of minutes at a fuel flow per hour, in the flow's own unit. Throws a RangeError when either is negative or not finite. */
export function findFuelForTime(fuelFlow: number, minutes: number): number {
  assertAmount('Fuel flow', fuelFlow);
  assertAmount('Minutes', minutes);
  return (fuelFlow * minutes) / 60;
}

/** Every amount of a fuel plan, in usable fuel: ramp fuel is takeoff fuel plus start and taxi fuel, and takeoff fuel is trip fuel plus reserve fuel. `ballastFuel`, there when a loading lists ballast fuel, is the fuel kept aboard as ballast on top of them. */
export interface ResolvedFuelPlan {
  rampFuel: number;
  startAndTaxiFuel: number;
  takeoffFuel: number;
  tripFuel: number;
  reserveFuel: number;
  ballastFuel?: number;
}

/** Trip fuel more than the takeoff fuel, which would leave a negative reserve. */
export interface TripFuelOverTakeoffFuelProblem {
  code: 'tripFuelOverTakeoffFuel';
  tripFuel: number;
  takeoffFuel: number;
}

/** Reserve fuel more than the takeoff fuel, which would leave a negative trip fuel. */
export interface ReserveFuelOverTakeoffFuelProblem {
  code: 'reserveFuelOverTakeoffFuel';
  reserveFuel: number;
  takeoffFuel: number;
}

/** A plan with every amount whose takeoff fuel is not its ramp fuel less the start and taxi fuel, or whose reserve fuel is not its takeoff fuel less the trip fuel. */
export interface AmountsDisagreeProblem {
  code: 'amountsDisagree';
  rampFuel: number;
  startAndTaxiFuel: number;
  takeoffFuel: number;
  tripFuel: number;
  reserveFuel: number;
}

/** A tank in a fill order that the profile doesn't have. */
export interface FillOrderUnknownTankProblem {
  code: 'unknownTank';
  groupIndex: number;
  tankId: string;
}

/** A tank in a fill order group after an earlier group already named it. */
export interface FillOrderTankListedTwiceProblem {
  code: 'tankListedTwice';
  groupIndex: number;
  tankId: string;
}

/** Ramp fuel more than the usable fuel every tank holds together, less a loading's ballast fuel. */
export interface RampFuelOverUsableCapacityProblem {
  code: 'rampFuelOverUsableCapacity';
  rampFuel: number;
  usableCapacity: number;
}

/** Ramp fuel more than the usable fuel the fill order's tanks hold together. */
export interface RampFuelOverFillOrderProblem {
  code: 'rampFuelOverFillOrder';
  rampFuel: number;
  fillOrderCapacity: number;
}

/** A loading whose usable fuel is less than the plan's ramp fuel. */
export interface LoadingFuelBelowPlanProblem {
  code: 'loadingFuelBelowPlan';
  loadingFuel: number;
  rampFuel: number;
}

/** A destination alternate whose alternate fuel is more than the plan's reserve fuel, the fuel its loading has left at landing. */
export interface AlternateFuelOverReserveFuelProblem {
  code: 'alternateFuelOverReserveFuel';
  alternateIndex: number;
  alternateFuel: number;
  reserveFuel: number;
}

/** A fuel plan that can't be flown or loaded. */
export type FuelPlanProblem =
  | TripFuelOverTakeoffFuelProblem
  | ReserveFuelOverTakeoffFuelProblem
  | AmountsDisagreeProblem
  | AlternateFuelOverReserveFuelProblem
  | FillOrderUnknownTankProblem
  | FillOrderTankListedTwiceProblem
  | RampFuelOverUsableCapacityProblem
  | RampFuelOverFillOrderProblem
  | LoadingFuelBelowPlanProblem;

/** Why a fuel plan can't be flown or loaded. */
export type FuelPlanProblemCode = FuelPlanProblem['code'];

/** Returns every amount of a fuel plan, filling in the missing one of takeoff, trip and reserve fuel. Throws a RangeError when trip or reserve fuel is more than the takeoff fuel. */
export function resolveFuelPlan(plan: FuelPlan): ResolvedFuelPlan {
  const problem = findAmountProblem(plan);
  if (problem !== undefined) {
    throw new RangeError(`Fuel plan: ${problem.code}`);
  }

  const takeoffFuel =
    'takeoffFuel' in plan ? plan.takeoffFuel : plan.tripFuel + plan.reserveFuel;
  const tripFuel =
    'tripFuel' in plan ? plan.tripFuel : takeoffFuel - plan.reserveFuel;
  const reserveFuel =
    'reserveFuel' in plan ? plan.reserveFuel : takeoffFuel - tripFuel;

  return {
    rampFuel: takeoffFuel + plan.startAndTaxiFuel,
    startAndTaxiFuel: plan.startAndTaxiFuel,
    takeoffFuel,
    tripFuel,
    reserveFuel,
  };
}

/** Returns the fuel plan a loading carries: its usable fuel as ramp fuel, its start and taxi fuel, its fuel burned as trip fuel, the fuel left at landing as reserve fuel, and the total of its ballast fuel when it lists some. Throws a RangeError for the first problem findFuelProblems finds, then for the first findBallastFuelProblems finds, and when the start and taxi fuel or the fuel burned is more than the fuel left. */
export function findLoadingFuelPlan(
  profile: AircraftProfile,
  loading: Loading,
): ResolvedFuelPlan {
  const rampFuel = sumUsableFuel(profile, loading.fuelLoads);
  const [ballastProblem] = findBallastFuelProblems(profile, loading);
  if (ballastProblem !== undefined) {
    throw new RangeError(
      `Ballast fuel ${ballastProblem.ballastIndex} in tank "${ballastProblem.tankId}": ${ballastProblem.code}`,
    );
  }
  const takeoffFuel = rampFuel - loading.startAndTaxiFuel;
  if (takeoffFuel < 0) {
    throw new RangeError('Fuel used: startAndTaxiFuelOverUsableFuel');
  }
  const reserveFuel = takeoffFuel - loading.fuelBurned;
  if (reserveFuel < 0) {
    throw new RangeError('Fuel used: fuelBurnedOverRemainingFuel');
  }

  const plan: ResolvedFuelPlan = {
    rampFuel,
    startAndTaxiFuel: loading.startAndTaxiFuel,
    takeoffFuel,
    tripFuel: loading.fuelBurned,
    reserveFuel,
  };
  if (loading.ballastFuel !== undefined) {
    plan.ballastFuel = loading.ballastFuel.reduce(
      (sum, { weight }) => sum + weight,
      0,
    );
  }
  return plan;
}

/** Returns whether a plan's amounts agree exactly, worked out either way round: as findLoadingFuelPlan works them out from ramp fuel, or as resolveFuelPlan does from takeoff fuel. */
export function areFuelPlanAmountsAgreeing({
  rampFuel,
  startAndTaxiFuel,
  takeoffFuel,
  tripFuel,
  reserveFuel,
}: LoadingFuelPlan): boolean {
  return (
    (takeoffFuel === rampFuel - startAndTaxiFuel ||
      rampFuel === takeoffFuel + startAndTaxiFuel) &&
    (reserveFuel === takeoffFuel - tripFuel ||
      tripFuel === takeoffFuel - reserveFuel ||
      takeoffFuel === tripFuel + reserveFuel)
  );
}

/** Returns the problems with a fuel plan. Trip or reserve fuel more than the takeoff fuel gives one problem, and nothing else is checked, as does a plan with every amount whose amounts disagree: its ramp fuel must be exactly its takeoff fuel plus the start and taxi fuel, and its takeoff fuel exactly its trip fuel plus reserve fuel, each worked out either way round, so the plans findLoadingFuelPlan and resolveFuelPlan give always agree. Otherwise, in order: each tank in the fill order the profile doesn't have, each tank a later group names again, ramp fuel more than every tank's usable fuel or else more than the fill order's tanks hold, less the loading's ballast fuel in those tanks or, with no loading, every tank's usable fuel less the plan's `ballastFuel`, and a loading whose usable fuel is less than the ramp fuel. A loading with fuel load problems isn't compared; findFuelProblems reports them. Last, when the plan and fill order alone have no problem, whatever the loading's, each destination alternate in `alternates` whose alternate fuel is more than the reserve fuel: more than the fuel left at landing in the loading findLoadingFuel gives with the fill order, as findFuelUsedProblems finds it there. The alternates are those given in `alternates`, never a loading's. An empty list means the plan fits. */
export function findFuelPlanProblems(
  profile: AircraftProfile,
  plan: FuelPlan | LoadingFuelPlan,
  {
    fillOrder,
    loading,
    alternates = [],
  }: {
    fillOrder?: FuelFillOrder;
    loading?: Loading;
    alternates?: readonly Alternate[];
  } = {},
): FuelPlanProblem[] {
  if ('rampFuel' in plan && !areFuelPlanAmountsAgreeing(plan)) {
    const { rampFuel, startAndTaxiFuel, takeoffFuel, tripFuel, reserveFuel } =
      plan;
    return [
      {
        code: 'amountsDisagree',
        rampFuel,
        startAndTaxiFuel,
        takeoffFuel,
        tripFuel,
        reserveFuel,
      },
    ];
  }
  // A plan with every amount keeps its own, ramp fuel included.
  const amounts: FuelPlan =
    'rampFuel' in plan
      ? {
          startAndTaxiFuel: plan.startAndTaxiFuel,
          takeoffFuel: plan.takeoffFuel,
          tripFuel: plan.tripFuel,
        }
      : plan;
  const amountProblem = findAmountProblem(amounts);
  if (amountProblem !== undefined) {
    return [amountProblem];
  }

  const { rampFuel, reserveFuel } =
    'rampFuel' in plan ? plan : resolveFuelPlan(plan);
  // A loading's ballast fuel is the plan's, counted per tank.
  const planBallastFuel =
    'rampFuel' in plan && loading === undefined ? (plan.ballastFuel ?? 0) : 0;
  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );
  const problems: FuelPlanProblem[] = [];

  const fillOrderTanks = new Set<FuelTank>();
  fillOrder?.forEach((group, groupIndex) => {
    for (const tankId of group) {
      const tank = tanks.get(tankId);
      if (tank === undefined) {
        problems.push({ code: 'unknownTank', groupIndex, tankId });
      } else if (fillOrderTanks.has(tank)) {
        problems.push({ code: 'tankListedTwice', groupIndex, tankId });
      } else {
        fillOrderTanks.add(tank);
      }
    }
  });

  const ballast =
    loading === undefined
      ? new Map<string, number>()
      : findTankBallastFuel(loading);
  const usableCapacity =
    sumUsableCapacity(profile.fuelTanks, ballast) - planBallastFuel;
  const fillOrderCapacity = sumUsableCapacity([...fillOrderTanks], ballast);
  if (rampFuel > usableCapacity) {
    problems.push({
      code: 'rampFuelOverUsableCapacity',
      rampFuel,
      usableCapacity,
    });
  } else if (fillOrder !== undefined && rampFuel > fillOrderCapacity) {
    problems.push({
      code: 'rampFuelOverFillOrder',
      rampFuel,
      fillOrderCapacity,
    });
  }

  if (
    loading !== undefined &&
    findFuelProblems(profile, loading.fuelLoads).length === 0
  ) {
    const loadingFuel = sumUsableFuel(profile, loading.fuelLoads);
    if (loadingFuel < rampFuel) {
      problems.push({ code: 'loadingFuelBelowPlan', loadingFuel, rampFuel });
    }
  }

  // The plan's own problems stop findLoadingFuel; the loading's say nothing of the alternates.
  if (
    alternates.length > 0 &&
    findFuelPlanProblems(
      profile,
      plan,
      fillOrder === undefined ? {} : { fillOrder },
    ).length === 0
  ) {
    // The fuel findLoadingFuel loads, summed as findFuelUsedProblems sums it, so the plan and its loading agree to the last unit.
    const fuel = findLoadingFuel(profile, amounts, fillOrder);
    const loadedFuel = sumUsableFuel(profile, fuel.fuelLoads);
    const landingFuelUsed = fuel.startAndTaxiFuel + fuel.fuelBurned;
    alternates.forEach(({ alternateFuel }, alternateIndex) => {
      if (landingFuelUsed + alternateFuel > loadedFuel) {
        problems.push({
          code: 'alternateFuelOverReserveFuel',
          alternateIndex,
          alternateFuel,
          reserveFuel,
        });
      }
    });
  }

  return problems;
}

/** The fuel fields of a loading. */
export type LoadingFuel = Pick<
  Loading,
  'fuelLoads' | 'startAndTaxiFuel' | 'fuelBurned'
>;

/** Returns a loading's fuel fields for a fuel plan: its ramp fuel as usable fuel loads, its start and taxi fuel, and its trip fuel as fuel burned. Ramp fuel fills the fill order's groups in turn, each until full, shared within a group in proportion to each tank's usable capacity. With no fill order, every tank is one group. Every tank in the fill order gets a fuel load, empty ones included, and none more than its usable fuel. Where rounding would leave the loads, summed, short of the ramp fuel or of the takeoff fuel after start and taxi, the tanks of the group given part of its fill take a few units in the last place more, the last tank with room first. Throws a RangeError for the first problem findFuelPlanProblems finds. */
export function findLoadingFuel(
  profile: AircraftProfile,
  plan: FuelPlan,
  fillOrder?: FuelFillOrder,
): LoadingFuel {
  const [problem] = findFuelPlanProblems(
    profile,
    plan,
    fillOrder === undefined ? {} : { fillOrder },
  );
  if (problem !== undefined) {
    throw new RangeError(`Fuel plan: ${problem.code}`);
  }

  const { rampFuel, startAndTaxiFuel, takeoffFuel, tripFuel } =
    resolveFuelPlan(plan);
  const tanks = new Map<string, FuelTank>(
    profile.fuelTanks.map((tank) => [tank.id, tank]),
  );
  const groups = (fillOrder ?? [profile.fuelTanks.map(({ id }) => id)]).map(
    (group) => group.flatMap((tankId) => tanks.get(tankId) ?? []),
  );

  const fuelLoads: FuelLoad[] = [];
  let partShares: TankShare[] = [];
  let fuelLeft = rampFuel;
  for (const group of groups) {
    const groupCapacity = sumUsableCapacity(group);
    const isFull = fuelLeft >= groupCapacity;
    const groupFuel = isFull ? groupCapacity : fuelLeft;
    let groupFuelLeft = groupFuel;
    const shares = group.map((tank, index) => {
      const usable = tank.capacity - tank.unusableFuel;
      let weight: number;
      if (isFull) {
        weight = usable;
      } else if (index === group.length - 1) {
        weight = Math.min(Math.max(groupFuelLeft, 0), usable);
      } else {
        weight = Math.min((groupFuel * usable) / groupCapacity, usable);
      }
      groupFuelLeft -= weight;
      const load: FuelLoad = { tankId: tank.id, weight, basis: 'usable' };
      fuelLoads.push(load);
      return { load, usable };
    });
    if (!isFull && groupFuel > 0) {
      partShares = shares;
    }
    fuelLeft -= groupFuel;
  }

  topUpShares(fuelLoads, partShares, {
    rampFuel,
    startAndTaxiFuel,
    takeoffFuel,
  });

  return { fuelLoads, startAndTaxiFuel, fuelBurned: tripFuel };
}

interface TankShare {
  load: FuelLoad;
  usable: number;
}

/** Raises the shares by a few units in the last place, the last share with room first and never past a tank's usable fuel, until the loads, summed as the engine sums them, hold the ramp fuel and leave the takeoff fuel after start and taxi. */
function topUpShares(
  fuelLoads: readonly FuelLoad[],
  shares: readonly TankShare[],
  {
    rampFuel,
    startAndTaxiFuel,
    takeoffFuel,
  }: Pick<ResolvedFuelPlan, 'rampFuel' | 'startAndTaxiFuel' | 'takeoffFuel'>,
): void {
  for (let step = 0; step < 64; step += 1) {
    const total = fuelLoads.reduce((sum, { weight }) => sum + weight, 0);
    if (total >= rampFuel && total - startAndTaxiFuel >= takeoffFuel) {
      return;
    }
    const share = [...shares]
      .reverse()
      .find(({ load, usable }) => load.weight < usable);
    if (share === undefined) {
      return;
    }
    share.load.weight = Math.min(
      share.load.weight + Number.EPSILON * total,
      share.usable,
    );
  }
}

function findAmountProblem(
  plan: FuelPlan,
):
  | TripFuelOverTakeoffFuelProblem
  | ReserveFuelOverTakeoffFuelProblem
  | undefined {
  if ('takeoffFuel' in plan && 'tripFuel' in plan) {
    const { tripFuel, takeoffFuel } = plan;
    return tripFuel > takeoffFuel
      ? { code: 'tripFuelOverTakeoffFuel', tripFuel, takeoffFuel }
      : undefined;
  }
  if ('takeoffFuel' in plan) {
    const { reserveFuel, takeoffFuel } = plan;
    return reserveFuel > takeoffFuel
      ? { code: 'reserveFuelOverTakeoffFuel', reserveFuel, takeoffFuel }
      : undefined;
  }
  return undefined;
}

function sumUsableFuel(
  profile: AircraftProfile,
  fuelLoads: readonly FuelLoad[],
): number {
  return resolveUsableFuel(profile, fuelLoads).reduce(
    (sum, { weight }) => sum + weight,
    0,
  );
}

function sumUsableCapacity(
  tanks: readonly FuelTank[],
  ballast: ReadonlyMap<string, number> = new Map<string, number>(),
): number {
  return tanks.reduce(
    (sum, { id, capacity, unusableFuel }) =>
      sum + (capacity - unusableFuel - (ballast.get(id) ?? 0)),
    0,
  );
}
