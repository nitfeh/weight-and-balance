import { findEnvelopeMaxWeight } from './cg-envelope.js';
import type { LoadingPhaseName } from './loading-phases.js';
import type { AircraftProfile } from './schemas/aircraft-profile.js';
import type { CgEnvelope, CgLimitPoint } from './schemas/cg-envelope.js';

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

/** A problem with a profile's data. */
export type ProfileProblem =
  | TooFewLimitPointsProblem
  | NoLimitPointAtMaxWeightProblem
  | LimitPointAboveMaxWeightProblem
  | NoLimitPointAtEmptyWeightProblem;

/** What kind of problem a profile has. */
export type ProfileProblemCode = ProfileProblem['code'];

const minLimitPoints = 2;

/** Returns every problem with a profile, one check after another: lines with too few points, then lines of the highest envelope that stop below maximum weight, then lines of any envelope that go above it, then lines of any envelope that start above basic empty weight. Each check lists envelopes in profile order, the forward line before the aft line. An empty list means none was found. */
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
