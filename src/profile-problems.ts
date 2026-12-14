import {
  findBasicOperatingWeight,
  findPartsMissingLateralArm,
  hasLateralData,
  isCgRangeOptional,
} from '@/aircraft-profile.js';
import {
  convertMomentLimitsToArms,
  findCgLimits,
  findEnvelopeMaxWeight,
} from '@/cg-envelope.js';
import { hasCargoHook } from '@/external-load.js';
import { findFloorLoad } from '@/floor-loading.js';
import {
  type BurnSequenceTankLeftOutProblem,
  type BurnSequenceUnknownTankProblem,
  findBurnSequenceProblems,
  findMomentTableRange,
  hasMomentTable,
} from '@/fuel.js';
import {
  findLateralEnvelopeMaxWeight,
  isLateralBandEnvelope,
} from '@/lateral-envelope.js';
import { findLeastLimitLineValue } from '@/limit-line.js';
import type { LoadingPhaseName } from '@/loading-phases.js';
import { toMaxLandingWeightLinePoints } from '@/max-landing-weight-line.js';
import type {
  AircraftCategory,
  LighterThanAirClass,
} from '@/schemas/aircraft-category.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type {
  CgEnvelope,
  CgLimitPoint,
  MomentLimitPoint,
} from '@/schemas/cg-envelope.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { ReductionFactor } from '@/schemas/reduction-factor.js';
import type { StationContents } from '@/schemas/station.js';

/** How serious a profile problem is. */
export type ProfileProblemSeverity = 'error' | 'warning';

/** One of an envelope's two CG limit lines. */
export type CgLimitLine = 'forward' | 'aft';

/** A CG limit line with fewer than two points. The envelope is identified by its index in the profile. */
export interface TooFewLimitPointsProblem {
  code: 'tooFewLimitPoints';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  line: CgLimitLine;
  pointCount: number;
}

/** A CG limit line of the highest envelope whose highest weight is below maximum takeoff weight (an error) or maximum ramp weight (a warning). `phase` names which maximum, and `maxWeight` is its value. */
export interface NoLimitPointAtMaxWeightProblem {
  code: 'noLimitPointAtMaxWeight';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  line: CgLimitLine;
  phase: Extract<LoadingPhaseName, 'takeoff' | 'ramp'>;
  maxWeight: number;
  highestWeight: number;
}

/** A CG limit line whose highest weight is above maximum ramp weight or, failing that, maximum takeoff weight, and, on a profile with a cargo hook, above any maximum external-load gross weight. Always a warning. `phase` names which maximum, and `maxWeight` is its value. */
export interface LimitPointAboveMaxWeightProblem {
  code: 'limitPointAboveMaxWeight';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  line: CgLimitLine;
  phase: Extract<LoadingPhaseName, 'takeoff' | 'ramp'>;
  maxWeight: number;
  highestWeight: number;
}

/** A CG limit line whose lowest weight is above basic empty weight and, on a profile with a minimum weight, above it. Always a warning. Below the lowest point the line's arm holds, before any curtailment. */
export interface NoLimitPointAtEmptyWeightProblem {
  code: 'noLimitPointAtEmptyWeight';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  line: CgLimitLine;
  basicEmptyWeight: number;
  lowestWeight: number;
}

/** An envelope that no loading can be within at `weight`, above basic operating weight, or on a curtailed envelope whose lines cross there, at basic operating weight. Always a warning. `forwardArm` and `aftArm` are the envelope's limits there, curtailed when it has a curtailment; `foremostArm` and `aftmostArm` bound every CG a loading can reach there. `reductionFactor`, when present, is the first factor that brings the envelope within reach when every arm is read as a moment divided by it. `isCausedByCurtailment` marks an envelope that every weight can reach without its curtailment. */
export interface EnvelopeOutOfReachProblem {
  code: 'envelopeOutOfReach';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  weight: number;
  forwardArm: number;
  aftArm: number;
  foremostArm: number;
  aftmostArm: number;
  reductionFactor?: ReductionFactor;
  isCausedByCurtailment?: true;
}

/** An aircraft item holding oil or unusable fuel that basic empty weight already includes: unusable fuel when any tank has some, oil when `oilInEmptyWeight` is `full`. Always an error. */
export interface CountedTwiceProblem {
  code: 'countedTwice';
  severity: ProfileProblemSeverity;
  stationId: string;
  contents: StationContents;
}

/** A basic empty CG outside the profile's empty-weight CG range, so an adverse-loading check is needed (FAA p. 7-6). Always a warning. `line` names the limit it is past. */
export interface EmptyWeightCgOutsideRangeProblem {
  code: 'emptyWeightCgOutsideRange';
  severity: ProfileProblemSeverity;
  line: CgLimitLine;
  forwardArm: number;
  aftArm: number;
  arm: number;
}

/** A profile list whose items have ids. */
export type ProfileIdList =
  'stations' | 'fuelTanks' | 'optionalEquipment' | 'combinedLimits';

/** An id given to more than one item in one list. Always an error. `indexes` are the items' positions in the list. */
export interface DuplicateIdProblem {
  code: 'duplicateId';
  severity: ProfileProblemSeverity;
  list: ProfileIdList;
  id: string;
  indexes: number[];
}

