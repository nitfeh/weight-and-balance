import {
  findBasicOperatingWeight,
  hasLateralData,
} from '@/aircraft-profile.js';
import { assertCgEnvelopes } from '@/assertions.js';
import {
  type EnvelopeCheck,
  checkCgEnvelope,
  findCgLimits,
  findEnvelopeMaxWeight,
} from '@/cg-envelope.js';
import {
  findFuelMoment,
  findMomentTableRange,
  hasMomentTable,
} from '@/fuel.js';
import {
  findLateralEnvelopeMaxWeight,
  findLateralLimits,
  isLateralBandEnvelope,
} from '@/lateral-envelope.js';
import { type LoadingPhases, findLoadingPhases } from '@/loading-phases.js';
import type {
  AdverseLoadingOptions,
  AdverseLoadingRule,
} from '@/schemas/adverse-loading.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type {
  AnyLateralEnvelope,
  LateralEnvelope,
} from '@/schemas/lateral-envelope.js';
import type { Load } from '@/schemas/load.js';
import type { Loading } from '@/schemas/loading.js';
import type {
  AircraftItemStation,
  CargoStation,
  SeatRowStation,
  SeatStation,
} from '@/schemas/station.js';
import { checkStationWeights } from '@/station-checks.js';
import { type Violation, findViolations } from '@/violations.js';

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

/** The most forward, most aft, most left or most right loading for one envelope, with its weight, moment and CG arm, its check against that envelope, and `violations`: its CG violations at takeoff against the manufacturer's limits in the envelope's category as findViolations finds them, this envelope gear down and, on a profile with a gear retraction moment change, gear up, and on a profile with lateral data the category's lateral envelopes. It is within its limits when `check.status` is `within` and `violations` is empty. `unboundedStationIds` are cargo areas and aircraft items with no maximum weight and, for a cargo area, no maximum floor load with a floor area: `limitAtEssentialWeight` lists those it would load and leaves them empty, `everyCombination` lists them all and fills them up to the weight cap like any other. `isBelowMinimum` marks a loading below the profile's minimum weight at zero fuel or with a seat below its minimum, which is not a legal loading. `isOverMaxWeight` marks one whose basic operating weight, pilot and minimum fuel alone are over maximum takeoff weight or the envelope's highest weight, or for the most left and most right a lateral envelope's: no legal loading exists, and this one, the lightest, is not judged. */
export interface AdverseLoading {
  loading: Loading;
  weight: number;
  moment: number;
  arm: number;
  check: EnvelopeCheck;
  violations: Violation[];
  unboundedStationIds: string[];
  isBelowMinimum?: true;
  isOverMaxWeight?: true;
}

/** The most forward and most aft loadings for one envelope, identified by its index in the profile. Under `everyCombination`, on a profile with lateral data and a lateral envelope by weight in the envelope's category, also the most left and most right. */
export interface EnvelopeAdverseLoadings {
  envelopeIndex: number;
  category: string;
  forward: AdverseLoading;
  aft: AdverseLoading;
  left?: AdverseLoading;
  right?: AdverseLoading;
}

/** The adverse loadings for every envelope, in profile order, with the occupant weight, minimum fuel and rule they assume. */
export interface AdverseLoadings {
  occupantWeight: number;
  minimumFuel: number;
  rule: AdverseLoadingRule;
  envelopes: EnvelopeAdverseLoadings[];
}

/** The most ways `everyCombination` tries of filling the moment-table tanks whose fuel doesn't move the CG steadily one way. */
const maxMomentTableChoices = 4096;

/** A station or tank to fill. A tank fills from `fuelStart`, its minimum fuel share; its `arm` is that of the fuel it can take. A seat or seat row takes at most `persons` people. */
interface Item {
  stationId?: string;
  tank?: FuelTank;
  fuelStart?: number;
  isSeat: boolean;
  persons?: number;
  arm: number;
  lateralArm: number;
  capacity: number;
}

interface Essentials {
  weight: number;
  moment: number;
  lateralMoment: number;
  pilotStation: SeatStation | SeatRowStation;
  pilotWeight: number;
  occupantWeight: number;
  minimumFuelShares: Map<string, number>;
  combinedRemaining: Map<string, number>;
}

