import { findBasicOperatingWeight } from '@/aircraft-profile.js';
import { assertCgEnvelopes } from '@/assertions.js';
import {
  type EnvelopeCheck,
  checkCgEnvelope,
  findCgLimits,
  findEnvelopeMaxWeight,
} from '@/cg-envelope.js';
import { findFuelMoment, hasMomentTable } from '@/fuel.js';
import { type LoadingPhases, findLoadingPhases } from '@/loading-phases.js';
import type { CgLimitLine } from '@/profile-problems.js';
import type {
  AdverseLoadingOptions,
  AdverseLoadingRule,
} from '@/schemas/adverse-loading.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { Load } from '@/schemas/load.js';
import type { Loading } from '@/schemas/loading.js';
import type {
  AircraftItemStation,
  CargoStation,
  SeatRowStation,
  SeatStation,
} from '@/schemas/station.js';
import { checkStationWeights } from '@/station-checks.js';

/** The FAA's assumptions for an adverse-loading check (FAA p. 7-7). The weights are in pounds and apply only to a profile in pounds: a pilot and each passenger at a nominal 170 lb, and a minimum fuel of METO horsepower ÷ 2 (1/12 gal per horsepower at 6 lb/gal). */
export const faaAdverseLoadingDefaults = {
  weightUnit: 'lb',
  occupantWeight: 170,
  minimumFuelPerMetoHorsepower: 0.5,
  rule: 'limitAtEssentialWeight',
} as const satisfies {
  weightUnit: AircraftProfile['weightUnit'];
  occupantWeight: number;
  minimumFuelPerMetoHorsepower: number;
  rule: AdverseLoadingRule;
};

/** The most forward or most aft loading for one envelope, with its weight, moment and CG arm and its check against that envelope. `unboundedStationIds` are cargo areas and aircraft items the check would load but which have no maximum weight and, for a cargo area, no maximum floor load with a floor area; they are left empty. `isBelowMinimum` marks a loading below the profile's minimum weight at zero fuel or with a seat below its minimum, which is not a legal loading. */
export interface AdverseLoading {
  loading: Loading;
  weight: number;
  moment: number;
  arm: number;
  check: EnvelopeCheck;
  unboundedStationIds: string[];
  isBelowMinimum?: true;
}

/** The most forward and most aft loadings for one envelope, identified by its index in the profile. */
export interface EnvelopeAdverseLoadings {
  envelopeIndex: number;
  category: string;
  forward: AdverseLoading;
  aft: AdverseLoading;
}

/** The adverse loadings for every envelope, in profile order, with the occupant weight, minimum fuel and rule they assume. */
export interface AdverseLoadings {
  occupantWeight: number;
  minimumFuel: number;
  rule: AdverseLoadingRule;
  envelopes: EnvelopeAdverseLoadings[];
}

/** The most items `everyCombination` tries every set of. */
const maxCombinationItems = 20;

/** A station or tank to fill. A tank fills from `fuelStart`, its minimum fuel share; its `arm` is that of the fuel it can take. */
interface Item {
  stationId?: string;
  tank?: FuelTank;
  fuelStart?: number;
  isSeat: boolean;
  arm: number;
  capacity: number;
}

interface Essentials {
  weight: number;
  moment: number;
  pilotStation: SeatStation | SeatRowStation;
  pilotWeight: number;
  occupantWeight: number;
  minimumFuelShares: Map<string, number>;
  combinedRemaining: Map<string, number>;
}

interface Fill {
  weight: number;
  moment: number;
  amounts: Map<Item, number>;
}

