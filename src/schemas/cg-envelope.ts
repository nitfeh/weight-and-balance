import { z } from 'zod';

import { makeLimitLineSchema } from '@/schemas/limit-line.js';
import { reductionFactorSchema } from '@/schemas/reduction-factor.js';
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

/** How a CG limit line runs between its points: straight in arm, or straight in moment. */
export const cgLimitInterpolationSchema = z.enum(['arm', 'moment']);
export type CgLimitInterpolation = z.infer<typeof cgLimitInterpolationSchema>;

/** A narrowing of CG limits by a full moment on each side, zero or more: at a weight, the forward limit moves aft by `forwardMoment` divided by the weight, and the aft limit moves forward by `aftMoment` divided by the weight. */
export const cgCurtailmentSchema = z.strictObject({
  forwardMoment: z.number().nonnegative(),
  aftMoment: z.number().nonnegative(),
});
export type CgCurtailment = z.infer<typeof cgCurtailmentSchema>;

/** CG limits for one category, as a forward and an aft line of points in any order, with a straight line between neighbouring points. The line is straight in arm, or in moment when `interpolation` is `moment`. A `curtailment` narrows both lines at every weight. */
export const cgEnvelopeSchema = z.strictObject({
  category: envelopeCategorySchema,
  forwardLimits: makeLimitLineSchema(cgLimitPointSchema, 'weight'),
  aftLimits: makeLimitLineSchema(cgLimitPointSchema, 'weight'),
  interpolation: cgLimitInterpolationSchema.optional(),
  curtailment: cgCurtailmentSchema.optional(),
});
export type CgEnvelope = z.infer<typeof cgEnvelopeSchema>;

/** A point on a CG limit line given as the limiting moment at a weight. */
export const momentLimitPointSchema = z.strictObject({
  weight: weightSchema,
  moment: z.number(),
});
export type MomentLimitPoint = z.infer<typeof momentLimitPointSchema>;

/** CG limits for one category given as weight against moment, with a straight line in moment between neighbouring points. `reductionFactor` is the number the moments are divided by; without it they are full moments. */
export const cgMomentLimitsSchema = z.strictObject({
  category: envelopeCategorySchema,
  forwardLimits: makeLimitLineSchema(momentLimitPointSchema, 'weight'),
  aftLimits: makeLimitLineSchema(momentLimitPointSchema, 'weight'),
  reductionFactor: reductionFactorSchema.optional(),
});
export type CgMomentLimits = z.infer<typeof cgMomentLimitsSchema>;

/** A point on a CG limit line given as the limiting CG in percent MAC at a weight. */
export const percentMacLimitPointSchema = z.strictObject({
  weight: weightSchema,
  percentMac: z.number(),
});
export type PercentMacLimitPoint = z.infer<typeof percentMacLimitPointSchema>;

/** CG limits for one category given in percent MAC, with a straight line between neighbouring points. */
export const cgPercentMacLimitsSchema = z.strictObject({
  category: envelopeCategorySchema,
  forwardLimits: makeLimitLineSchema(percentMacLimitPointSchema, 'weight'),
  aftLimits: makeLimitLineSchema(percentMacLimitPointSchema, 'weight'),
});
export type CgPercentMacLimits = z.infer<typeof cgPercentMacLimitsSchema>;
