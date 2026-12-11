import type {
  FuelMomentIndexTable,
  FuelMomentTable,
} from '@/schemas/fuel-moment-table.js';
import type { ReductionFactor } from '@/schemas/reduction-factor.js';

/** Returns a full moment divided by the reduction factor. Throws a RangeError when the moment isn't finite. */
export function findMomentIndex(
  moment: number,
  reductionFactor: ReductionFactor,
): number {
  assertFinite('Moment', moment);
  return moment / reductionFactor;
}

/** Returns the full moment of a moment index. Throws a RangeError when the index isn't finite. */
export function findMomentFromIndex(
  momentIndex: number,
  reductionFactor: ReductionFactor,
): number {
  assertFinite('Moment index', momentIndex);
  return momentIndex * reductionFactor;
}

/** Returns the arm of a weight and its moment index: the index times the reduction factor, divided by the weight. Throws a RangeError when the weight isn't positive or the index isn't finite. */
export function findArmFromMomentIndex(
  weight: number,
  momentIndex: number,
  reductionFactor: ReductionFactor,
): number {
  if (!Number.isFinite(weight) || weight <= 0) {
    throw new RangeError(`Weight ${weight} is not more than zero`);
  }
  return findMomentFromIndex(momentIndex, reductionFactor) / weight;
}

/** Returns a fuel moment table printed as moment indexes as a table of full moments, row for row. */
export function convertMomentIndexTable(
  table: FuelMomentIndexTable,
): FuelMomentTable {
  return table.rows.map(({ weight, moment }) => ({
    weight,
    moment: findMomentFromIndex(moment, table.reductionFactor),
  }));
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} ${value} is not a finite number`);
  }
}
