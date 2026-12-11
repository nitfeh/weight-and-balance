import { type EmptyWeight, findEmptyWeight } from '@/aircraft-profile.js';
import {
  findFuelMoment,
  findRemainingFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { type LoadingPhases, findLoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { Loading } from '@/schemas/loading.js';

/** An optional equipment item installed or removed against basic empty weight. A removed item's weight and moment are negative. */
export interface EquipmentChange {
  equipmentId: string;
  weight: number;
  arm: number;
  moment: number;
}

/** A station's weight, arm and moment: its fixed weight, or the sum of its loads. */
export interface StationBreakdown {
  stationId: string;
  weight: number;
  arm: number;
  moment: number;
}

/** Usable fuel in one tank at one phase. `arm` is absent when the tank is empty and has a moment table. */
export interface TankFuel {
  weight: number;
  moment: number;
  arm?: number;
}

/** One tank's usable fuel at ramp, takeoff and landing. */
export interface TankBreakdown {
  tankId: string;
  ramp: TankFuel;
  takeoff: TankFuel;
  landing: TankFuel;
}

/** Each part of a loading's weight and moment, with the phase totals. `basicEmptyWeight` is the profile's, `equipmentChanges` are the optional equipment items installed or removed against it, and `emptyWeight` is the two together. */
export interface LoadingBreakdown {
  basicEmptyWeight: EmptyWeight;
  equipmentChanges: EquipmentChange[];
  emptyWeight: EmptyWeight;
  stations: StationBreakdown[];
  fuelTanks: TankBreakdown[];
  phases: LoadingPhases;
}

/** Returns the weight, arm and moment of each part of a loading: basic empty weight, each optional equipment item installed or removed against it, the empty weight they make, every station in profile order, and every tank's usable fuel at ramp, takeoff and landing, with the phase totals. Throws a RangeError for any problem findLoadingPhases throws for. */
export function findLoadingBreakdown(
  profile: AircraftProfile,
  loading: Loading,
): LoadingBreakdown {
  const phases = findLoadingPhases(profile, loading);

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
      });
    }
  }

  const stations = profile.stations.map((station): StationBreakdown => {
    const fixedWeight =
      station.type === 'seatRow' ? undefined : station.fixedWeight;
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

  const fuelTanks = profile.fuelTanks.map((tank): TankBreakdown => ({
    tankId: tank.id,
    ramp: toTankFuel(tank, atRamp.get(tank.id) ?? 0),
    takeoff: toTankFuel(tank, atTakeoff.get(tank.id) ?? 0),
    landing: toTankFuel(tank, atLanding.get(tank.id) ?? 0),
  }));

  return {
    basicEmptyWeight: {
      weight: profile.basicEmptyWeight,
      moment: profile.basicEmptyWeight * profile.basicEmptyArm,
      arm: profile.basicEmptyArm,
    },
    equipmentChanges,
    emptyWeight: findEmptyWeight(profile, loading.installedEquipmentIds),
    stations,
    fuelTanks,
    phases,
  };
}

function toTankFuel(tank: FuelTank, weight: number): TankFuel {
  const moment = findFuelMoment(tank, weight);
  if (!hasMomentTable(tank)) {
    return { weight, moment, arm: tank.arm };
  }
  return weight === 0
    ? { weight, moment }
    : { weight, moment, arm: moment / weight };
}
