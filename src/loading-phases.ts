import {
  findBasicOperatingWeight,
  hasLateralData,
} from '@/aircraft-profile.js';
import { findExternalLoadWeight, hasCargoHook } from '@/external-load.js';
import {
  type FuelUsedProblem,
  findBallastFuelProblems,
  findFuelMoment,
  findFuelUsedProblems,
  findRemainingFuel,
  findTankBallastFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { findLoadProblems } from '@/loads.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Loading } from '@/schemas/loading.js';

/** The weight, moment and CG arm at one point of a flight. On a profile with lateral data, also the lateral moment and the lateral CG arm, positive right of butt line zero. On a profile with a cargo hook, also `externalLoadWeight`, the weight on the hooks, which `weight` includes. */
export interface LoadingPhase {
  weight: number;
  moment: number;
  arm: number;
  lateralMoment?: number;
  lateralArm?: number;
  externalLoadWeight?: number;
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

/** Returns the weight, moment and CG arm at zero fuel, ramp, takeoff and landing, on a profile with lateral data the lateral moment and lateral CG arm, and on a profile with a cargo hook the weight on the hooks. Fuel used comes out of the tanks by the loading's burn sequence, or else the profile's, or else from every tank in proportion to its usable fuel, and each tank's moment comes from its arm or its moment table; its lateral moment from its lateral arm. Ballast fuel is never used: it counts in every phase, zero fuel included, and a variable-arm tank's fuel load sits on top of its ballast fuel in the moment table. Throws a RangeError for the first problem with the loads, the fuel loads, the ballast fuel, the installed equipment or the fuel used, and for a part with no lateral arm on a profile with lateral data. */
export function findLoadingPhases(
  profile: AircraftProfile,
  loading: Loading,
): LoadingPhases {
  const { zeroFuelWeight, fuelWeight, findPhaseAfter } = prepareLoading(
    profile,
    loading,
  );

  const startAndTaxiFuel = loading.startAndTaxiFuel;
  const rampWeight = zeroFuelWeight + fuelWeight;
  const takeoffWeight = rampWeight - startAndTaxiFuel;
  const landingWeight = takeoffWeight - loading.fuelBurned;

  return {
    zeroFuel: findPhaseAfter(zeroFuelWeight, undefined),
    ramp: findPhaseAfter(rampWeight, 0),
    takeoff: findPhaseAfter(takeoffWeight, startAndTaxiFuel),
    landing: findPhaseAfter(
      landingWeight,
      startAndTaxiFuel + loading.fuelBurned,
    ),
  };
}

/** Returns the weight, moment and CG arm after an amount of fuel used, from none at the ramp to the start and taxi fuel plus the fuel burned at landing, on a profile with lateral data the lateral moment and lateral CG arm, and on a profile with a cargo hook the weight on the hooks. Fuel comes out of the tanks as in findLoadingPhases. Throws a RangeError for any problem findLoadingPhases throws for, and for fuel used outside that range. */
export function findLoadingAtFuelUsed(
  profile: AircraftProfile,
  loading: Loading,
  fuelUsed: number,
): LoadingPhase {
  const { zeroFuelWeight, fuelWeight, findPhaseAfter } = prepareLoading(
    profile,
    loading,
  );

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

  return findPhaseAfter(weight, fuelUsed);
}

interface PreparedLoading {
  zeroFuelWeight: number;
  fuelWeight: number;
  /** The phase at a weight after an amount of fuel used, or with no fuel at all when it is undefined. */
  findPhaseAfter: (
    weight: number,
    fuelUsed: number | undefined,
  ) => LoadingPhase;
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
  const stations = new Map(
    profile.stations.map((station) => [station.id, station]),
  );
  let zeroFuelWeight = basicOperating.weight;
  let zeroFuelMoment = basicOperating.moment;
  let zeroFuelLateralMoment = basicOperating.lateralMoment ?? 0;
  for (const { stationId, weight } of loading.loads) {
    const station = stations.get(stationId);
    zeroFuelWeight += weight;
    zeroFuelMoment += weight * (station?.arm ?? 0);
    zeroFuelLateralMoment += weight * (station?.lateralArm ?? 0);
  }

  const usableFuel = resolveUsableFuel(profile, loading.fuelLoads);
  const fuelWeight = usableFuel.reduce((sum, { weight }) => sum + weight, 0);

  const [ballastProblem] = findBallastFuelProblems(profile, loading);
  if (ballastProblem !== undefined) {
    throw new RangeError(
      `Ballast fuel ${ballastProblem.ballastIndex} in tank "${ballastProblem.tankId}": ${ballastProblem.code}`,
    );
  }
  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const ballast = findTankBallastFuel(loading);
  for (const [tankId, weight] of ballast) {
    const tank = tanks.get(tankId);
    if (tank !== undefined && weight > 0) {
      zeroFuelWeight += weight;
      zeroFuelMoment += findFuelMoment(tank, weight);
      zeroFuelLateralMoment += weight * (tank.lateralArm ?? 0);
    }
  }

  const [fuelUsedProblem] = findFuelUsedProblems(profile, loading);
  if (fuelUsedProblem !== undefined) {
    throw new RangeError(
      `Fuel used: ${fuelUsedProblem.code}${describeFuelUsedProblem(fuelUsedProblem)}`,
    );
  }

  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const isLateral = hasLateralData(profile);
  const externalLoadWeight = hasCargoHook(profile)
    ? findExternalLoadWeight(profile, loading.loads)
    : undefined;
  const findPhaseAfter = (
    weight: number,
    fuelUsed: number | undefined,
  ): LoadingPhase => {
    let moment = zeroFuelMoment;
    let lateralMoment = zeroFuelLateralMoment;
    if (fuelUsed !== undefined) {
      // The fuel's moments are summed first, then added to zero fuel's.
      let fuelMoment = 0;
      let fuelLateralMoment = 0;
      for (const remaining of findRemainingFuel(
        usableFuel,
        fuelUsed,
        burnSequence,
      )) {
        const tank = tanks.get(remaining.tankId);
        if (tank !== undefined) {
          const ballastWeight = ballast.get(tank.id) ?? 0;
          // A moment table gives the fuel on top of the ballast fuel the moment between them.
          fuelMoment +=
            ballastWeight > 0 && hasMomentTable(tank)
              ? findFuelMoment(tank, remaining.weight + ballastWeight) -
                findFuelMoment(tank, ballastWeight)
              : findFuelMoment(tank, remaining.weight);
          fuelLateralMoment += remaining.weight * (tank.lateralArm ?? 0);
        }
      }
      moment += fuelMoment;
      lateralMoment += fuelLateralMoment;
    }

    const phase: LoadingPhase = { weight, moment, arm: moment / weight };
    if (isLateral) {
      phase.lateralMoment = lateralMoment;
      phase.lateralArm = lateralMoment / weight;
    }
    if (externalLoadWeight !== undefined) {
      phase.externalLoadWeight = externalLoadWeight;
    }
    return phase;
  };

  return { zeroFuelWeight, fuelWeight, findPhaseAfter };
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