/** A station, fuel tank or optional equipment item with no lateral arm on a profile with lateral data. Always an error. */
export interface MissingLateralArmProblem {
  code: 'missingLateralArm';
  severity: ProfileProblemSeverity;
  list: 'stations' | 'fuelTanks' | 'optionalEquipment';
  id: string;
}

/** Lateral arms on stations, fuel tanks or optional equipment, with no basic empty lateral arm on the profile. Always an error. */
export interface MissingEmptyLateralArmProblem {
  code: 'missingEmptyLateralArm';
  severity: ProfileProblemSeverity;
}

/** A cargo station's maximum floor load or floor area on a profile with no area unit, so the figure's unit is unknown and it can't be converted. Always an error. */
export interface MissingAreaUnitProblem {
  code: 'maxFloorLoadWithoutAreaUnit' | 'floorAreaWithoutAreaUnit';
  severity: ProfileProblemSeverity;
  stationId: string;
}

/** A cargo station's floor area with no maximum floor load, so nothing is checked against it. Always a warning. */
export interface FloorAreaWithoutMaxFloorLoadProblem {
  code: 'floorAreaWithoutMaxFloorLoad';
  severity: ProfileProblemSeverity;
  stationId: string;
}

/** A cargo station whose fixed weight alone on its floor area is over its maximum floor load, so every loading is over it. `floorLoad` is the fixed weight divided by the floor area. Always an error. */
export interface FixedWeightOverMaxFloorLoadProblem {
  code: 'fixedWeightOverMaxFloorLoad';
  severity: ProfileProblemSeverity;
  stationId: string;
  floorLoad: number;
  maxFloorLoad: number;
}

/** A category given to more than one envelope. Always an error. */
export interface DuplicateCategoryProblem {
  code: 'duplicateCategory';
  severity: ProfileProblemSeverity;
  category: string;
  envelopeIndexes: number[];
}

/** One of a lateral envelope's two limit lines. */
export type LateralLimitLine = 'left' | 'right';

/** A lateral limit line by weight with fewer than two points. Always an error. The lateral envelope is identified by its index in the profile. */
export interface TooFewLateralLimitPointsProblem {
  code: 'tooFewLateralLimitPoints';
  severity: ProfileProblemSeverity;
  lateralEnvelopeIndex: number;
  category: string;
  line: LateralLimitLine;
  pointCount: number;
}

/** A category given to more than one lateral envelope. Always an error. */
export interface DuplicateLateralCategoryProblem {
  code: 'duplicateLateralCategory';
  severity: ProfileProblemSeverity;
  category: string;
  lateralEnvelopeIndexes: number[];
}

/** A lateral envelope whose category no CG envelope has. Always an error. */
export interface UnknownLateralCategoryProblem {
  code: 'unknownLateralCategory';
  severity: ProfileProblemSeverity;
  lateralEnvelopeIndex: number;
  category: string;
}

/** A lateral envelope whose maximum weight is below that of its category's CG envelope, so weights between them have no lateral limits. Always an error. */
export interface LateralEnvelopeBelowCgEnvelopeProblem {
  code: 'lateralEnvelopeBelowCgEnvelope';
  severity: ProfileProblemSeverity;
  lateralEnvelopeIndex: number;
  category: string;
  lateralMaxWeight: number;
  cgMaxWeight: number;
}

/** Lateral envelopes on a profile with no lateral data, so no lateral CG can be checked. Always an error. */
export interface LateralEnvelopeWithoutLateralDataProblem {
  code: 'lateralEnvelopeWithoutLateralData';
  severity: ProfileProblemSeverity;
}

/** A combined limit naming a station the profile doesn't have. Always an error. The limit is identified by its index in the profile. */
export interface UnknownStationProblem {
  code: 'unknownStation';
  severity: ProfileProblemSeverity;
  combinedLimitIndex: number;
  combinedLimitId: string;
  stationId: string;
}

/** A burn sequence step naming a tank the profile doesn't have. Always an error. */
export interface UnknownTankProblem extends BurnSequenceUnknownTankProblem {
  severity: ProfileProblemSeverity;
}

/** A tank the profile's burn sequence leaves out, so its fuel is never burned. Always an error. */
export interface TankNotInBurnSequenceProblem extends BurnSequenceTankLeftOutProblem {
  severity: ProfileProblemSeverity;
}

/** A tank whose moment table stops below its usable capacity, so fuel above the table's highest row can't be loaded. Always a warning. */
export interface MomentTableBelowCapacityProblem {
  code: 'momentTableBelowCapacity';
  severity: ProfileProblemSeverity;
  tankId: string;
  usableCapacity: number;
  highestWeight: number;
}

/** A required list with nothing in it. No stations is always an error. No fuel tanks is a warning unless the aircraft category carries no fuel. No CG envelopes is an error unless the profile's aircraft may have no CG range, as isCgRangeOptional says. */
export interface EmptyListProblem {
  code: 'emptyList';
  severity: ProfileProblemSeverity;
  list: 'stations' | 'fuelTanks' | 'cgEnvelopes';
}

/** A lighter-than-air class on a profile whose aircraft category is not lighter-than-air. Always a warning. */
export interface LighterThanAirClassWithoutCategoryProblem {
  code: 'lighterThanAirClassWithoutCategory';
  severity: ProfileProblemSeverity;
  lighterThanAirClass: LighterThanAirClass;
}

