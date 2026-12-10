import { findBasicOperatingWeight } from '@/aircraft-profile.js';
import { findFuelUsedProblems, resolveUsableFuel } from '@/fuel.js';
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

/** Returns the weight, moment and CG arm at zero fuel, ramp, takeoff and landing. Fuel used comes out of every tank in proportion to its usable fuel. Throws a RangeError for the first problem with the loads, the fuel loads, the installed equipment or the fuel used. */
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

  const tankArms = new Map(profile.fuelTanks.map(({ id, arm }) => [id, arm]));
  let fuelWeight = 0;
  let fuelMoment = 0;
  for (const { tankId, weight } of resolveUsableFuel(
    profile,
    loading.fuelLoads,
  )) {
    fuelWeight += weight;
    fuelMoment += weight * (tankArms.get(tankId) ?? 0);
  }

  const [fuelUsedProblem] = findFuelUsedProblems(profile, loading);
  if (fuelUsedProblem !== undefined) {
    throw new RangeError(`Fuel used: ${fuelUsedProblem.code}`);
  }

  const fuelArm = fuelWeight > 0 ? fuelMoment / fuelWeight : 0;
  const rampWeight = zeroFuelWeight + fuelWeight;
  const rampMoment = zeroFuelMoment + fuelMoment;
  const takeoffWeight = rampWeight - loading.startAndTaxiFuel;
  const takeoffMoment = rampMoment - loading.startAndTaxiFuel * fuelArm;
  const landingWeight = takeoffWeight - loading.fuelBurned;
  const landingMoment = takeoffMoment - loading.fuelBurned * fuelArm;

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