/** A fill of the items. `isOverMaxWeight` marks one whose essentials alone, with the minimum fuel, are over the weight cap, so that no fill is under it. */
interface Fill {
  weight: number;
  moment: number;
  amounts: Map<Item, number>;
  isOverMaxWeight?: true;
}

/** Which way an adverse loading moves the CG. */
type AdverseSide = 'forward' | 'aft' | 'left' | 'right';

/**
 * Returns the most forward and most aft legal loading for each envelope (FAA p. 7-7), against the manufacturer's limits: an envelope's curtailment is left out. Each holds the basic operating weight, the pilot, at the occupant weight or the pilot seat's minimum weight when that is more, and the minimum fuel, and fills items up to the lower of maximum takeoff weight and the envelope's highest weight. `limitAtEssentialWeight` splits the minimum fuel among the tanks by usable fuel, leaves cargo hooks empty and fills every item forward of the forward limit (or aft of the aft limit) at the essentials' weight, most adverse first. `everyCombination` finds the loading nearest the limit or furthest past it among every fill of every item, cargo hooks up to their maximum weight included, each empty, partly filled or full, with seats taking people of up to the occupant weight and the minimum fuel in any tanks: gear down and, on a profile with a gear retraction moment change, gear up. On a profile with lateral data and a lateral envelope by weight in the envelope's category, it finds the most left and most right loading too, capped also at that lateral envelope's highest weight. It ignores the maximum zero fuel weight, the minimum weights, a combined limit whose stations overlap another's without one holding the other, and a maximum external-load gross weight above the cap, so with any of them it may find a loading more adverse than any legal one, never a less adverse one, and with the last it may miss a heavier legal one. A cargo station with a maximum floor load and a floor area holds at most the two multiplied, which findViolations can judge a unit in the last place over its average floor load. A loading below the profile's minimum weight at zero fuel, or with a seat below its minimum, is marked `isBelowMinimum`: it is not a legal loading, and no weight is added elsewhere to make it one.
 * On a profile with no CG envelope, `envelopes` is empty: the profile gives no CG range.
 * Throws a RangeError on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one, when the pilot station is unknown, isn't a seat or seat row or has a fixed weight; when the occupant weight isn't more than zero, the minimum fuel is negative, METO horsepower isn't more than zero, or any of them isn't finite; when a default weight is needed on a profile not in pounds; when neither minimum fuel nor METO horsepower is given; when the minimum fuel is more than the usable fuel; when a tank's minimum fuel share or full usable fuel is outside its moment table; or when `everyCombination` has more than 4,096 ways to fill the moment-table tanks whose fuel doesn't move the CG steadily one way. A partly filled variable-arm tank outside its moment table throws too, and so does a part with no lateral arm on a profile with lateral data.
 */