/** A maximum external-load gross weight on a profile with no cargo hook station, so no load can use it. Always a warning. */
export interface ExternalLoadGrossWeightWithoutHookProblem {
  code: 'externalLoadGrossWeightWithoutHook';
  severity: ProfileProblemSeverity;
}

/** A maximum landing weight line that reads no lower than the maximum landing weight anywhere between the foremost and the aftmost point of the profile's envelopes, nor, on a profile with a cargo hook, than the maximum external-load gross weight, so it never limits a landing: often a line in other units than the profile's, or with arms in percent of MAC. `leastWeight` is its least weight there. Always a warning. */
export interface MaxLandingWeightLineNeverBindsProblem {
  code: 'maxLandingWeightLineNeverBinds';
  severity: ProfileProblemSeverity;
  leastWeight: number;
}

/** A maximum landing weight line on a profile with no CG envelope. The line is checked once for each envelope, so here it would never be checked: CG data that can't be checked is an error. Always an error. */
export interface MaxLandingWeightLineWithoutCgEnvelopeProblem {
  code: 'maxLandingWeightLineWithoutCgEnvelope';
  severity: ProfileProblemSeverity;
}

/** A minimum weight above the least of the maximum ramp, takeoff and landing weights, so no flight can land within both. `maxWeight` is that least maximum. Always an error. */
export interface MinWeightAboveMaxWeightProblem {
  code: 'minWeightAboveMaxWeight';
  severity: ProfileProblemSeverity;
  minWeight: number;
  maxWeight: number;
}

/** A minimum weight above the maximum zero-fuel weight, so no zero fuel weight is within both. Always an error. */
export interface MinWeightAboveMaxZeroFuelWeightProblem {
  code: 'minWeightAboveMaxZeroFuelWeight';
  severity: ProfileProblemSeverity;
  minWeight: number;
  maxZeroFuelWeight: number;
}

/** An envelope whose highest weight is below the minimum weight, so no loading is within both and its category can't be flown. `maxWeight` is the envelope's highest weight. Always a warning. */
export interface MinWeightAboveEnvelopeProblem {
  code: 'minWeightAboveEnvelope';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  minWeight: number;
  maxWeight: number;
}

/** A seat whose minimum weight is above its maximum weight. Always an error. */
export interface StationMinWeightAboveMaxWeightProblem {
  code: 'stationMinWeightAboveMaxWeight';
  severity: ProfileProblemSeverity;
  stationId: string;
  minWeight: number;
  maxWeight: number;
}

/** A problem with a profile's data. */
export type ProfileProblem =
  | TooFewLimitPointsProblem
  | NoLimitPointAtMaxWeightProblem
  | LimitPointAboveMaxWeightProblem
  | NoLimitPointAtEmptyWeightProblem
  | EnvelopeOutOfReachProblem
  | CountedTwiceProblem
  | EmptyWeightCgOutsideRangeProblem
  | DuplicateIdProblem
  | MissingLateralArmProblem
  | MissingEmptyLateralArmProblem
  | MissingAreaUnitProblem
  | FloorAreaWithoutMaxFloorLoadProblem
  | FixedWeightOverMaxFloorLoadProblem
  | DuplicateCategoryProblem
  | TooFewLateralLimitPointsProblem
  | DuplicateLateralCategoryProblem
  | UnknownLateralCategoryProblem
  | LateralEnvelopeBelowCgEnvelopeProblem
  | LateralEnvelopeWithoutLateralDataProblem
  | UnknownStationProblem
  | UnknownTankProblem
  | TankNotInBurnSequenceProblem
  | MomentTableBelowCapacityProblem
  | ExternalLoadGrossWeightWithoutHookProblem
  | MaxLandingWeightLineNeverBindsProblem
  | MaxLandingWeightLineWithoutCgEnvelopeProblem
  | MinWeightAboveMaxWeightProblem
  | MinWeightAboveMaxZeroFuelWeightProblem
  | MinWeightAboveEnvelopeProblem
  | StationMinWeightAboveMaxWeightProblem
  | EmptyListProblem
  | LighterThanAirClassWithoutCategoryProblem;

/** What kind of problem a profile has. */
export type ProfileProblemCode = ProfileProblem['code'];

const minLimitPoints = 2;

const reductionFactors: readonly ReductionFactor[] = [1, 100, 1000];

const categoriesWithoutFuel: ReadonlySet<AircraftCategory> = new Set([
  'glider',
  'lighterThanAir',
]);

