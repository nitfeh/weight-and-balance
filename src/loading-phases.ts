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

/** The aerodromes' maximum weights for this flight, as the loading gives them: at the departure's takeoff, at the destination's landing, and at each destination alternate's landing, in the loading's order, undefined where an alternate gives none. */
export interface AerodromeMaxWeights {
  takeoff?: number;
  landing?: number;
  alternateLandings?: (number | undefined)[];
}

/** The loading at zero fuel, ramp, takeoff and landing. `alternateLandings`, present when the loading has destination alternates, is the loading at landing at each, in the loading's order. `aerodromeMaxWeights`, present when the loading gives an aerodrome's maximum weight, holds those maximums. */
export interface LoadingPhases {
  zeroFuel: LoadingPhase;
  ramp: LoadingPhase;
  takeoff: LoadingPhase;
  landing: LoadingPhase;
  alternateLandings?: LoadingPhase[];
  aerodromeMaxWeights?: AerodromeMaxWeights;
}

/** The name of a loading phase: `zeroFuel`, `ramp`, `takeoff` or `landing`. A landing at a destination alternate is a `landing`, told apart by its `alternateIndex`. */
export type LoadingPhaseName = 'zeroFuel' | 'ramp' | 'takeoff' | 'landing';

/** Returns the weight, moment and CG arm at zero fuel, ramp, takeoff and landing, on a profile with lateral data the lateral moment and lateral CG arm, and on a profile with a cargo hook the weight on the hooks. Fuel used comes out of the tanks by the loading's burn sequence, or else the profile's, or else from every tank in proportion to its usable fuel, and each tank's moment comes from its arm or its moment table; its lateral moment from its lateral arm. Ballast fuel is never used: it counts in every phase, zero fuel included, and a variable-arm tank's fuel load sits on top of its ballast fuel in the moment table. With destination alternates, also the loading at landing at each: the landing weight less its alternate fuel, which goes on coming out of the tanks as before landing. With aerodrome maximum weights, those maximums. Throws a RangeError for the first problem with the loads, the fuel loads, the ballast fuel, the installed equipment or the fuel used, alternate fuel included, and for a part with no lateral arm on a profile with lateral data. */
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
  const landingFuelUsed = startAndTaxiFuel + loading.fuelBurned;

  const phases: LoadingPhases = {
    zeroFuel: findPhaseAfter(zeroFuelWeight, undefined),
    ramp: findPhaseAfter(rampWeight, 0),
    takeoff: findPhaseAfter(takeoffWeight, startAndTaxiFuel),
    landing: findPhaseAfter(landingWeight, landingFuelUsed),
  };
  const { alternates } = loading;
  if (alternates !== undefined) {
    phases.alternateLandings = alternates.map(({ alternateFuel }) =>
      findPhaseAfter(
        landingWeight - alternateFuel,
        landingFuelUsed + alternateFuel,
      ),
    );
  }
  const aerodromeMaxWeights = findAerodromeMaxWeights(loading);
  if (aerodromeMaxWeights !== undefined) {
    phases.aerodromeMaxWeights = aerodromeMaxWeights;
  }
  return phases;
}

/** Returns the weight, moment and CG arm after an amount of fuel used, from none at the ramp to the start and taxi fuel plus the fuel burned at landing, or on to the farthest destination alternate's landing when the loading has alternates, on a profile with lateral data the lateral moment and lateral CG arm, and on a profile with a cargo hook the weight on the hooks. Fuel comes out of the tanks as in findLoadingPhases. Throws a RangeError for any problem findLoadingPhases throws for, and for fuel used outside that range. */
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
  const lastFuelUsed = findLastLandingFuelUsed(loading);
  if (!(fuelUsed >= 0 && fuelUsed <= lastFuelUsed)) {
    throw new RangeError(
      lastFuelUsed === landingFuelUsed
        ? `Fuel used ${fuelUsed} is outside 0 to ${landingFuelUsed}, ramp to landing`
        : `Fuel used ${fuelUsed} is outside 0 to ${lastFuelUsed}, ramp to the last alternate's landing`,
    );
  }

  // Subtracted as findLoadingPhases does, so takeoff, landing and each alternate's landing match it exactly.
  const rampWeight = zeroFuelWeight + fuelWeight;
  const { startAndTaxiFuel, fuelBurned } = loading;
  let weight = rampWeight - fuelUsed;
  if (fuelUsed > landingFuelUsed) {
    const alternate = loading.alternates?.find(
      ({ alternateFuel }) => landingFuelUsed + alternateFuel === fuelUsed,
    );
    weight =
      rampWeight -
      startAndTaxiFuel -
      fuelBurned -
      (alternate?.alternateFuel ?? fuelUsed - landingFuelUsed);
  } else if (fuelUsed > startAndTaxiFuel) {
    const burned =
      fuelUsed === landingFuelUsed ? fuelBurned : fuelUsed - startAndTaxiFuel;
    weight = rampWeight - startAndTaxiFuel - burned;
  }

  return findPhaseAfter(weight, fuelUsed);
}

/** The fuel used at the last landing: the farthest destination alternate's, or the destination's when the loading has none. */
function findLastLandingFuelUsed(loading: Loading): number {
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  return Math.max(
    landingFuelUsed,
    ...(loading.alternates ?? []).map(
      ({ alternateFuel }) => landingFuelUsed + alternateFuel,
    ),
  );
}

function findAerodromeMaxWeights(
  loading: Loading,
): AerodromeMaxWeights | undefined {
  const maxWeights: AerodromeMaxWeights = {};
  if (loading.aerodromeMaxTakeoffWeight !== undefined) {
    maxWeights.takeoff = loading.aerodromeMaxTakeoffWeight;
  }
  if (loading.aerodromeMaxLandingWeight !== undefined) {
    maxWeights.landing = loading.aerodromeMaxLandingWeight;
  }
  const alternates = loading.alternates ?? [];
  if (
    alternates.some(
      (alternate) => alternate.aerodromeMaxLandingWeight !== undefined,
    )
  ) {
    maxWeights.alternateLandings = alternates.map(
      ({ aerodromeMaxLandingWeight }) => aerodromeMaxLandingWeight,
    );
  }
  return Object.keys(maxWeights).length === 0 ? undefined : maxWeights;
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
      return ` in tank "${problem.tankId}" at ${describePhase(problem)}`;
    case 'unknownTank':
      return ` "${problem.tankId}" in burn sequence step ${problem.stepIndex}`;
    case 'tankNotInBurnSequence':
      return ` "${problem.tankId}"`;
    case 'burnStepOverFuel':
      return ` in burn sequence step ${problem.stepIndex} at ${describePhase(problem)}`;
    case 'fuelUsedBeyondBurnSequence':
      return ` at ${describePhase(problem)}`;
    case 'alternateFuelOverRemainingFuel':
      return ` in alternate ${problem.alternateIndex}`;
    case 'startAndTaxiFuelOverUsableFuel':
    case 'fuelBurnedOverRemainingFuel':
      return '';
  }
}

function describePhase({
  phase,
  alternateIndex,
}: {
  phase: string;
  alternateIndex?: number;
}): string {
  return alternateIndex === undefined
    ? phase
    : `${phase} at alternate ${alternateIndex}`;
}
