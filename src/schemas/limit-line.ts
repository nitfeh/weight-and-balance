import { z } from 'zod';

/** A line of limit points: at least one, with no two at the same `key`. */
export function makeLimitLineSchema<
  Key extends string,
  Point extends z.ZodType<Record<Key, number>>,
>(point: Point, key: Key) {
  return z
    .array(point)
    .min(1)
    .refine(
      (points) =>
        new Set(
          points.map((limitPoint: Record<Key, number>) => limitPoint[key]),
        ).size === points.length,
    );
}