/**
 * Returns the most forward and most aft legal loading for each envelope (FAA p. 7-7), against the manufacturer's limits: an envelope's curtailment is left out. Each holds the basic operating weight, the pilot, at the occupant weight or the pilot seat's minimum weight when that is more, and the minimum fuel, and fills the items its rule picks, most adverse first, leaving cargo hooks empty, up to the lower of maximum takeoff weight and the envelope's highest weight. A cargo station with a maximum floor load and a floor area holds at most the two multiplied, which findViolations can judge a unit in the last place over its average floor load. A loading below the profile's minimum weight at zero fuel, or with a seat below its minimum, is marked `isBelowMinimum`: it is not a legal loading, and no weight is added elsewhere to make it one.
 * On a profile with no CG envelope, `envelopes` is empty: the profile gives no CG range.
 * Throws a RangeError on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one, when the pilot station is unknown, isn't a seat or seat row or has a fixed weight; when a default weight is needed on a profile not in pounds; when neither minimum fuel nor METO horsepower is given; when the minimum fuel is more than the usable fuel; when a tank's minimum fuel share or full usable fuel is outside its moment table; or when `everyCombination` has more than 20 items to try. A partly filled variable-arm tank outside its moment table throws too, and so does a part with no lateral arm on a profile with lateral data.
 */
export function findAdverseLoadings(
  profile: AircraftProfile,
  options: AdverseLoadingOptions,
): AdverseLoadings {
  assertCgEnvelopes(profile);
  const pilotStation = findPilotStation(profile, options.pilotStationId);
  const occupantWeight = resolveOccupantWeight(profile, options);
  const minimumFuel = resolveMinimumFuel(profile, options);
  const rule = options.rule ?? faaAdverseLoadingDefaults.rule;

  const essentials = findEssentials(
    profile,
    pilotStation,
    occupantWeight,
    minimumFuel,
  );
  const { items, unboundedStations } = findItems(profile, essentials);

  if (rule === 'everyCombination' && items.length > maxCombinationItems) {
    throw new RangeError(
      `everyCombination tries at most ${maxCombinationItems} items; this profile has ${items.length}`,
    );
  }

  const findOne = (envelope: CgEnvelope, line: CgLimitLine): AdverseLoading => {
    const cap = Math.min(
      profile.maxTakeoffWeight,
      findEnvelopeMaxWeight(envelope),
    );
    const sorted = [...items].sort((a, b) =>
      line === 'forward' ? a.arm - b.arm : b.arm - a.arm,
    );

    let fill: Fill;
    let unboundedStationIds: string[];
    if (rule === 'limitAtEssentialWeight') {
      const limits = findCgLimits(envelope, essentials.weight);
      const isAdverse = (arm: number): boolean =>
        limits !== undefined &&
        (line === 'forward' ? arm < limits.forwardArm : arm > limits.aftArm);
      fill = fillItems(
        sorted.filter(({ arm }) => isAdverse(arm)),
        essentials,
        profile,
        cap,
      );
      unboundedStationIds = unboundedStations
        .filter(({ arm }) => isAdverse(arm))
        .map(({ id }) => id);
    } else {
      fill = findMostAdverseFill(
        sorted,
        essentials,
        profile,
        cap,
        envelope,
        line,
      );
      unboundedStationIds = unboundedStations.map(({ id }) => id);
    }

    const loading = buildLoading(profile, essentials, fill);
    const phases = findLoadingPhases(profile, loading);
    const { weight, moment, arm } = phases.takeoff;
    const adverse: AdverseLoading = {
      loading,
      weight,
      moment,
      arm,
      check: checkCgEnvelope(envelope, weight, arm),
      unboundedStationIds,
    };
    if (isBelowMinimum(profile, phases, loading.loads)) {
      adverse.isBelowMinimum = true;
    }
    return adverse;
  };

  return {
    occupantWeight,
    minimumFuel,
    rule,
    envelopes: profile.cgEnvelopes.map(
      ({ curtailment: _curtailment, ...envelope }, envelopeIndex) => ({
        envelopeIndex,
        category: envelope.category,
        forward: findOne(envelope, 'forward'),
        aft: findOne(envelope, 'aft'),
      }),
    ),
  };
}

