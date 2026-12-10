import { findBasicOperatingWeight } from '@/aircraft-profile.js';
import {
  type FuelUsedProblem,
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

/** Returns the weight, moment and CG arm at zero fuel, ramp, takeoff and landing. Fuel used comes out of the tanks by the loading's burn sequence, or else the profile's, or else from every tank in proportion to its usable fuel, and each tank's moment comes from its arm or its moment table. Throws a RangeError for the first problem with the loads, the fuel loads, the installed equipment or the fuel used. */
export function findLoadingPhases(
  profile: AircraftProfile,
  loading: Loading,
): LoadingPhases {
  const { zeroFuelWeight, zeroFuelMoment, fuelWeight, findFuelMomentAfter } =
    prepareLoading(profile, loading);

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

/** Returns the weight, moment and CG arm after an amount of fuel used, from none at the ramp to the start and taxi fuel plus the fuel burned at landing. Fuel comes out of the tanks as in findLoadingPhases. Throws a RangeError for any problem findLoadingPhases throws for, and for fuel used outside that range. */
export function findLoadingAtFuelUsed(
  profile: AircraftProfile,
  loading: Loading,
  fuelUsed: number,
): LoadingPhase {
  const { zeroFuelWeight, zeroFuelMoment, fuelWeight, findFuelMomentAfter } =
    prepareLoading(profile, loading);

  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  if (!(fuelUsed >= 0 && fuelUsed <= landingFuelUsed)) {
    throw new RangeError(
      `Fuel used ${fuelUsed} is outside 0 to ${landingFuelUsed}, ramp to landing`,
    );
  }

  // Subtracted as findLoadingPhases does, so takeoff and landing match it exactly.
  const rampWeight = zeroFuelWeight + fuelWeight;
  const { startAndTaxiFuel, fuelBurned } = loading;
  let weight = rampWeight - fuelUsed;
  if (fuelUsed > startAndTaxiFuel) {
    const burned =
      fuelUsed === landingFuelUsed ? fuelBurned : fuelUsed - startAndTaxiFuel;
    weight = rampWeight - startAndTaxiFuel - burned;
  }

  return toLoadingPhase(weight, zeroFuelMoment + findFuelMomentAfter(fuelUsed));
}

interface PreparedLoading {
  zeroFuelWeight: number;
  zeroFuelMoment: number;
  fuelWeight: number;
  findFuelMomentAfter: (fuelUsed: number) => number;
}

function prepareLoading(
  profile: AircraftProfile,
  loading: Loading,
): PreparedLoading {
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
    throw new RangeError(
      `Fuel used: ${fuelUsedProblem.code}${describeFuelUsedProblem(fuelUsedProblem)}`,
    );
  }

  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const findFuelMomentAfter = (fuelUsed: number): number =>
    findRemainingFuel(usableFuel, fuelUsed, burnSequence).reduce(
      (sum, { tankId, weight }) => {
        const tank = tanks.get(tankId);
        return tank === undefined ? sum : sum + findFuelMoment(tank, weight);
      },
      0,
    );

  return { zeroFuelWeight, zeroFuelMoment, fuelWeight, findFuelMomentAfter };
}

function describeFuelUsedProblem(problem: FuelUsedProblem): string {
  switch (problem.code) {
    case 'remainingFuelBelowMomentTable':
      return ` in tank "${problem.tankId}" at ${problem.phase}`;
    case 'unknownTank':
      return ` "${problem.tankId}" in burn sequence step ${problem.stepIndex}`;
    case 'tankNotInBurnSequence':
      return ` "${problem.tankId}"`;
    case 'burnStepOverFuel':
      return ` in burn sequence step ${problem.stepIndex} at ${problem.phase}`;
    case 'fuelUsedBeyondBurnSequence':
      return ` at ${problem.phase}`;
    case 'startAndTaxiFuelOverUsableFuel':
    case 'fuelBurnedOverRemainingFuel':
      return '';
  }
}

function toLoadingPhase(weight: number, moment: number): LoadingPhase {
  return { weight, moment, arm: moment / weight };
}