/** Returns every problem with a profile, one check after another: lines with too few points, then lines of the highest envelope that stop below maximum weight, then lines of any envelope that go above it and, on a profile with a cargo hook, above any maximum external-load gross weight, then lines of any envelope that start above basic empty weight and any minimum weight, then envelopes no loading can reach, then stations whose oil or unusable fuel is counted twice, then a basic empty CG outside the empty-weight CG range, then repeated ids (stations, fuel tanks, optional equipment, combined limits), then on a profile with lateral data the stations, fuel tanks and optional equipment with no lateral arm, or without lateral data any lateral arm given, then on a profile with no area unit each cargo station's maximum floor load and floor area, then cargo stations with a floor area and no maximum floor load, and those whose fixed weight alone is over their maximum floor load on their floor area, then repeated envelope categories, then lateral lines by weight with too few points, repeated lateral envelope categories, lateral envelopes whose category no CG envelope has, lateral envelopes whose maximum weight is below their category's CG envelope's, and lateral envelopes on a profile without lateral data, then combined limits naming an unknown station, then burn sequence steps naming an unknown tank and tanks the burn sequence leaves out, then fuel tanks whose moment table stops below usable capacity, then a maximum external-load gross weight with no cargo hook station, then a maximum landing weight line that never reads below the maximum landing weight, nor, on a profile with a cargo hook, the maximum external-load gross weight, between the envelopes' foremost and aftmost points, or on a profile with no CG envelope, any maximum landing weight line, then a minimum weight above the least of the maximum ramp, takeoff and landing weights, above the maximum zero-fuel weight and above each envelope's highest weight, then seats whose minimum weight is above their maximum, then empty station, fuel tank and CG envelope lists, then a lighter-than-air class on a profile whose aircraft category is not lighter-than-air. Each check lists envelopes, lateral envelopes, stations and combined limits in profile order, the forward line before the aft line and the left before the right, the stations a limit names in the limit's order, burn sequence steps in order, and repeated values in order of first appearance. An empty list means none was found. */
export function findProfileProblems(
  profile: AircraftProfile,
): ProfileProblem[] {
  return [
    ...profile.cgEnvelopes.flatMap((envelope, envelopeIndex) =>
      findLimitPointProblems(envelope, envelopeIndex),
    ),
    ...findMaxWeightPointProblems(profile),
    ...profile.cgEnvelopes.flatMap((envelope, envelopeIndex) =>
      findPointsAboveMaxWeight(profile, envelope, envelopeIndex),
    ),
    ...profile.cgEnvelopes.flatMap((envelope, envelopeIndex) =>
      findPointsAboveEmptyWeight(profile, envelope, envelopeIndex),
    ),
    ...findEnvelopesOutOfReach(profile),
    ...findCountedTwiceProblems(profile),
    ...findEmptyWeightCgRangeProblems(profile),
    ...findDuplicateIdProblems(profile),
    ...findLateralArmProblems(profile),
    ...findAreaUnitProblems(profile),
    ...findFloorAreaProblems(profile),
    ...findDuplicateCategoryProblems(profile),
    ...findLateralEnvelopeProblems(profile),
    ...findUnknownStationProblems(profile),
    ...findBurnSequenceProblems(profile, profile.burnSequence).map(
      (problem): UnknownTankProblem | TankNotInBurnSequenceProblem => ({
        ...problem,
        severity: 'error',
      }),
    ),
    ...findMomentTableProblems(profile),
    ...(profile.maxExternalLoadGrossWeight !== undefined &&
    !hasCargoHook(profile)
      ? [
          {
            code: 'externalLoadGrossWeightWithoutHook',
            severity: 'warning',
          } as const,
        ]
      : []),
    ...findMaxLandingWeightLineProblems(profile),
    ...findMinWeightProblems(profile),
    ...findEmptyListProblems(profile),
    ...(profile.lighterThanAirClass !== undefined &&
    profile.aircraftCategory !== 'lighterThanAir'
      ? [
          {
            code: 'lighterThanAirClassWithoutCategory',
            severity: 'warning',
            lighterThanAirClass: profile.lighterThanAirClass,
          } as const,
        ]
      : []),
  ];
}

type MinWeightProblem =
  | MinWeightAboveMaxWeightProblem
  | MinWeightAboveMaxZeroFuelWeightProblem
  | MinWeightAboveEnvelopeProblem
  | StationMinWeightAboveMaxWeightProblem;

function findMinWeightProblems(profile: AircraftProfile): MinWeightProblem[] {
  const problems: MinWeightProblem[] = [];
  const { minWeight, maxZeroFuelWeight } = profile;
  if (minWeight !== undefined) {
    const maxWeight = Math.min(
      profile.maxRampWeight,
      profile.maxTakeoffWeight,
      profile.maxLandingWeight,
    );
    if (minWeight > maxWeight) {
      problems.push({
        code: 'minWeightAboveMaxWeight',
        severity: 'error',
        minWeight,
        maxWeight,
      });
    }
    if (maxZeroFuelWeight !== undefined && minWeight > maxZeroFuelWeight) {
      problems.push({
        code: 'minWeightAboveMaxZeroFuelWeight',
        severity: 'error',
        minWeight,
        maxZeroFuelWeight,
      });
    }
    profile.cgEnvelopes.forEach((envelope, envelopeIndex) => {
      const envelopeMaxWeight = findEnvelopeMaxWeight(envelope);
      if (minWeight > envelopeMaxWeight) {
        problems.push({
          code: 'minWeightAboveEnvelope',
          severity: 'warning',
          envelopeIndex,
          category: envelope.category,
          minWeight,
          maxWeight: envelopeMaxWeight,
        });
      }
    });
  }
  for (const station of profile.stations) {
    if (
      station.type === 'seat' &&
      station.minWeight !== undefined &&
      station.maxWeight !== undefined &&
      station.minWeight > station.maxWeight
    ) {
      problems.push({
        code: 'stationMinWeightAboveMaxWeight',
        severity: 'error',
        stationId: station.id,
        minWeight: station.minWeight,
        maxWeight: station.maxWeight,
      });
    }
  }
  return problems;
}

