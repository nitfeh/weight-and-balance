import { findBasicOperatingWeight } from './aircraft-profile.js';
import { findCgLimits, findEnvelopeMaxWeight } from './cg-envelope.js';
import type { LoadingPhaseName } from './loading-phases.js';
import type { AircraftProfile } from './schemas/aircraft-profile.js';
import type { CgEnvelope, CgLimitPoint } from './schemas/cg-envelope.js';
import type { StationContents } from './schemas/station.js';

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

/** A CG limit line whose highest weight is above maximum ramp weight or, failing that, maximum takeoff weight. Always a warning. `phase` names which maximum, and `maxWeight` is its value. */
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

/** A CG limit line whose lowest weight is above basic empty weight. Always a warning. Below the lowest point the line's arm holds. */
export interface NoLimitPointAtEmptyWeightProblem {
  code: 'noLimitPointAtEmptyWeight';
  severity: ProfileProblemSeverity;
  envelopeIndex: number;
  category: string;
  line: CgLimitLine;
  basicEmptyWeight: number;
  lowestWeight: number;
}

/** A number by which a moment is divided: 1 for a full moment, or 100 or 1,000. */
export type ReductionFactor = 1 | 100 | 1000;

/** An envelope that no loading can be within at `weight`, above basic operating weight. Always a warning. `forwardArm` and `aftArm` are the envelope's limits there; `foremostArm` and `aftmostArm` bound every CG a loading can reach there. `reductionFactor`, when present, is the first factor that brings the envelope within reach when every arm is read as a moment divided by it. */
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

/** A problem with a profile's data. */
export type ProfileProblem =
  | TooFewLimitPointsProblem
  | NoLimitPointAtMaxWeightProblem
  | LimitPointAboveMaxWeightProblem
  | NoLimitPointAtEmptyWeightProblem
  | EnvelopeOutOfReachProblem
  | CountedTwiceProblem
  | EmptyWeightCgOutsideRangeProblem;

/** What kind of problem a profile has. */
export type ProfileProblemCode = ProfileProblem['code'];

const minLimitPoints = 2;

const reductionFactors: readonly ReductionFactor[] = [1, 100, 1000];

/** Returns every problem with a profile, one check after another: lines with too few points, then lines of the highest envelope that stop below maximum weight, then lines of any envelope that go above it, then lines of any envelope that start above basic empty weight, then envelopes no loading can reach, then stations whose oil or unusable fuel is counted twice, then a basic empty CG outside the empty-weight CG range. Each check lists envelopes in profile order, the forward line before the aft line, and stations in profile order. An empty list means none was found. */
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
    if (lowestWeight <= profile.basicEmptyWeight) {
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
          station.type === 'seatRow' || station.fixedWeight === undefined,
      )
      .map(({ arm }) => arm),
    ...profile.fuelTanks.map(({ arm }) => arm),
  ];

  if (loadArms.length === 0) {
    return [];
  }

  const equipmentInBasicEmptyWeight = (profile.optionalEquipment ?? [])
    .filter(({ inBasicEmptyWeight }) => inBasicEmptyWeight)
    .map(({ id }) => id);

  const base = findBasicOperatingWeight(profile, equipmentInBasicEmptyWeight);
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
  const readLine = (points: readonly CgLimitPoint[]): CgLimitPoint[] =>
    points.map(({ weight, arm }) => ({
      weight,
      arm: (arm * reductionFactor) / weight,
    }));

  return {
    ...envelope,
    forwardLimits: readLine(envelope.forwardLimits),
    aftLimits: readLine(envelope.aftLimits),
  };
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