/** Whether a loading is below the profile's minimum weight at zero fuel, less the weight on the cargo hooks, or has a seat below its minimum, compared as findViolations compares them. */
function isBelowMinimum(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
): boolean {
  const hasSeatMinimum = profile.stations.some(
    (station) => station.type === 'seat' && station.minWeight !== undefined,
  );
  if (profile.minWeight === undefined && !hasSeatMinimum) {
    return false;
  }
  const { zeroFuel } = phases;
  return (
    (profile.minWeight !== undefined &&
      zeroFuel.weight - (zeroFuel.externalLoadWeight ?? 0) <
        profile.minWeight) ||
    (hasSeatMinimum &&
      (checkStationWeights(profile, loads).stationMinWeights ?? []).some(
        ({ isWithinMinWeight }) => !isWithinMinWeight,
      ))
  );
}

function findPilotStation(
  profile: AircraftProfile,
  pilotStationId: string,
): SeatStation | SeatRowStation {
  const station = profile.stations.find(({ id }) => id === pilotStationId);
  if (station === undefined) {
    throw new RangeError(`No station with id "${pilotStationId}"`);
  }
  if (station.type !== 'seat' && station.type !== 'seatRow') {
    throw new RangeError(`Pilot station "${pilotStationId}" is not a seat`);
  }
  if (station.type === 'seat' && station.fixedWeight !== undefined) {
    throw new RangeError(
      `Pilot station "${pilotStationId}" has a fixed weight`,
    );
  }
  return station;
}

function resolveOccupantWeight(
  profile: AircraftProfile,
  options: AdverseLoadingOptions,
): number {
  if (options.occupantWeight !== undefined) {
    return options.occupantWeight;
  }
  if (profile.weightUnit !== faaAdverseLoadingDefaults.weightUnit) {
    throw new RangeError(
      `The default occupant weight is in lb; give one in ${profile.weightUnit}`,
    );
  }
  return faaAdverseLoadingDefaults.occupantWeight;
}

function resolveMinimumFuel(
  profile: AircraftProfile,
  options: AdverseLoadingOptions,
): number {
  let minimumFuel: number;
  if (options.minimumFuel !== undefined) {
    minimumFuel = options.minimumFuel;
  } else if (options.metoHorsepower !== undefined) {
    if (profile.weightUnit !== faaAdverseLoadingDefaults.weightUnit) {
      throw new RangeError(
        `Minimum fuel from METO horsepower is in lb; give it in ${profile.weightUnit}`,
      );
    }
    minimumFuel =
      options.metoHorsepower *
      faaAdverseLoadingDefaults.minimumFuelPerMetoHorsepower;
  } else {
    throw new RangeError('Give a minimum fuel or METO horsepower');
  }

  const usableFuel = profile.fuelTanks.reduce(
    (sum, { capacity, unusableFuel }) => sum + capacity - unusableFuel,
    0,
  );
  if (minimumFuel > usableFuel) {
    throw new RangeError(
      `Minimum fuel ${minimumFuel} is more than the usable fuel ${usableFuel}`,
    );
  }
  return minimumFuel;
}

function findEssentials(
  profile: AircraftProfile,
  pilotStation: SeatStation | SeatRowStation,
  occupantWeight: number,
  minimumFuel: number,
): Essentials {
  const base = findBasicOperatingWeight(
    profile,
    findEquipmentInBasicEmptyWeight(profile),
  );
  const pilotWeight = Math.max(
    occupantWeight,
    pilotStation.type === 'seat' ? (pilotStation.minWeight ?? 0) : 0,
  );
  let weight = base.weight + pilotWeight;
  let moment = base.moment + pilotWeight * pilotStation.arm;

  const usableFuel = profile.fuelTanks.reduce(
    (sum, { capacity, unusableFuel }) => sum + capacity - unusableFuel,
    0,
  );
  const minimumFuelShares = new Map<string, number>();
  for (const tank of profile.fuelTanks) {
    const share =
      minimumFuel === 0
        ? 0
        : (minimumFuel * (tank.capacity - tank.unusableFuel)) / usableFuel;
    minimumFuelShares.set(tank.id, share);
    weight += share;
    moment += findFuelMoment(tank, share);
  }

  const combinedRemaining = new Map<string, number>(
    (profile.combinedLimits ?? []).map(({ id, stationIds, maxWeight }) => [
      id,
      stationIds.includes(pilotStation.id)
        ? maxWeight - pilotWeight
        : maxWeight,
    ]),
  );

  return {
    weight,
    moment,
    pilotStation,
    pilotWeight,
    occupantWeight,
    minimumFuelShares,
    combinedRemaining,
  };
}