export function findAdverseLoadings(
  profile: AircraftProfile,
  options: AdverseLoadingOptions,
): AdverseLoadings {
  assertCgEnvelopes(profile);
  const { pilotStation, occupantWeight, minimumFuel } =
    resolveAdverseLoadingOptions(profile, options);
  const rule = options.rule ?? faaAdverseLoadingDefaults.rule;

  const essentials = findEssentials(
    profile,
    pilotStation,
    occupantWeight,
    minimumFuel,
  );
  const { items, unboundedStations } = findItems(profile, essentials, false);
  // Under everyCombination the minimum fuel is a total that any tank may hold, so every tank starts empty and the fill puts the minimum fuel in the most adverse fuel first; cargo hooks are loaded like any other item.
  const freeEssentials = findEssentials(
    profile,
    pilotStation,
    occupantWeight,
    0,
  );
  const freeItems = findItems(profile, freeEssentials, true);
  const searchItems = [...freeItems.items, ...freeItems.unboundedStations];
  const allUnboundedStationIds = unboundedStations.flatMap(({ stationId }) =>
    stationId === undefined ? [] : [stationId],
  );

  const toAdverseLoading = (
    envelope: CgEnvelope,
    fill: Fill,
    unboundedStationIds: string[],
    fillEssentials: Essentials,
  ): AdverseLoading => {
    const loading = buildLoading(profile, fillEssentials, fill);
    const phases = findLoadingPhases(profile, loading);
    const { weight, moment, arm } = phases.takeoff;
    const adverse: AdverseLoading = {
      loading,
      weight,
      moment,
      arm,
      check: checkCgEnvelope(envelope, weight, arm),
      violations: findAdverseViolations(profile, envelope, phases, loading),
      unboundedStationIds,
    };
    if (isBelowMinimum(profile, phases, loading.loads)) {
      adverse.isBelowMinimum = true;
    }
    if (fill.isOverMaxWeight === true) {
      adverse.isOverMaxWeight = true;
    }
    return adverse;
  };

  const findOne = (
    envelope: CgEnvelope,
    side: 'forward' | 'aft',
  ): AdverseLoading => {
    const cap = Math.min(
      profile.maxTakeoffWeight,
      findEnvelopeMaxWeight(envelope),
    );

    if (rule === 'limitAtEssentialWeight') {
      const sorted = [...items].sort((a, b) =>
        side === 'forward' ? a.arm - b.arm : b.arm - a.arm,
      );
      const limits = findCgLimits(envelope, essentials.weight);
      const isAdverse = (arm: number): boolean =>
        limits !== undefined &&
        (side === 'forward' ? arm < limits.forwardArm : arm > limits.aftArm);
      return toAdverseLoading(
        envelope,
        fillItems(
          sorted.filter(({ arm }) => isAdverse(arm)),
          essentials,
          profile,
          cap,
        ),
        unboundedStations
          .filter(({ arm }) => isAdverse(arm))
          .flatMap(({ stationId }) =>
            stationId === undefined ? [] : [stationId],
          ),
        essentials,
      );
    }

    return toAdverseLoading(
      envelope,
      findMostAdverseFill(
        searchItems,
        freeEssentials,
        profile,
        cap,
        side,
        findCgSideMargins(profile, envelope, side),
        minimumFuel,
      ),
      allUnboundedStationIds,
      freeEssentials,
    );
  };

  const findLateralOne = (
    envelope: CgEnvelope,
    lateralEnvelopes: readonly LateralEnvelope[],
    side: 'left' | 'right',
  ): AdverseLoading =>
    toAdverseLoading(
      envelope,
      findMostAdverseFill(
        searchItems,
        freeEssentials,
        profile,
        Math.min(
          profile.maxTakeoffWeight,
          findEnvelopeMaxWeight(envelope),
          ...lateralEnvelopes.map(findLateralEnvelopeMaxWeight),
        ),
        side,
        lateralEnvelopes.map((lateralEnvelope) =>
          findLateralSideMargin(lateralEnvelope, side),
        ),
        minimumFuel,
      ),
      allUnboundedStationIds,
      freeEssentials,
    );

  return {
    occupantWeight,
    minimumFuel,
    rule,
    envelopes: profile.cgEnvelopes.map(
      ({ curtailment: _curtailment, ...envelope }, envelopeIndex) => {
        const adverse: EnvelopeAdverseLoadings = {
          envelopeIndex,
          category: envelope.category,
          forward: findOne(envelope, 'forward'),
          aft: findOne(envelope, 'aft'),
        };
        const lateralEnvelopes = findLateralLineEnvelopes(
          profile,
          envelope.category,
        );
        if (
          rule === 'everyCombination' &&
          hasLateralData(profile) &&
          lateralEnvelopes.length > 0
        ) {
          adverse.left = findLateralOne(envelope, lateralEnvelopes, 'left');
          adverse.right = findLateralOne(envelope, lateralEnvelopes, 'right');
        }
        return adverse;
      },
    ),
  };
}

/** Throws the RangeError findAdverseLoadings throws for the options themselves: an unknown pilot station, or one that isn't a seat or seat row or has a fixed weight; an occupant weight, minimum fuel or METO horsepower out of range; a default weight on a profile not in pounds; neither minimum fuel nor METO horsepower; or more minimum fuel than the usable fuel. */
export function assertAdverseLoadingOptions(
  profile: AircraftProfile,
  options: AdverseLoadingOptions,
): void {
  resolveAdverseLoadingOptions(profile, options);
}

function resolveAdverseLoadingOptions(
  profile: AircraftProfile,
  options: AdverseLoadingOptions,
): {
  pilotStation: SeatStation | SeatRowStation;
  occupantWeight: number;
  minimumFuel: number;
} {
  return {
    pilotStation: findPilotStation(profile, options.pilotStationId),
    occupantWeight: resolveOccupantWeight(profile, options),
    minimumFuel: resolveMinimumFuel(profile, options),
  };
}

