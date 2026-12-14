import type { EmptyWeight } from '@/aircraft-profile.js';
import type {
  GearMeasurements,
  Weighing,
  WeighingCorrection,
} from '@/schemas/weighing.js';

/** A weighing point's net weight, the scale reading less the tare, and its moment, and on a weighing with lateral arms its lateral moment. */
export interface WeighedPoint {
  netWeight: number;
  moment: number;
  lateralMoment?: number;
}

/** A weighing's points in order, the aircraft as weighed, and its empty weight after the corrections. */
export interface WeighedEmptyWeight {
  points: WeighedPoint[];
  asWeighed: EmptyWeight;
  emptyWeight: EmptyWeight;
}

/** Why a weighing gives no empty weight. */
export type WeighingProblemCode =
  | 'negativeNetWeight'
  | 'missingLateralArm'
  | 'noNetWeight'
  | 'noWeightAfterCorrections';

/** A problem with a weighing, with the index of the point or correction it is about. */
export interface WeighingProblem {
  code: WeighingProblemCode;
  pointIndex?: number;
  correctionIndex?: number;
}

/** Returns every problem with the weighing: for each point in order, a tare more than its reading and then, with a lateral arm on any point or correction, no lateral arm; then each correction without a lateral arm; then net weights that add to zero or less, or, when they add to more, corrections that leave zero or less. An empty list means the weighing gives an empty weight. A zero net weight at one point is no problem. Totals are compared with zero exactly, so corrections that leave only a floating-point remainder give no problem and an arm of no meaning: avoiding them is the caller's. */
export function findWeighingProblems(weighing: Weighing): WeighingProblem[] {
  const hasLateral = hasLateralArms(weighing);
  const problems: WeighingProblem[] = [];

  weighing.points.forEach((point, pointIndex) => {
    if (findNetWeight(point.scaleReading, point.tare) < 0) {
      problems.push({ code: 'negativeNetWeight', pointIndex });
    }
    if (hasLateral && point.lateralArm === undefined) {
      problems.push({ code: 'missingLateralArm', pointIndex });
    }
  });
  weighing.corrections.forEach((correction, correctionIndex) => {
    if (hasLateral && correction.lateralArm === undefined) {
      problems.push({ code: 'missingLateralArm', correctionIndex });
    }
  });

  const { asWeighed, emptyWeight } = sumWeighing(weighing, false);
  if (asWeighed.weight <= 0) {
    problems.push({ code: 'noNetWeight' });
  } else if (emptyWeight.weight <= 0) {
    problems.push({ code: 'noWeightAfterCorrections' });
  }
  return problems;
}

/** Returns each weighing point's net weight and moment, the aircraft's weight, moment and CG arm as weighed, and its weight, moment and CG arm after the corrections, in the weighing's units. On a weighing with lateral arms, also the lateral moments and lateral CG arm. Points are added in order, then corrections in order, and each CG arm is its moment divided by its weight. Throws a RangeError for the first problem findWeighingProblems finds. */
export function findWeighedEmptyWeight(weighing: Weighing): WeighedEmptyWeight {
  const [problem] = findWeighingProblems(weighing);
  if (problem !== undefined) {
    const where =
      problem.pointIndex !== undefined
        ? `Weighing point ${problem.pointIndex}`
        : problem.correctionIndex !== undefined
          ? `Correction ${problem.correctionIndex}`
          : 'Weighing';
    throw new RangeError(`${where}: ${problem.code}`);
  }
  return sumWeighing(weighing, hasLateralArms(weighing));
}

/** Returns the arm of a nosewheel airplane's nose weighing point, the main-wheel arm less the distance between them, or of a tailwheel airplane's tail weighing point, the main-wheel arm plus the distance. */
export function findNoseOrTailWheelArm(measurements: GearMeasurements): number {
  return measurements.landingGearType === 'nosewheel'
    ? measurements.mainWheelArm - measurements.mainToNoseOrTailDistance
    : measurements.mainWheelArm + measurements.mainToNoseOrTailDistance;
}

function hasLateralArms(weighing: Weighing): boolean {
  return [...weighing.points, ...weighing.corrections].some(
    ({ lateralArm }) => lateralArm !== undefined,
  );
}

function findNetWeight(scaleReading: number, tare: number | undefined): number {
  return scaleReading - (tare ?? 0);
}

function findCorrectionMoment(correction: WeighingCorrection): number {
  return 'moment' in correction
    ? correction.moment
    : correction.weight * correction.arm;
}

function sumWeighing(
  weighing: Weighing,
  hasLateral: boolean,
): WeighedEmptyWeight {
  let weight = 0;
  let moment = 0;
  let lateralMoment = 0;

  const points = weighing.points.map((point): WeighedPoint => {
    const netWeight = findNetWeight(point.scaleReading, point.tare);
    const pointMoment = netWeight * point.arm;
    weight += netWeight;
    moment += pointMoment;
    if (!hasLateral) {
      return { netWeight, moment: pointMoment };
    }
    const pointLateralMoment = netWeight * (point.lateralArm ?? 0);
    lateralMoment += pointLateralMoment;
    return {
      netWeight,
      moment: pointMoment,
      lateralMoment: pointLateralMoment,
    };
  });
  const asWeighed = toEmptyWeight(weight, moment, lateralMoment, hasLateral);

  for (const correction of weighing.corrections) {
    weight += correction.weight;
    moment += findCorrectionMoment(correction);
    if (hasLateral) {
      lateralMoment += correction.weight * (correction.lateralArm ?? 0);
    }
  }
  const emptyWeight = toEmptyWeight(weight, moment, lateralMoment, hasLateral);

  return { points, asWeighed, emptyWeight };
}

function toEmptyWeight(
  weight: number,
  moment: number,
  lateralMoment: number,
  hasLateral: boolean,
): EmptyWeight {
  const result = { weight, moment, arm: moment / weight };
  return hasLateral
    ? { ...result, lateralMoment, lateralArm: lateralMoment / weight }
    : result;
}
