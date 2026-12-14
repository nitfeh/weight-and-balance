import {
  type EmptyWeight,
  findEmptyWeight,
  hasLateralData,
} from '@/aircraft-profile.js';
import {
  findFuelMoment,
  findRemainingFuel,
  findTankBallastFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { type LoadingPhases, findLoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { Loading } from '@/schemas/loading.js';

/** An optional equipment item installed or removed against basic empty weight. A removed item's weight and moments are negative. The lateral arm and moment are there on a profile with lateral data. */
export interface EquipmentChange {
  equipmentId: string;
  weight: number;
  arm: number;
  moment: number;
  lateralArm?: number;
  lateralMoment?: number;
}

/** A station's weight, arm and moment: its fixed weight, or the sum of its loads. The lateral arm and moment are there on a profile with lateral data. */
export interface StationBreakdown {
  stationId: string;
  weight: number;
  arm: number;
  moment: number;
  lateralArm?: number;
  lateralMoment?: number;
}

/** Usable fuel or ballast fuel in one tank at one phase. `arm` is absent when the fuel is none and the tank has a moment table. The lateral arm and moment are there on a profile with lateral data. */
export interface TankFuel {
  weight: number;
  moment: number;
  arm?: number;
  lateralArm?: number;
  lateralMoment?: number;
}

/** One tank's usable fuel at ramp, takeoff and landing, and its ballast fuel when the loading lists some. In a tank with a moment table, the usable fuel's moment is the moment it adds on top of the ballast fuel. */
export interface TankBreakdown {
  tankId: string;
  ramp: TankFuel;
  takeoff: TankFuel;
  landing: TankFuel;
  ballastFuel?: TankFuel;
}

/** Each part of a loading's weight and moment, with the totals at zero fuel, ramp, takeoff and landing. `basicEmptyWeight` is the profile's, `equipmentChanges` are the optional equipment items installed or removed against it, and `emptyWeight` is the two together. */
export interface LoadingBreakdown {
  basicEmptyWeight: EmptyWeight;
  equipmentChanges: EquipmentChange[];
  emptyWeight: EmptyWeight;
  stations: StationBreakdown[];
  fuelTanks: TankBreakdown[];
  phases: LoadingPhases;
}

/** Returns the weight, arm and moment of each part of a loading, and on a profile with lateral data the lateral arm and moment: basic empty weight, each optional equipment item installed or removed against it, the empty weight they make, every station in profile order, and every tank's usable fuel at ramp, takeoff and landing and its ballast fuel, with the totals at zero fuel, ramp, takeoff and landing; destination alternates and aerodrome maximum weights are left out. Throws a RangeError for any problem findLoadingPhases throws for. */
export function findLoadingBreakdown(
  profile: AircraftProfile,
  loading: Loading,
): LoadingBreakdown {
  const { zeroFuel, ramp, takeoff, landing } = findLoadingPhases(
    profile,
    loading,
  );
  const phases: LoadingPhases = { zeroFuel, ramp, takeoff, landing };
  const isLateral = hasLateralData(profile);
  const lateral = (
    weight: number,
    lateralArm: number | undefined,
  ): { lateralArm: number; lateralMoment: number } | undefined =>
    isLateral
      ? {
          lateralArm: lateralArm ?? 0,
          lateralMoment: weight * (lateralArm ?? 0),
        }
      : undefined;

  const installed = new Set(loading.installedEquipmentIds);
  const equipmentChanges: EquipmentChange[] = [];
  for (const item of profile.optionalEquipment ?? []) {
    const isInstalled = installed.has(item.id);
    if (item.inBasicEmptyWeight !== isInstalled) {
      const weight = isInstalled ? item.weight : -item.weight;
      equipmentChanges.push({
        equipmentId: item.id,
        weight,
        arm: item.arm,
        moment: weight * item.arm,
        ...lateral(weight, item.lateralArm),
      });
    }
  }

  const stations = profile.stations.map((station): StationBreakdown => {
    const fixedWeight =
      'fixedWeight' in station ? station.fixedWeight : undefined;
    const weight =
      fixedWeight ??
      loading.loads
        .filter(({ stationId }) => stationId === station.id)
        .reduce((sum, load) => sum + load.weight, 0);
    return {
      stationId: station.id,
      weight,
      arm: station.arm,
      moment: weight * station.arm,
      ...lateral(weight, station.lateralArm),
    };
  });

  const usableFuel = resolveUsableFuel(profile, loading.fuelLoads);
  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const findTankFuelAfter = (fuelUsed: number): Map<string, number> =>
    new Map(
      findRemainingFuel(usableFuel, fuelUsed, burnSequence).map(
        ({ tankId, weight }) => [tankId, weight],
      ),
    );
  const { startAndTaxiFuel, fuelBurned } = loading;
  const atRamp = findTankFuelAfter(0);
  const atTakeoff = findTankFuelAfter(startAndTaxiFuel);
  const atLanding = findTankFuelAfter(startAndTaxiFuel + fuelBurned);

  const ballast = findTankBallastFuel(loading);
  const fuelTanks = profile.fuelTanks.map((tank): TankBreakdown => {
    const ballastWeight = ballast.get(tank.id);
    const breakdown: TankBreakdown = {
      tankId: tank.id,
      ramp: toTankFuel(
        tank,
        atRamp.get(tank.id) ?? 0,
        isLateral,
        ballastWeight,
      ),
      takeoff: toTankFuel(
        tank,
        atTakeoff.get(tank.id) ?? 0,
        isLateral,
        ballastWeight,
      ),
      landing: toTankFuel(
        tank,
        atLanding.get(tank.id) ?? 0,
        isLateral,
        ballastWeight,
      ),
    };
    if (ballastWeight !== undefined) {
      breakdown.ballastFuel = toTankFuel(tank, ballastWeight, isLateral);
    }
    return breakdown;
  });

  return {
    basicEmptyWeight: {
      weight: profile.basicEmptyWeight,
      moment: profile.basicEmptyWeight * profile.basicEmptyArm,
      arm: profile.basicEmptyArm,
      ...(profile.basicEmptyLateralArm !== undefined && {
        lateralMoment: profile.basicEmptyWeight * profile.basicEmptyLateralArm,
        lateralArm: profile.basicEmptyLateralArm,
      }),
    },
    equipmentChanges,
    emptyWeight: findEmptyWeight(profile, loading.installedEquipmentIds),
    stations,
    fuelTanks,
    phases,
  };
}

function toTankFuel(
  tank: FuelTank,
  weight: number,
  isLateral: boolean,
  ballastWeight = 0,
): TankFuel {
  const moment =
    ballastWeight > 0 && hasMomentTable(tank)
      ? findFuelMoment(tank, weight + ballastWeight) -
        findFuelMoment(tank, ballastWeight)
      : findFuelMoment(tank, weight);
  const lateralArm = tank.lateralArm ?? 0;
  const lateral = isLateral
    ? { lateralArm, lateralMoment: weight * lateralArm }
    : undefined;
  if (!hasMomentTable(tank)) {
    return { weight, moment, arm: tank.arm, ...lateral };
  }
  return weight === 0
    ? { weight, moment, ...lateral }
    : { weight, moment, arm: moment / weight, ...lateral };
}