/** The lateral envelopes that apply to a category: its own, and any whose category no CG envelope has, which apply to every category. */
function findCategoryLateralEnvelopes(
  profile: AircraftProfile,
  category: string,
): AnyLateralEnvelope[] {
  return (profile.lateralEnvelopes ?? []).filter(
    (envelope) =>
      envelope.category === category ||
      !profile.cgEnvelopes.some(
        (cgEnvelope) => cgEnvelope.category === envelope.category,
      ),
  );
}

/** The category's lateral envelopes by weight, whose limits don't move with the longitudinal CG. */
function findLateralLineEnvelopes(
  profile: AircraftProfile,
  category: string,
): LateralEnvelope[] {
  return findCategoryLateralEnvelopes(profile, category).flatMap((envelope) =>
    isLateralBandEnvelope(envelope) ? [] : [envelope],
  );
}

const cgViolationCodes = new Set<Violation['code']>([
  'aboveEnvelope',
  'forwardOfLimit',
  'aftOfLimit',
  'aboveLateralEnvelope',
  'leftOfLimit',
  'rightOfLimit',
]);

/** The CG violations of an adverse loading at takeoff against the manufacturer's limits in the envelope's category: the envelope, gear down and gear up, and on a profile with lateral data the category's lateral envelopes. */
function findAdverseViolations(
  profile: AircraftProfile,
  envelope: CgEnvelope,
  phases: LoadingPhases,
  loading: Loading,
): Violation[] {
  const {
    cgEnvelopes: _cgEnvelopes,
    lateralEnvelopes: _lateralEnvelopes,
    ...rest
  } = profile;
  const lateralEnvelopes =
    phases.takeoff.lateralArm === undefined
      ? []
      : findCategoryLateralEnvelopes(profile, envelope.category);
  const judged: AircraftProfile = {
    ...rest,
    cgEnvelopes: [envelope],
    ...(lateralEnvelopes.length > 0 && { lateralEnvelopes }),
  };
  return findViolations(judged, phases, loading.loads).filter(
    (violation) =>
      cgViolationCodes.has(violation.code) &&
      'phase' in violation &&
      violation.phase === 'takeoff',
  );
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
    if (
      !Number.isFinite(options.occupantWeight) ||
      options.occupantWeight <= 0
    ) {
      throw new RangeError(
        `Occupant weight ${options.occupantWeight} is not more than zero`,
      );
    }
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
    if (!Number.isFinite(options.minimumFuel) || options.minimumFuel < 0) {
      throw new RangeError(
        `Minimum fuel ${options.minimumFuel} is not zero or more`,
      );
    }
    minimumFuel = options.minimumFuel;
  } else if (options.metoHorsepower !== undefined) {
    if (
      !Number.isFinite(options.metoHorsepower) ||
      options.metoHorsepower <= 0
    ) {
      throw new RangeError(
        `METO horsepower ${options.metoHorsepower} is not more than zero`,
      );
    }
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
  let lateralMoment =
    (base.lateralMoment ?? 0) + pilotWeight * (pilotStation.lateralArm ?? 0);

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
    lateralMoment += share * (tank.lateralArm ?? 0);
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
    lateralMoment,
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

/** The items to fill, and the cargo areas and aircraft items with no maximum, as items with no capacity limit. Cargo hooks are items up to their maximum weight when `isHookLoaded`, and left out otherwise. */
function findItems(
  profile: AircraftProfile,
  essentials: Essentials,
  isHookLoaded: boolean,
): { items: Item[]; unboundedStations: Item[] } {
  const items: Item[] = [];
  const unboundedStations: Item[] = [];

  for (const station of profile.stations) {
    if (station.type === 'cargoHook') {
      if (isHookLoaded && station.maxWeight > 0) {
        items.push({
          stationId: station.id,
          isSeat: false,
          arm: station.arm,
          lateralArm: station.lateralArm ?? 0,
          capacity: station.maxWeight,
        });
      }
      continue;
    }
    if ('fixedWeight' in station && station.fixedWeight !== undefined) {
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
          persons: occupants,
          arm: station.arm,
          lateralArm: station.lateralArm ?? 0,
          capacity,
        });
      }
    } else {
      const capacity = findStationCapacity(station);
      const item: Item = {
        stationId: station.id,
        isSeat: false,
        arm: station.arm,
        lateralArm: station.lateralArm ?? 0,
        capacity: capacity ?? Infinity,
      };
      if (capacity === undefined) {
        unboundedStations.push(item);
      } else {
        items.push(item);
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
        lateralArm: tank.lateralArm ?? 0,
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

  return {
    weight,
    moment,
    amounts,
    ...(essentials.weight > cap && { isOverMaxWeight: true as const }),
  };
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

/** How far a weight, moment and lateral moment are inside one limit: positive within, negative outside, minus infinity above the envelope. `findLimit` gives the limit's arm at a weight and CG arm, for the vertex search. */
interface SideMargin {
  isLateral: boolean;
  momentChange: number;
  sign: 1 | -1;
  findLimit: (weight: number, arm: number) => number | undefined;
  limitWeights: number[];
}

/** The margins to an envelope's forward or aft limit: gear down, and gear up on a profile with a gear retraction moment change. */
function findCgSideMargins(
  profile: AircraftProfile,
  envelope: CgEnvelope,
  side: 'forward' | 'aft',
): SideMargin[] {
  const findLimit = (weight: number): number | undefined => {
    const limits = findCgLimits(envelope, weight);
    return side === 'forward' ? limits?.forwardArm : limits?.aftArm;
  };
  const limitWeights = [
    ...envelope.forwardLimits.map(({ weight }) => weight),
    ...envelope.aftLimits.map(({ weight }) => weight),
  ];
  const sign = side === 'forward' ? 1 : -1;
  const momentChanges = [0];
  if (profile.gearRetractionMomentChange !== undefined) {
    momentChanges.push(profile.gearRetractionMomentChange);
  }
  return momentChanges.map((momentChange): SideMargin => ({
    isLateral: false,
    momentChange,
    sign,
    findLimit,
    limitWeights,
  }));
}

/** The margin to a lateral envelope's left or right limit. */
function findLateralSideMargin(
  envelope: LateralEnvelope,
  side: 'left' | 'right',
): SideMargin {
  return {
    isLateral: true,
    momentChange: 0,
    sign: side === 'left' ? 1 : -1,
    findLimit: (weight, arm) => {
      const limits = findLateralLimits(envelope, weight, arm);
      return side === 'left' ? limits?.leftArm : limits?.rightArm;
    },
    limitWeights: [
      ...envelope.leftLimits.map(({ weight }) => weight),
      ...envelope.rightLimits.map(({ weight }) => weight),
    ],
  };
}

/** A part of an item that fills at one arm: a fixed-arm item whole, or a moment-table tank between two of its rows. */
interface Piece {
  item: Item;
  arm: number;
  lateralArm: number;
  capacity: number;
}

/** What a moment-table tank's fill starts from before its pieces: the fuel above its minimum share, and that fuel's moment. */
interface TankBase {
  item: Item;
  amount: number;
  moment: number;
}

/** One way to fill the items: pieces in the order they fill, with the tanks filled to their base first. */
interface FillPlan {
  pieces: Piece[];
  bases: TankBase[];
}

/** A fill of a plan up to a weight, with its weight, moment and lateral moment, and the weight after each piece it filled. */
interface PlanFill {
  weight: number;
  moment: number;
  lateralMoment: number;
  amounts: Map<Item, number>;
  pieceEnds: number[];
}

/**
 * Returns the fill whose CG is nearest a side's limits, or furthest past them, among every fill of every item. For each way of filling the moment-table tanks, the most adverse moment at each added weight comes from filling the pieces most adverse first, which, with combined limits that nest, is the least (or most) moment any fill of that weight has: a line in weight between the points where one piece fills. A margin to a limit straight in arm is least at the ends of a stretch where both are straight, or at its one turning point; straight in moment, at the ends. So the weights tried are every point where a piece fills, every limit point's weight, and each stretch's turning point.
 */
function findMostAdverseFill(
  items: readonly Item[],
  essentials: Essentials,
  profile: AircraftProfile,
  cap: number,
  side: AdverseSide,
  sideMargins: readonly SideMargin[],
  minimumFuel: number,
): Fill {
  const isLateral = side === 'left' || side === 'right';
  const isLeast = side === 'forward' || side === 'left';
  const combinedLimits = findNestedCombinedLimits(profile, items);

  let best: PlanFill | undefined;
  let bestMargin = Infinity;
  let overCap: PlanFill | undefined;
  for (const plan of findFillPlans(items, isLateral, isLeast)) {
    const lightest = fillPlan(
      plan,
      essentials,
      combinedLimits,
      cap,
      0,
      minimumFuel,
    );
    if (lightest === undefined) {
      continue;
    }
    if (lightest.weight > cap) {
      if (overCap === undefined || lightest.weight < overCap.weight) {
        overCap = lightest;
      }
      continue;
    }
    const fillTo = (weight: number): PlanFill =>
      fillPlan(plan, essentials, combinedLimits, cap, weight, minimumFuel) ??
      lightest;
    const full = fillTo(Infinity);

    const weights = new Set<number>([
      lightest.weight,
      full.weight,
      ...full.pieceEnds,
      ...sideMargins.flatMap(({ limitWeights }) => limitWeights),
    ]);
    const cuts = [...weights]
      .filter((weight) => weight >= lightest.weight && weight <= full.weight)
      .sort((a, b) => a - b);

    const fills = cuts.map(fillTo);
    const turns = fills.flatMap((from, index) => {
      const to = fills[index + 1];
      return to === undefined
        ? []
        : findTurningWeights(from, to, sideMargins).map(fillTo);
    });

    for (const fill of [...fills, ...turns]) {
      const margin = findLeastMargin(fill, sideMargins);
      if (margin < bestMargin || best === undefined) {
        best = fill;
        bestMargin = margin;
      }
    }
  }

  if (best !== undefined) {
    return { weight: best.weight, moment: best.moment, amounts: best.amounts };
  }
  if (overCap === undefined) {
    return fillItems([], essentials, profile, cap);
  }
  return {
    weight: overCap.weight,
    moment: overCap.moment,
    amounts: overCap.amounts,
    isOverMaxWeight: true,
  };
}

/** The least margin of a fill to any of the side's limits. */
function findLeastMargin(
  fill: PlanFill,
  sideMargins: readonly SideMargin[],
): number {
  let least = Infinity;
  for (const sideMargin of sideMargins) {
    const moment = fill.moment + sideMargin.momentChange;
    const arm = moment / fill.weight;
    const limit = sideMargin.findLimit(fill.weight, arm);
    if (limit === undefined) {
      return -Infinity;
    }
    const value = sideMargin.isLateral ? fill.lateralMoment / fill.weight : arm;
    least = Math.min(least, sideMargin.sign * (value - limit));
  }
  return least;
}

/** The weights between two fills where a margin to a limit straight in arm can turn: with the moment c + a W and the limit p + q W, the CG arm less the limit, a + c ÷ W − p − q W, turns where W² = −c ÷ q. */
function findTurningWeights(
  from: PlanFill,
  to: PlanFill,
  sideMargins: readonly SideMargin[],
): number[] {
  const span = to.weight - from.weight;
  if (!(span > 0)) {
    return [];
  }
  const turns: number[] = [];
  for (const sideMargin of sideMargins) {
    const startMoment = sideMargin.isLateral
      ? from.lateralMoment
      : from.moment + sideMargin.momentChange;
    const endMoment = sideMargin.isLateral
      ? to.lateralMoment
      : to.moment + sideMargin.momentChange;
    const slope = (endMoment - startMoment) / span;
    const intercept = startMoment - slope * from.weight;
    const nearStart = from.weight + span / 4;
    const nearEnd = to.weight - span / 4;
    const limitNearStart = sideMargin.findLimit(
      nearStart,
      (from.moment + sideMargin.momentChange) / from.weight,
    );
    const limitNearEnd = sideMargin.findLimit(
      nearEnd,
      (to.moment + sideMargin.momentChange) / to.weight,
    );
    if (limitNearStart === undefined || limitNearEnd === undefined) {
      continue;
    }
    const limitSlope = (limitNearEnd - limitNearStart) / (nearEnd - nearStart);
    const squared = -intercept / limitSlope;
    if (Number.isFinite(squared) && squared > 0) {
      const weight = Math.sqrt(squared);
      if (weight > from.weight && weight < to.weight) {
        turns.push(weight);
      }
    }
  }
  return turns;
}

/** The combined limits that apply to the items, leaving out one whose stations overlap a kept one's without either holding the other: with nested limits, filling most adverse first finds the most adverse fill. A loading found with one left out may break it, and so may not be legal. */
function findNestedCombinedLimits(
  profile: AircraftProfile,
  items: readonly Item[],
): { id: string; stationIds: Set<string> }[] {
  const itemStationIds = new Set(
    items.flatMap(({ stationId }) =>
      stationId === undefined ? [] : [stationId],
    ),
  );
  const kept: { id: string; stationIds: Set<string> }[] = [];
  for (const { id, stationIds } of profile.combinedLimits ?? []) {
    const stations = new Set(
      stationIds.filter((stationId) => itemStationIds.has(stationId)),
    );
    const isNested = kept.every((other) => {
      const shared = [...stations].filter((stationId) =>
        other.stationIds.has(stationId),
      ).length;
      return (
        shared === 0 ||
        shared === stations.size ||
        shared === other.stationIds.size
      );
    });
    if (isNested) {
      kept.push({ id, stationIds: stations });
    }
  }
  return kept;
}

/** Every way to fill the items most adverse first. A moment-table tank whose fuel moves the side's CG steadily one way as it fills is one piece per stretch between rows, which fill in order on their own; any other is filled to one of its rows and then across the next stretch, one plan for each choice. A tank that starts empty below its table's lowest row is either left empty or filled to that row first. */
function findFillPlans(
  items: readonly Item[],
  isLateral: boolean,
  isLeast: boolean,
): FillPlan[] {
  const fixed: Piece[] = [];
  const choices: { base: TankBase; pieces: Piece[] }[][] = [];

  for (const item of items) {
    const { tank } = item;
    if (tank === undefined || !hasMomentTable(tank)) {
      fixed.push({
        item,
        arm: item.arm,
        lateralArm: item.lateralArm,
        capacity: item.capacity,
      });
      continue;
    }
    const fuelStart = item.fuelStart ?? 0;
    const fuelEnd = fuelStart + item.capacity;
    const { lowestWeight } = findMomentTableRange(tank);
    const fillStart = Math.max(fuelStart, Math.min(lowestWeight, fuelEnd));
    const rows = [
      fillStart,
      ...tank.momentTable
        .map(({ weight }) => weight)
        .filter((weight) => weight > fillStart && weight < fuelEnd)
        .sort((a, b) => a - b),
      fuelEnd,
    ];
    const startMoment = findFuelMoment(tank, fuelStart);
    const stretches: { base: TankBase; piece: Piece }[] = [];
    for (const [index, from] of rows.entries()) {
      const to = rows[index + 1];
      if (to === undefined || !(to > from)) {
        continue;
      }
      const fromMoment = findFuelMoment(tank, from);
      stretches.push({
        base: {
          item,
          amount: from - fuelStart,
          moment: fromMoment - startMoment,
        },
        piece: {
          item,
          arm: (findFuelMoment(tank, to) - fromMoment) / (to - from),
          lateralArm: item.lateralArm,
          capacity: to - from,
        },
      });
    }
    const isSteady = stretches.every(({ piece }, index) => {
      const next = stretches[index + 1]?.piece;
      if (next === undefined || isLateral) {
        return true;
      }
      return isLeast ? next.arm >= piece.arm : next.arm <= piece.arm;
    });
    const [first] = stretches;
    const tankChoices: { base: TankBase; pieces: Piece[] }[] = isSteady
      ? first === undefined
        ? []
        : [{ base: first.base, pieces: stretches.map(({ piece }) => piece) }]
      : stretches.map(({ base, piece }) => ({ base, pieces: [piece] }));
    if (fillStart > fuelStart) {
      tankChoices.push({
        base: { item, amount: 0, moment: 0 },
        pieces: [],
      });
    }
    const [only] = tankChoices;
    if (tankChoices.length === 1 && only?.base.amount === 0) {
      fixed.push(...only.pieces);
    } else if (tankChoices.length > 0) {
      choices.push(tankChoices);
    }
  }

  const count = choices.reduce(
    (product, tankChoices) => product * tankChoices.length,
    1,
  );
  if (count > maxMomentTableChoices) {
    throw new RangeError(
      `everyCombination tries at most ${maxMomentTableChoices} ways to fill the moment-table tanks; this profile has ${count}`,
    );
  }

  const byArm = (a: Piece, b: Piece): number => {
    const armA = isLateral ? a.lateralArm : a.arm;
    const armB = isLateral ? b.lateralArm : b.arm;
    return isLeast ? armA - armB : armB - armA;
  };
  const plans: FillPlan[] = [];
  for (let choice = 0; choice < count; choice += 1) {
    const pieces = [...fixed];
    const bases: TankBase[] = [];
    let rest = choice;
    for (const tankChoices of choices) {
      const picked = tankChoices[rest % tankChoices.length];
      rest = Math.floor(rest / tankChoices.length);
      if (picked !== undefined) {
        pieces.push(...picked.pieces);
        bases.push(picked.base);
      }
    }
    plans.push({ pieces: pieces.sort(byArm), bases });
  }
  return plans;
}

/** Fills a plan's tank bases, then its fuel pieces in order until the tanks hold the minimum fuel, then its pieces in order, each up to what is left of its capacity, its combined limits and the cap, until the weight reaches `upTo`. Undefined when the plan's tanks can't hold the minimum fuel. */
function fillPlan(
  plan: FillPlan,
  essentials: Essentials,
  combinedLimits: readonly { id: string; stationIds: Set<string> }[],
  cap: number,
  upTo: number,
  minimumFuel: number,
): PlanFill | undefined {
  const combinedRemaining = new Map(essentials.combinedRemaining);
  const amounts = new Map<Item, number>();
  const filled = new Map<Piece, number>();
  const pieceEnds: number[] = [];
  let { weight, moment, lateralMoment } = essentials;
  const add = (item: Item, amount: number, addedMoment: number): void => {
    amounts.set(item, (amounts.get(item) ?? 0) + amount);
    weight += amount;
    moment += addedMoment;
    lateralMoment += amount * item.lateralArm;
  };

  let fuelNeeded = minimumFuel;
  for (const base of plan.bases) {
    add(base.item, base.amount, base.moment);
    fuelNeeded -= base.amount;
  }
  // The minimum fuel goes in the plan's most adverse fuel first, which some most adverse fill of every weight holds.
  for (const piece of plan.pieces) {
    if (!(fuelNeeded > 0)) {
      break;
    }
    if (piece.item.tank === undefined) {
      continue;
    }
    const amount = Math.min(piece.capacity, fuelNeeded);
    add(piece.item, amount, amount * piece.arm);
    filled.set(piece, amount);
    fuelNeeded -= amount;
  }
  if (fuelNeeded > 0) {
    return undefined;
  }

  const target = Math.min(cap, upTo);
  for (const piece of plan.pieces) {
    const { stationId } = piece.item;
    const limits = combinedLimits.filter(
      ({ stationIds }) => stationId !== undefined && stationIds.has(stationId),
    );
    const amount = Math.min(
      piece.capacity - (filled.get(piece) ?? 0),
      target - weight,
      ...limits.map(({ id }) => combinedRemaining.get(id) ?? 0),
    );
    if (!(amount > 0)) {
      continue;
    }
    add(piece.item, amount, amount * piece.arm);
    pieceEnds.push(weight);
    for (const { id } of limits) {
      combinedRemaining.set(id, (combinedRemaining.get(id) ?? 0) - amount);
    }
  }

  return { weight, moment, lateralMoment, amounts, pieceEnds };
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
    if (item === undefined || amount === undefined || !(amount > 0)) {
      continue;
    }
    if (!item.isSeat) {
      loads.push({ stationId: station.id, kind: 'object', weight: amount });
      continue;
    }

    // Persons are counted, not peeled off one by one, so a remainder of a unit in the last place never makes one more person than the seats hold.
    let persons = Math.min(
      item.persons ?? 1,
      Math.max(1, Math.ceil(amount / essentials.occupantWeight)),
    );
    while (persons > 1 && (persons - 1) * essentials.occupantWeight >= amount) {
      persons -= 1;
    }
    for (let person = 1; person < persons; person += 1) {
      loads.push({
        stationId: station.id,
        kind: 'person',
        weight: essentials.occupantWeight,
      });
    }
    loads.push({
      stationId: station.id,
      kind: 'person',
      weight: amount - (persons - 1) * essentials.occupantWeight,
    });
  }

  // Capped at usable capacity: the stretches of a moment table add up to a full tank only to within a unit in the last place.
  const fuelLoads = profile.fuelTanks
    .map(({ id, capacity, unusableFuel }) => ({
      tankId: id,
      weight: Math.min(
        capacity - unusableFuel,
        (essentials.minimumFuelShares.get(id) ?? 0) +
          (filledTanks.get(id) ?? 0),
      ),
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
