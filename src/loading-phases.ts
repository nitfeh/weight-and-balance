import { findBasicOperatingWeight } from '@/aircraft-profile.js';
import {
  findFuelMoment,
  findFuelUsedProblems,
  findRemainingFuel,
  resolveUsableFuel,
} from '@/fuel.js';
import { findLoadProblems } from '@/loads.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Loading } from '@/schemas/loading.js';

/** The weight, moment and CG arm at one point of a flight. */
export interface LoadingPhase {
  weight: number;
  moment: number;
  arm: number;
}

/** The loading at zero fuel, ramp, takeoff and landing. */
export interface LoadingPhases {
  zeroFuel: LoadingPhase;
  ramp: LoadingPhase;
  takeoff: LoadingPhase;
  landing: LoadingPhase;
}

/** The name of a loading phase: `zeroFuel`, `ramp`, `takeoff` or `landing`. */
export type LoadingPhaseName = keyof LoadingPhases;

/** Returns the weight, moment and CG arm at zero fuel, ramp, takeoff and landing. Fuel used comes out of every tank in proportion to its usable fuel, and each tank's moment comes from its arm or its moment table. Throws a RangeError for the first problem with the loads, the fuel loads, the installed equipment or the fuel used. */
export function findLoadingPhases(
  profile: AircraftProfile,
  loading: Loading,
): LoadingPhases {
  const [loadProblem] = findLoadProblems(profile, loading.loads);
  if (loadProblem !== undefined) {
    throw new RangeError(
      `Load ${loadProblem.loadIndex} at station "${loadProblem.stationId}": ${loadProblem.code}`,
    );
  }

  const basicOperating = findBasicOperatingWeight(
    profile,
    loading.installedEquipmentIds,
  );
  const stationArms = new Map(profile.stations.map(({ id, arm }) => [id, arm]));
  let zeroFuelWeight = basicOperating.weight;
  let zeroFuelMoment = basicOperating.moment;
  for (const { stationId, weight } of loading.loads) {
    zeroFuelWeight += weight;
    zeroFuelMoment += weight * (stationArms.get(stationId) ?? 0);
  }

  const usableFuel = resolveUsableFuel(profile, loading.fuelLoads);
  const fuelWeight = usableFuel.reduce((sum, { weight }) => sum + weight, 0);

  const [fuelUsedProblem] = findFuelUsedProblems(profile, loading);
  if (fuelUsedProblem !== undefined) {
    const where =
      fuelUsedProblem.code === 'remainingFuelBelowMomentTable'
        ? ` in tank "${fuelUsedProblem.tankId}" at ${fuelUsedProblem.phase}`
        : '';
    throw new RangeError(`Fuel used: ${fuelUsedProblem.code}${where}`);
  }

  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const findFuelMomentAfter = (fuelUsed: number): number =>
    findRemainingFuel(usableFuel, fuelUsed).reduce(
      (sum, { tankId, weight }) => {
        const tank = tanks.get(tankId);
        return tank === undefined ? sum : sum + findFuelMoment(tank, weight);
      },
      0,
    );

  const startAndTaxiFuel = loading.startAndTaxiFuel;
  const rampWeight = zeroFuelWeight + fuelWeight;
  const rampMoment = zeroFuelMoment + findFuelMomentAfter(0);
  const takeoffWeight = rampWeight - startAndTaxiFuel;
  const takeoffMoment = zeroFuelMoment + findFuelMomentAfter(startAndTaxiFuel);
  const landingWeight = takeoffWeight - loading.fuelBurned;
  const landingMoment =
    zeroFuelMoment + findFuelMomentAfter(startAndTaxiFuel + loading.fuelBurned);

  return {
    zeroFuel: toLoadingPhase(zeroFuelWeight, zeroFuelMoment),
    ramp: toLoadingPhase(rampWeight, rampMoment),
    takeoff: toLoadingPhase(takeoffWeight, takeoffMoment),
    landing: toLoadingPhase(landingWeight, landingMoment),
  };
}

function toLoadingPhase(weight: number, moment: number): LoadingPhase {
  return { weight, moment, arm: moment / weight };
}