function findEquipmentInBasicEmptyWeight(profile: AircraftProfile): string[] {
  return (profile.optionalEquipment ?? [])
    .filter(({ inBasicEmptyWeight }) => inBasicEmptyWeight)
    .map(({ id }) => id);
}

function findItems(
  profile: AircraftProfile,
  essentials: Essentials,
): { items: Item[]; unboundedStations: { id: string; arm: number }[] } {
  const items: Item[] = [];
  const unboundedStations: { id: string; arm: number }[] = [];

  for (const station of profile.stations) {
    if (
      station.type === 'cargoHook' ||
      ('fixedWeight' in station && station.fixedWeight !== undefined)
    ) {
      continue;
    }

    if (station.type === 'seat' || station.type === 'seatRow') {
      const isPilotStation = station.id === essentials.pilotStation.id;
      const seats = station.type === 'seat' ? 1 : station.seats;
      const occupants = isPilotStation ? seats - 1 : seats;
      const pilotWeight = isPilotStation ? essentials.pilotWeight : 0;
      const capacity = Math.min(
        occupants * essentials.occupantWeight,
        (station.maxWeight ?? Infinity) - pilotWeight,
      );
      if (capacity > 0) {
        items.push({
          stationId: station.id,
          isSeat: true,
          arm: station.arm,
          capacity,
        });
      }
    } else {
      const capacity = findStationCapacity(station);
      if (capacity === undefined) {
        unboundedStations.push({ id: station.id, arm: station.arm });
      } else {
        items.push({
          stationId: station.id,
          isSeat: false,
          arm: station.arm,
          capacity,
        });
      }
    }
  }

  for (const tank of profile.fuelTanks) {
    const fuelStart = essentials.minimumFuelShares.get(tank.id) ?? 0;
    const room = tank.capacity - tank.unusableFuel - fuelStart;
    if (room > 0) {
      items.push({
        tank,
        fuelStart,
        isSeat: false,
        arm: hasMomentTable(tank)
          ? (findFuelMoment(tank, fuelStart + room) -
              findFuelMoment(tank, fuelStart)) /
            room
          : tank.arm,
        capacity: room,
      });
    }
  }

  return { items, unboundedStations };
}

/** Returns the most a cargo station or aircraft item can hold: its maximum weight, and for a cargo station with a maximum floor load and a floor area, at most the two multiplied. Undefined when nothing bounds it. */
function findStationCapacity(
  station: CargoStation | AircraftItemStation,
): number | undefined {
  const floorCapacity =
    station.type === 'cargo' &&
    station.maxFloorLoad !== undefined &&
    station.floorArea !== undefined
      ? station.maxFloorLoad * station.floorArea
      : undefined;
  if (floorCapacity === undefined) {
    return station.maxWeight;
  }
  return Math.min(station.maxWeight ?? Infinity, floorCapacity);
}

