import type { CgLimitInterpolation } from '@/schemas/cg-envelope.js';

/** A point on a limit line: the limit's `value` at `at`. */
export interface LimitLinePoint {
  at: number;
  value: number;
}

/** Returns a limit line's value at a point, straight between neighbouring points in value, or in value times `at` when `interpolation` is `moment`. Before the first point and past the last, that point's value applies. */
export function findLimitLineValue(
  points: readonly LimitLinePoint[],
  at: number,
  interpolation: CgLimitInterpolation = 'arm',
): number {
  const sorted = [...points].sort((a, b) => a.at - b.at);
  let lower: LimitLinePoint | undefined;

  for (const upper of sorted) {
    if (at <= upper.at) {
      if (at === upper.at || lower === undefined) {
        return upper.value;
      }
      if (interpolation === 'moment') {
        const lowerMoment = lower.at * lower.value;
        const upperMoment = upper.at * upper.value;
        return (
          (lowerMoment +
            ((upperMoment - lowerMoment) * (at - lower.at)) /
              (upper.at - lower.at)) /
          at
        );
      }
      return (
        lower.value +
        ((upper.value - lower.value) * (at - lower.at)) / (upper.at - lower.at)
      );
    }
    lower = upper;
  }

  if (lower === undefined) {
    throw new RangeError('A limit line has no points');
  }
  return lower.value;
}

/** Returns the least value of a limit line straight in value between its points, from `from` to `to`: its value at either end, or at a point between them. */
export function findLeastLimitLineValue(
  points: readonly LimitLinePoint[],
  from: number,
  to: number,
): number {
  return Math.min(
    findLimitLineValue(points, from),
    findLimitLineValue(points, to),
    ...points
      .filter(({ at }) => at > from && at < to)
      .map(({ value }) => value),
  );
}
