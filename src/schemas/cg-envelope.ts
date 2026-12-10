import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** A point on a CG limit line: the limiting arm at a weight. */
export const cgLimitPointSchema = z.strictObject({
  weight: weightSchema,
  arm: z.number(),
});
export type CgLimitPoint = z.infer<typeof cgLimitPointSchema>;

/** The categories 14 CFR names. A profile may use any other name. */
export const standardEnvelopeCategorySchema = z.enum([
  'normal',
  'utility',
  'acrobatic',
]);
export type StandardEnvelopeCategory = z.infer<
  typeof standardEnvelopeCategorySchema
>;

/** The category an envelope applies to, such as `normal` or `utility`. */
export const envelopeCategorySchema = z.string().min(1);

const limitLineSchema = z
  .array(cgLimitPointSchema)
  .min(1)
  .refine(
    (points) =>
      new Set(points.map(({ weight }) => weight)).size === points.length,
  );

/** CG limits for one category, as a forward and an aft line of points in any order, with a straight line between neighbouring points. */
export const cgEnvelopeSchema = z.strictObject({
  category: envelopeCategorySchema,
  forwardLimits: limitLineSchema,
  aftLimits: limitLineSchema,
});
export type CgEnvelope = z.infer<typeof cgEnvelopeSchema>;