/** Fills items in the order given, each up to its capacity, its combined limits and the cap. */
function fillItems(
  items: readonly Item[],
  essentials: Essentials,
  profile: AircraftProfile,
  cap: number,
): Fill {
  const combinedRemaining = new Map(essentials.combinedRemaining);
  const amounts = new Map<Item, number>();
  let { weight, moment } = essentials;

  for (const item of items) {
    const limits = (profile.combinedLimits ?? []).filter(
      ({ stationIds }) =>
        item.stationId !== undefined && stationIds.includes(item.stationId),
    );
    const amount = Math.min(
      item.capacity,
      cap - weight,
      ...limits.map(({ id }) => combinedRemaining.get(id) ?? 0),
    );
    if (amount <= 0) {
      continue;
    }

    amounts.set(item, amount);
    weight += amount;
    moment += findItemMoment(item, amount);
    for (const { id } of limits) {
      combinedRemaining.set(id, (combinedRemaining.get(id) ?? 0) - amount);
    }
  }

  return { weight, moment, amounts };
}

/** Returns the moment an item adds when filled with an amount: from the tank's moment table for a variable-arm tank, otherwise at the item's arm. */
function findItemMoment(item: Item, amount: number): number {
  if (item.tank === undefined || !hasMomentTable(item.tank)) {
    return amount * item.arm;
  }
  const fuelStart = item.fuelStart ?? 0;
  return (
    findFuelMoment(item.tank, fuelStart + amount) -
    findFuelMoment(item.tank, fuelStart)
  );
}

/** Tries every set of items, each filled most adverse first, and returns the fill with the smallest margin to the line. On a tie, the first set found is kept. */
function findMostAdverseFill(
  sorted: readonly Item[],
  essentials: Essentials,
  profile: AircraftProfile,
  cap: number,
  envelope: CgEnvelope,
  line: CgLimitLine,
): Fill {
  let best: Fill | undefined;
  let bestMargin = Infinity;

  for (let mask = 0; mask < 2 ** sorted.length; mask++) {
    const fill = fillItems(
      sorted.filter((_, index) => Math.floor(mask / 2 ** index) % 2 === 1),
      essentials,
      profile,
      cap,
    );
    const limits = findCgLimits(envelope, fill.weight);
    if (limits === undefined) {
      best ??= fill;
      continue;
    }

    const arm = fill.moment / fill.weight;
    const margin =
      line === 'forward' ? arm - limits.forwardArm : limits.aftArm - arm;
    if (margin < bestMargin) {
      best = fill;
      bestMargin = margin;
    }
  }

  return best ?? fillItems([], essentials, profile, cap);
}

function buildLoading(
  profile: AircraftProfile,
  essentials: Essentials,
  fill: Fill,
): Loading {
  const filledStations = new Map<string, Item>();
  const filledTanks = new Map<string, number>();
  for (const [item, amount] of fill.amounts) {
    if (item.stationId !== undefined) {
      filledStations.set(item.stationId, item);
    }
    if (item.tank !== undefined) {
      filledTanks.set(item.tank.id, amount);
    }
  }

  const loads: Load[] = [];
  for (const station of profile.stations) {
    if (station.id === essentials.pilotStation.id) {
      loads.push({
        stationId: station.id,
        kind: 'person',
        weight: essentials.pilotWeight,
      });
    }

    const item = filledStations.get(station.id);
    const amount = item === undefined ? undefined : fill.amounts.get(item);
    if (item === undefined || amount === undefined) {
      continue;
    }
    if (!item.isSeat) {
      loads.push({ stationId: station.id, kind: 'object', weight: amount });
      continue;
    }

    let remaining = amount;
    while (remaining > 0) {
      const weight = Math.min(remaining, essentials.occupantWeight);
      loads.push({ stationId: station.id, kind: 'person', weight });
      remaining -= weight;
    }
  }

  const fuelLoads = profile.fuelTanks
    .map(({ id }) => ({
      tankId: id,
      weight:
        (essentials.minimumFuelShares.get(id) ?? 0) +
        (filledTanks.get(id) ?? 0),
      basis: 'usable' as const,
    }))
    .filter(({ weight }) => weight > 0);

  return {
    installedEquipmentIds: findEquipmentInBasicEmptyWeight(profile),
    loads,
    fuelLoads,
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };
}