function findMaxLandingWeightLineProblems(
  profile: AircraftProfile,
):
  | MaxLandingWeightLineNeverBindsProblem[]
  | MaxLandingWeightLineWithoutCgEnvelopeProblem[] {
  const line = profile.maxLandingWeightLine;
  if (line === undefined) {
    return [];
  }
  if (profile.cgEnvelopes.length === 0) {
    return [
      { code: 'maxLandingWeightLineWithoutCgEnvelope', severity: 'error' },
    ];
  }
  const arms = profile.cgEnvelopes.flatMap(({ forwardLimits, aftLimits }) =>
    [...forwardLimits, ...aftLimits].map(({ arm }) => arm),
  );
  const leastWeight = findLeastLimitLineValue(
    toMaxLandingWeightLinePoints(line),
    Math.min(...arms),
    Math.max(...arms),
  );
  const { maxLandingWeight, maxExternalLoadGrossWeight } = profile;
  const heaviestLanding =
    hasCargoHook(profile) && maxExternalLoadGrossWeight !== undefined
      ? Math.max(maxLandingWeight, maxExternalLoadGrossWeight)
      : maxLandingWeight;
  return leastWeight < heaviestLanding
    ? []
    : [
        {
          code: 'maxLandingWeightLineNeverBinds',
          severity: 'warning',
          leastWeight,
        },
      ];
}

function findLimitPointProblems(
  envelope: CgEnvelope,
  envelopeIndex: number,
): TooFewLimitPointsProblem[] {
  const lines: [CgLimitLine, number][] = [
    ['forward', envelope.forwardLimits.length],
    ['aft', envelope.aftLimits.length],
  ];
  return lines
    .filter(([, pointCount]) => pointCount < minLimitPoints)
    .map(([line, pointCount]) => ({
      code: 'tooFewLimitPoints',
      severity: 'error',
      envelopeIndex,
      category: envelope.category,
      line,
      pointCount,
    }));
}

function findMaxWeightPointProblems(
  profile: AircraftProfile,
): NoLimitPointAtMaxWeightProblem[] {
  const top = Math.max(...profile.cgEnvelopes.map(findEnvelopeMaxWeight));

  return profile.cgEnvelopes.flatMap((envelope, envelopeIndex) => {
    if (findEnvelopeMaxWeight(envelope) !== top) {
      return [];
    }

    const lines: [CgLimitLine, readonly CgLimitPoint[]][] = [
      ['forward', envelope.forwardLimits],
      ['aft', envelope.aftLimits],
    ];

    return lines.flatMap(([line, points]): NoLimitPointAtMaxWeightProblem[] => {
      const highestWeight = Math.max(...points.map(({ weight }) => weight));
      const base = {
        code: 'noLimitPointAtMaxWeight',
        envelopeIndex,
        category: envelope.category,
        line,
        highestWeight,
      } as const;

      if (highestWeight < profile.maxTakeoffWeight) {
        return [
          {
            ...base,
            severity: 'error',
            phase: 'takeoff',
            maxWeight: profile.maxTakeoffWeight,
          },
        ];
      }

      if (highestWeight < profile.maxRampWeight) {
        return [
          {
            ...base,
            severity: 'warning',
            phase: 'ramp',
            maxWeight: profile.maxRampWeight,
          },
        ];
      }

      return [];
    });
  });
}

function findPointsAboveMaxWeight(
  profile: AircraftProfile,
  envelope: CgEnvelope,
  envelopeIndex: number,
): LimitPointAboveMaxWeightProblem[] {
  const lines: [CgLimitLine, readonly CgLimitPoint[]][] = [
    ['forward', envelope.forwardLimits],
    ['aft', envelope.aftLimits],
  ];

  return lines.flatMap(([line, points]): LimitPointAboveMaxWeightProblem[] => {
    const highestWeight = Math.max(...points.map(({ weight }) => weight));
    const maxGrossWeight = profile.maxExternalLoadGrossWeight;
    if (
      maxGrossWeight !== undefined &&
      hasCargoHook(profile) &&
      highestWeight <= maxGrossWeight
    ) {
      return [];
    }
    const base = {
      code: 'limitPointAboveMaxWeight',
      severity: 'warning',
      envelopeIndex,
      category: envelope.category,
      line,
      highestWeight,
    } as const;

    if (highestWeight > profile.maxRampWeight) {
      return [{ ...base, phase: 'ramp', maxWeight: profile.maxRampWeight }];
    }

    if (highestWeight > profile.maxTakeoffWeight) {
      return [
        { ...base, phase: 'takeoff', maxWeight: profile.maxTakeoffWeight },
      ];
    }

    return [];
  });
}

function findPointsAboveEmptyWeight(
  profile: AircraftProfile,
  envelope: CgEnvelope,
  envelopeIndex: number,
): NoLimitPointAtEmptyWeightProblem[] {
  const lines: [CgLimitLine, readonly CgLimitPoint[]][] = [
    ['forward', envelope.forwardLimits],
    ['aft', envelope.aftLimits],
  ];

  return lines.flatMap(([line, points]): NoLimitPointAtEmptyWeightProblem[] => {
    const lowestWeight = Math.min(...points.map(({ weight }) => weight));
    if (
      lowestWeight <= profile.basicEmptyWeight ||
      (profile.minWeight !== undefined && lowestWeight <= profile.minWeight)
    ) {
      return [];
    }
    return [
      {
        code: 'noLimitPointAtEmptyWeight',
        severity: 'warning',
        envelopeIndex,
        category: envelope.category,
        line,
        basicEmptyWeight: profile.basicEmptyWeight,
        lowestWeight,
      },
    ];
  });
}

