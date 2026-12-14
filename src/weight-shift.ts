import { assertAmount } from '@/assertions.js';
import type { LoadingPhase } from '@/loading-phases.js';
import type { MeanAerodynamicChord } from '@/schemas/mean-aerodynamic-chord.js';

/** Returns the change in CG when weight is shifted with the total weight unchanged: the weight shifted times the distance it is shifted, divided by the total weight. Distance and change are positive aft. Throws a RangeError when the weight shifted is negative or more than the total weight, the total weight isn't positive or a value isn't finite. */
export function findCgShift(
  weightShifted: number,
  distanceShifted: number,
  totalWeight: number,
): number {
  assertShiftedWeight(weightShifted, totalWeight);
  assertFinite('Distance shifted', distanceShifted);
  return (weightShifted * distanceShifted) / totalWeight;
}

/** Returns the weight to shift over a distance to move the CG by a given change: the total weight times the change, divided by the distance. Distance and change are positive aft. Throws a RangeError when the total weight isn't positive, the distance is zero, the change is the other way from the distance or farther than it, or a value isn't finite. */
export function findWeightToShift(
  distanceShifted: number,
  totalWeight: number,
  cgShift: number,
): number {
  assertPositive('Total weight', totalWeight);
  assertNonZero('Distance shifted', distanceShifted);
  assertCgShiftFits(cgShift, distanceShifted);
  return (totalWeight * cgShift) / distanceShifted;
}

/** Returns the distance to shift a weight to move the CG by a given change: the total weight times the change, divided by the weight shifted. Distance and change are positive aft. Throws a RangeError when the weight shifted isn't positive or is more than the total weight, the total weight isn't positive or a value isn't finite. */
export function findShiftDistance(
  weightShifted: number,
  totalWeight: number,
  cgShift: number,
): number {
  assertShiftedWeight(weightShifted, totalWeight);
  assertPositive('Weight shifted', weightShifted);
  assertFinite('CG shift', cgShift);
  return (totalWeight * cgShift) / weightShifted;
}

/** Returns the total weight at which shifting a weight over a distance moves the CG by a given change: the weight shifted times the distance, divided by the change. Distance and change are positive aft. Throws a RangeError when the weight shifted isn't positive, the distance or the change is zero, the change is the other way from the distance or farther than it, or a value isn't finite. */
export function findTotalWeightFromShift(
  weightShifted: number,
  distanceShifted: number,
  cgShift: number,
): number {
  assertPositive('Weight shifted', weightShifted);
  assertNonZero('Distance shifted', distanceShifted);
  assertNonZero('CG shift', cgShift);
  assertCgShiftFits(cgShift, distanceShifted);
  return (weightShifted * distanceShifted) / cgShift;
}

/** Returns a change in CG in percent MAC: the change times 100, divided by the MAC's length. Throws a RangeError when the change isn't finite. */
export function findPercentMacShift(
  cgShift: number,
  mac: MeanAerodynamicChord,
): number {
  assertFinite('CG shift', cgShift);
  return (cgShift * 100) / mac.length;
}

/** Returns the weight, moment and CG arm after a weight at an arm is added, or removed when the weight changed is negative. Throws a RangeError when the weight isn't positive, no weight is left after the change or a value isn't finite. */
export function findCgAfterWeightChange(
  weight: number,
  arm: number,
  weightChanged: number,
  armChanged: number,
): LoadingPhase {
  assertPositive('Weight', weight);
  assertFinite('Arm', arm);
  assertFinite('Weight changed', weightChanged);
  assertFinite('Arm changed', armChanged);

  const newWeight = weight + weightChanged;
  if (newWeight <= 0) {
    throw new RangeError(
      `Changing weight ${weight} by ${weightChanged} leaves ${newWeight}`,
    );
  }

  const moment = weight * arm + weightChanged * armChanged;
  return { weight: newWeight, moment, arm: moment / newWeight };
}

/** Returns the ballast weight that moves the CG to a desired arm, for a fixed desired arm: the weight times the distance from its CG to the desired arm, divided by the distance from the desired arm to the ballast's arm. Zero when the CG is at the desired arm. Throws a RangeError when the weight isn't positive, a value isn't finite, the ballast is at the desired arm, or the ballast is on the same side of the desired arm as the CG, where no weight moves it there. */
export function findBallastWeight(
  weight: number,
  arm: number,
  desiredArm: number,
  ballastArm: number,
): number {
  assertPositive('Weight', weight);
  assertFinite('Arm', arm);
  assertFinite('Desired arm', desiredArm);
  assertFinite('Ballast arm', ballastArm);
  if (ballastArm === desiredArm) {
    throw new RangeError(`Ballast arm ${ballastArm} is the desired arm`);
  }
  if (arm === desiredArm) {
    return 0;
  }
  if (Math.sign(desiredArm - arm) !== Math.sign(ballastArm - desiredArm)) {
    throw new RangeError(
      `Ballast at ${ballastArm} can't move the CG from ${arm} to ${desiredArm}`,
    );
  }
  return (weight * (desiredArm - arm)) / (ballastArm - desiredArm);
}

function assertShiftedWeight(weightShifted: number, totalWeight: number): void {
  assertAmount('Weight shifted', weightShifted);
  assertPositive('Total weight', totalWeight);
  if (weightShifted > totalWeight) {
    throw new RangeError(
      `Weight shifted ${weightShifted} is more than the total weight ${totalWeight}`,
    );
  }
}

function assertCgShiftFits(cgShift: number, distanceShifted: number): void {
  assertFinite('CG shift', cgShift);
  if (cgShift !== 0 && Math.sign(cgShift) !== Math.sign(distanceShifted)) {
    throw new RangeError(
      `CG shift ${cgShift} is the other way from distance shifted ${distanceShifted}`,
    );
  }
  if (Math.abs(cgShift) > Math.abs(distanceShifted)) {
    throw new RangeError(
      `CG shift ${cgShift} is farther than distance shifted ${distanceShifted}`,
    );
  }
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} ${value} is not more than zero`);
  }
}

function assertNonZero(name: string, value: number): void {
  assertFinite(name, value);
  if (value === 0) {
    throw new RangeError(`${name} is zero`);
  }
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} ${value} is not a finite number`);
  }
}
