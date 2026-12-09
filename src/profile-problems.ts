import type { AircraftProfile } from './schemas/aircraft-profile.js';
import type { CgEnvelope } from './schemas/cg-envelope.js';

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

/** A problem with a profile's data. */
export type ProfileProblem = TooFewLimitPointsProblem;

/** What kind of problem a profile has. */
export type ProfileProblemCode = ProfileProblem['code'];

const minLimitPoints = 2;

/** Returns every problem with a profile: for each envelope in profile order, its forward line and then its aft line. An empty list means none was found. */
export function findProfileProblems(
  profile: AircraftProfile,
): ProfileProblem[] {
  return profile.cgEnvelopes.flatMap((envelope, envelopeIndex) =>
    findLimitPointProblems(envelope, envelopeIndex),
  );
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