interface Reach {
  baseWeight: number;
  baseMoment: number;
  foremostLoadArm: number;
  aftmostLoadArm: number;
}

interface OutOfReach {
  weight: number;
  forwardArm: number;
  aftArm: number;
  foremostArm: number;
  aftmostArm: number;
}

function findEnvelopesOutOfReach(
  profile: AircraftProfile,
): EnvelopeOutOfReachProblem[] {
  const loadArms = [
    ...profile.stations
      .filter(
        (station) =>
          !('fixedWeight' in station) || station.fixedWeight === undefined,
      )
      .map(({ arm }) => arm),
    ...profile.fuelTanks.flatMap(findTankArms),
  ];

  if (loadArms.length === 0) {
    return [];
  }

  const equipmentInBasicEmptyWeight = (profile.optionalEquipment ?? [])
    .filter(({ inBasicEmptyWeight }) => inBasicEmptyWeight)
    .map(({ id }) => id);

  // Only the longitudinal moment is needed, and a missing lateral arm is its own problem.
  const { basicEmptyLateralArm: _lateral, ...longitudinal } = profile;
  const base = findBasicOperatingWeight(
    longitudinal,
    equipmentInBasicEmptyWeight,
  );
  const reach: Reach = {
    baseWeight: base.weight,
    baseMoment: base.moment,
    foremostLoadArm: Math.min(...loadArms),
    aftmostLoadArm: Math.max(...loadArms),
  };

  return profile.cgEnvelopes.flatMap(
    (envelope, envelopeIndex): EnvelopeOutOfReachProblem[] => {
      const outOfReach = findFirstOutOfReach(envelope, reach);
      if (outOfReach === undefined) {
        return [];
      }

      const problem: EnvelopeOutOfReachProblem = {
        code: 'envelopeOutOfReach',
        severity: 'warning',
        envelopeIndex,
        category: envelope.category,
        ...outOfReach,
      };

      if (envelope.curtailment !== undefined) {
        const { curtailment: _curtailment, ...uncurtailed } = envelope;
        if (findFirstOutOfReach(uncurtailed, reach) === undefined) {
          problem.isCausedByCurtailment = true;
          return [problem];
        }
      }

      const reductionFactor = reductionFactors.find(
        (factor) =>
          findFirstOutOfReach(readAsMoments(envelope, factor), reach) ===
          undefined,
      );

      if (reductionFactor !== undefined) {
        problem.reductionFactor = reductionFactor;
      }

      return [problem];
    },
  );
}

function findFirstOutOfReach(
  envelope: CgEnvelope,
  reach: Reach,
): OutOfReach | undefined {
  // A curtailment narrows an envelope most at its lowest weights, so a curtailed envelope is also checked for crossed lines at basic operating weight. Between there and each limit point the gap between the lines can only close at an end.
  if (envelope.curtailment !== undefined) {
    const limits = findCgLimits(envelope, reach.baseWeight);
    if (limits !== undefined && limits.forwardArm > limits.aftArm) {
      const baseArm = reach.baseMoment / reach.baseWeight;
      return {
        weight: reach.baseWeight,
        ...limits,
        foremostArm: baseArm,
        aftmostArm: baseArm,
      };
    }
  }

  const maxWeight = findEnvelopeMaxWeight(envelope);
  const weights = [
    ...new Set(
      [...envelope.forwardLimits, ...envelope.aftLimits]
        .map(({ weight }) => weight)
        .filter((weight) => weight > reach.baseWeight && weight <= maxWeight),
    ),
  ].sort((a, b) => a - b);

  for (const weight of weights) {
    const limits = findCgLimits(envelope, weight);
    if (limits === undefined) {
      continue;
    }

    const loadWeight = weight - reach.baseWeight;
    const foremostArm =
      (reach.baseMoment + loadWeight * reach.foremostLoadArm) / weight;
    const aftmostArm =
      (reach.baseMoment + loadWeight * reach.aftmostLoadArm) / weight;

    if (
      limits.forwardArm > limits.aftArm ||
      limits.forwardArm > aftmostArm ||
      limits.aftArm < foremostArm
    ) {
      return { weight, ...limits, foremostArm, aftmostArm };
    }
  }

  return undefined;
}

function readAsMoments(
  envelope: CgEnvelope,
  reductionFactor: ReductionFactor,
): CgEnvelope {
  const readLine = (points: readonly CgLimitPoint[]): MomentLimitPoint[] =>
    points.map(({ weight, arm }) => ({ weight, moment: arm }));

  const read = convertMomentLimitsToArms({
    category: envelope.category,
    forwardLimits: readLine(envelope.forwardLimits),
    aftLimits: readLine(envelope.aftLimits),
    reductionFactor,
  });
  return envelope.curtailment === undefined
    ? read
    : { ...read, curtailment: envelope.curtailment };
}

