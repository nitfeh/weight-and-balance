import { findWeightOnLandingGear } from '@/external-load.js';
import {
  type LimitLinePoint,
  findLeastLimitLineValue,
  findLimitLineValue,
} from '@/limit-line.js';
import type { LoadingPhase } from '@/loading-phases.js';
import type { MaxLandingWeightLineCheck, PhaseCheck } from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { MaxLandingWeightLine } from '@/schemas/max-landing-weight-line.js';

/** Returns a maximum landing weight line as limit line points: the weight at each arm. */
export function toMaxLandingWeightLinePoints(
  line: MaxLandingWeightLine,
): LimitLinePoint[] {
  return line.map(({ arm, weight }) => ({ at: arm, value: weight }));
}

/** Returns a landing's whole weight against the maximum landing weight line for each envelope, in profile order: the line's least weight over the CG range the envelope's curtailment leaves around the CG. */
export function checkMaxLandingWeightLines(
  profile: AircraftProfile,
  line: MaxLandingWeightLine,
  weight: number,
  arm: number,
): MaxLandingWeightLineCheck[] {
  const points = toMaxLandingWeightLinePoints(line);
  const atCg = findLimitLineValue(points, arm);
  return profile.cgEnvelopes.map(({ category, curtailment }, envelopeIndex) => {
    const maxWeight =
      curtailment === undefined
        ? atCg
        : findLeastLimitLineValue(
            points,
            arm - curtailment.forwardMoment / weight,
            arm + curtailment.aftMoment / weight,
          );
    return {
      envelopeIndex,
      category,
      maxWeight,
      ...(curtailment && { uncurtailedMaxWeight: atCg }),
      weightMargin: maxWeight - weight,
      isWithinMaxWeight: weight <= maxWeight,
    };
  });
}

/** Returns the line checks findViolations and findCautions report at a landing: for an envelope the landing is not above, whose top is reported instead, those below the profile's maximum landing weight, or all of them when that maximum applies to less than the landing's whole weight, its weight on the landing gear. */
export function findReportedMaxLandingWeightLines(
  profile: AircraftProfile,
  check: Pick<PhaseCheck, 'maxLandingWeightLines' | 'envelopes'>,
  landing: LoadingPhase,
): MaxLandingWeightLineCheck[] {
  const isMaxWeightOnWholeWeight =
    findWeightOnLandingGear(profile, landing) === landing.weight;
  return (check.maxLandingWeightLines ?? []).filter(
    ({ envelopeIndex, maxWeight }) =>
      (maxWeight < profile.maxLandingWeight || !isMaxWeightOnWholeWeight) &&
      check.envelopes[envelopeIndex]?.status !== 'aboveEnvelope',
  );
}
