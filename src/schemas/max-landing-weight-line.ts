import { z } from 'zod';

import { makeLimitLineSchema } from '@/schemas/limit-line.js';
import { weightSchema } from '@/schemas/weight.js';

/** A point on a maximum landing weight line: the maximum landing weight at a CG arm. */
export const maxLandingWeightPointSchema = z.strictObject({
  arm: z.number(),
  weight: weightSchema,
});
export type MaxLandingWeightPoint = z.infer<typeof maxLandingWeightPointSchema>;

/** A maximum landing weight that depends on the CG, as a line of points in any order: at least two, with no two at the same arm, straight in arm between neighbouring points. Forward of the first point and aft of the last, that point's weight applies. */
export const maxLandingWeightLineSchema = makeLimitLineSchema(
  maxLandingWeightPointSchema,
  'arm',
).min(2);
export type MaxLandingWeightLine = z.infer<typeof maxLandingWeightLineSchema>;