function findCountedTwiceProblems(
  profile: AircraftProfile,
): CountedTwiceProblem[] {
  const isInEmptyWeight: Record<StationContents, boolean> = {
    oil: profile.oilInEmptyWeight === 'full',
    unusableFuel: profile.fuelTanks.some(
      ({ unusableFuel }) => unusableFuel > 0,
    ),
  };

  return profile.stations.flatMap((station): CountedTwiceProblem[] => {
    if (
      station.type !== 'aircraftItem' ||
      station.contents === undefined ||
      !isInEmptyWeight[station.contents]
    ) {
      return [];
    }
    return [
      {
        code: 'countedTwice',
        severity: 'error',
        stationId: station.id,
        contents: station.contents,
      },
    ];
  });
}

function findEmptyWeightCgRangeProblems(
  profile: AircraftProfile,
): EmptyWeightCgOutsideRangeProblem[] {
  const range = profile.emptyWeightCgRange;
  if (range === undefined) {
    return [];
  }

  const arm = profile.basicEmptyArm;
  let line: CgLimitLine;
  if (arm < range.forwardArm) {
    line = 'forward';
  } else if (arm > range.aftArm) {
    line = 'aft';
  } else {
    return [];
  }

  return [
    {
      code: 'emptyWeightCgOutsideRange',
      severity: 'warning',
      line,
      forwardArm: range.forwardArm,
      aftArm: range.aftArm,
      arm,
    },
  ];
}

/** Returns a tank's arm, or for a moment table the arm of every row above zero weight. Between rows the arm stays between its neighbours', so these bound every arm the tank's fuel can have. */
function findTankArms(tank: FuelTank): number[] {
  if (!hasMomentTable(tank)) {
    return [tank.arm];
  }
  return tank.momentTable
    .filter(({ weight }) => weight > 0)
    .map(({ weight, moment }) => moment / weight);
}

function findMomentTableProblems(
  profile: AircraftProfile,
): MomentTableBelowCapacityProblem[] {
  return profile.fuelTanks.flatMap(
    (tank): MomentTableBelowCapacityProblem[] => {
      if (!hasMomentTable(tank)) {
        return [];
      }
      const usableCapacity = tank.capacity - tank.unusableFuel;
      const { highestWeight } = findMomentTableRange(tank);
      return highestWeight < usableCapacity
        ? [
            {
              code: 'momentTableBelowCapacity',
              severity: 'warning',
              tankId: tank.id,
              usableCapacity,
              highestWeight,
            },
          ]
        : [];
    },
  );
}

function findDuplicateIdProblems(
  profile: AircraftProfile,
): DuplicateIdProblem[] {
  const lists: [ProfileIdList, readonly { id: string }[]][] = [
    ['stations', profile.stations],
    ['fuelTanks', profile.fuelTanks],
    ['optionalEquipment', profile.optionalEquipment ?? []],
    ['combinedLimits', profile.combinedLimits ?? []],
  ];

  return lists.flatMap(([list, items]) =>
    findRepeats(items.map(({ id }) => id)).map(
      ([id, indexes]): DuplicateIdProblem => ({
        code: 'duplicateId',
        severity: 'error',
        list,
        id,
        indexes,
      }),
    ),
  );
}

function findLateralArmProblems(
  profile: AircraftProfile,
): (MissingLateralArmProblem | MissingEmptyLateralArmProblem)[] {
  const missing = findPartsMissingLateralArm(profile);
  if (hasLateralData(profile)) {
    return missing.map(({ list, id }): MissingLateralArmProblem => ({
      code: 'missingLateralArm',
      severity: 'error',
      list,
      id,
    }));
  }

  const partCount =
    profile.stations.length +
    profile.fuelTanks.length +
    (profile.optionalEquipment ?? []).length;
  return missing.length < partCount
    ? [{ code: 'missingEmptyLateralArm', severity: 'error' }]
    : [];
}

function findAreaUnitProblems(
  profile: AircraftProfile,
): MissingAreaUnitProblem[] {
  if (profile.areaUnit !== undefined) {
    return [];
  }
  return profile.stations.flatMap((station): MissingAreaUnitProblem[] => {
    if (station.type !== 'cargo') {
      return [];
    }
    const problems: MissingAreaUnitProblem[] = [];
    if (station.maxFloorLoad !== undefined) {
      problems.push({
        code: 'maxFloorLoadWithoutAreaUnit',
        severity: 'error',
        stationId: station.id,
      });
    }
    if (station.floorArea !== undefined) {
      problems.push({
        code: 'floorAreaWithoutAreaUnit',
        severity: 'error',
        stationId: station.id,
      });
    }
    return problems;
  });
}

type FloorAreaProblem =
  FloorAreaWithoutMaxFloorLoadProblem | FixedWeightOverMaxFloorLoadProblem;

function findFloorAreaProblems(profile: AircraftProfile): FloorAreaProblem[] {
  return profile.stations.flatMap((station): FloorAreaProblem[] => {
    if (station.type !== 'cargo' || station.floorArea === undefined) {
      return [];
    }
    if (station.maxFloorLoad === undefined) {
      return [
        {
          code: 'floorAreaWithoutMaxFloorLoad',
          severity: 'warning',
          stationId: station.id,
        },
      ];
    }
    if (station.fixedWeight === undefined) {
      return [];
    }
    const floorLoad = findFloorLoad(station.fixedWeight, station.floorArea);
    return floorLoad > station.maxFloorLoad
      ? [
          {
            code: 'fixedWeightOverMaxFloorLoad',
            severity: 'error',
            stationId: station.id,
            floorLoad,
            maxFloorLoad: station.maxFloorLoad,
          },
        ]
      : [];
  });
}

function findDuplicateCategoryProblems(
  profile: AircraftProfile,
): DuplicateCategoryProblem[] {
  return findRepeats(profile.cgEnvelopes.map(({ category }) => category)).map(
    ([category, envelopeIndexes]) => ({
      code: 'duplicateCategory',
      severity: 'error',
      category,
      envelopeIndexes,
    }),
  );
}

function findLateralEnvelopeProblems(
  profile: AircraftProfile,
): ProfileProblem[] {
  const lateralEnvelopes = profile.lateralEnvelopes ?? [];

  const tooFewPoints = lateralEnvelopes.flatMap(
    (envelope, lateralEnvelopeIndex): TooFewLateralLimitPointsProblem[] => {
      if (isLateralBandEnvelope(envelope)) {
        return [];
      }
      const lines: [LateralLimitLine, number][] = [
        ['left', envelope.leftLimits.length],
        ['right', envelope.rightLimits.length],
      ];
      return lines
        .filter(([, pointCount]) => pointCount < minLimitPoints)
        .map(([line, pointCount]) => ({
          code: 'tooFewLateralLimitPoints',
          severity: 'error',
          lateralEnvelopeIndex,
          category: envelope.category,
          line,
          pointCount,
        }));
    },
  );

  const duplicates = findRepeats(
    lateralEnvelopes.map(({ category }) => category),
  ).map(
    ([category, lateralEnvelopeIndexes]): DuplicateLateralCategoryProblem => ({
      code: 'duplicateLateralCategory',
      severity: 'error',
      category,
      lateralEnvelopeIndexes,
    }),
  );

  const cgEnvelopes = new Map<string, CgEnvelope>();
  for (const envelope of profile.cgEnvelopes) {
    if (!cgEnvelopes.has(envelope.category)) {
      cgEnvelopes.set(envelope.category, envelope);
    }
  }

  const unknown: UnknownLateralCategoryProblem[] = [];
  const belowCgEnvelope: LateralEnvelopeBelowCgEnvelopeProblem[] = [];
  lateralEnvelopes.forEach((envelope, lateralEnvelopeIndex) => {
    const { category } = envelope;
    const cgEnvelope = cgEnvelopes.get(category);
    if (cgEnvelope === undefined) {
      unknown.push({
        code: 'unknownLateralCategory',
        severity: 'error',
        lateralEnvelopeIndex,
        category,
      });
      return;
    }

    const lateralMaxWeight = findLateralEnvelopeMaxWeight(envelope);
    const cgMaxWeight = findEnvelopeMaxWeight(cgEnvelope);
    if (lateralMaxWeight < cgMaxWeight) {
      belowCgEnvelope.push({
        code: 'lateralEnvelopeBelowCgEnvelope',
        severity: 'error',
        lateralEnvelopeIndex,
        category,
        lateralMaxWeight,
        cgMaxWeight,
      });
    }
  });

  const withoutLateralData: LateralEnvelopeWithoutLateralDataProblem[] =
    lateralEnvelopes.length > 0 && !hasLateralData(profile)
      ? [{ code: 'lateralEnvelopeWithoutLateralData', severity: 'error' }]
      : [];

  return [
    ...tooFewPoints,
    ...duplicates,
    ...unknown,
    ...belowCgEnvelope,
    ...withoutLateralData,
  ];
}

function findUnknownStationProblems(
  profile: AircraftProfile,
): UnknownStationProblem[] {
  const stationIds = new Set(profile.stations.map(({ id }) => id));

  return (profile.combinedLimits ?? []).flatMap(
    ({ id, stationIds: named }, combinedLimitIndex) =>
      named
        .filter((stationId) => !stationIds.has(stationId))
        .map((stationId): UnknownStationProblem => ({
          code: 'unknownStation',
          severity: 'error',
          combinedLimitIndex,
          combinedLimitId: id,
          stationId,
        })),
  );
}

function findEmptyListProblems(profile: AircraftProfile): EmptyListProblem[] {
  const problems: EmptyListProblem[] = [];

  if (profile.stations.length === 0) {
    problems.push({ code: 'emptyList', severity: 'error', list: 'stations' });
  }

  const carriesFuel =
    profile.aircraftCategory === undefined ||
    !categoriesWithoutFuel.has(profile.aircraftCategory);

  if (profile.fuelTanks.length === 0 && carriesFuel) {
    problems.push({
      code: 'emptyList',
      severity: 'warning',
      list: 'fuelTanks',
    });
  }

  if (profile.cgEnvelopes.length === 0 && !isCgRangeOptional(profile)) {
    problems.push({
      code: 'emptyList',
      severity: 'error',
      list: 'cgEnvelopes',
    });
  }

  return problems;
}

/** Returns each value given more than once, with every index it is at, in order of first appearance. */
function findRepeats(values: readonly string[]): [string, number[]][] {
  const indexes = new Map<string, number[]>();
  values.forEach((value, index) => {
    indexes.set(value, [...(indexes.get(value) ?? []), index]);
  });
  return [...indexes].filter(([, at]) => at.length > 1);
}
