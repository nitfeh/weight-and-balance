import { z } from 'zod';

import {
  cgLimitInterpolationSchema,
  envelopeCategorySchema,
} from '@/schemas/cg-envelope.js';
import { makeLimitLineSchema } from '@/schemas/limit-line.js';
import { reductionFactorSchema } from '@/schemas/reduction-factor.js';
import { weightSchema } from '@/schemas/weight.js';

/** A point on a lateral limit line: the limiting lateral arm at a weight, positive right of butt line zero. */
export const lateralLimitPointSchema = z.strictObject({
  weight: weightSchema,
  lateralArm: z.number(),
});
export type LateralLimitPoint = z.infer<typeof lateralLimitPointSchema>;

/** Lateral CG limits for one category, as a left and a right line of points in any order, with a straight line between neighbouring points. The line is straight in lateral arm, or in lateral moment when `interpolation` is `moment`. */
export const lateralEnvelopeSchema = z.strictObject({
  category: envelopeCategorySchema,
  leftLimits: makeLimitLineSchema(lateralLimitPointSchema, 'weight'),
  rightLimits: makeLimitLineSchema(lateralLimitPointSchema, 'weight'),
  interpolation: cgLimitInterpolationSchema.optional(),
});
export type LateralEnvelope = z.infer<typeof lateralEnvelopeSchema>;

/** A point on a lateral limit line given as the limiting lateral moment at a weight. */
export const lateralMomentLimitPointSchema = z.strictObject({
  weight: weightSchema,
  lateralMoment: z.number(),
});
export type LateralMomentLimitPoint = z.infer<
  typeof lateralMomentLimitPointSchema
>;

/** Lateral CG limits for one category given as weight against lateral moment, with a straight line in lateral moment between neighbouring points. `reductionFactor` is the number the moments are divided by; without it they are full moments. */
export const lateralMomentLimitsSchema = z.strictObject({
  category: envelopeCategorySchema,
  leftLimits: makeLimitLineSchema(lateralMomentLimitPointSchema, 'weight'),
  rightLimits: makeLimitLineSchema(lateralMomentLimitPointSchema, 'weight'),
  reductionFactor: reductionFactorSchema.optional(),
});
export type LateralMomentLimits = z.infer<typeof lateralMomentLimitsSchema>;

/** A point on a lateral limit line within a weight band: the limiting lateral arm at a longitudinal CG arm. */
export const lateralArmLimitPointSchema = z.strictObject({
  arm: z.number(),
  lateralArm: z.number(),
});
export type LateralArmLimitPoint = z.infer<typeof lateralArmLimitPointSchema>;

/** The lateral CG limits for the weights up to `maxWeight` and above the next lower band's, as a left and a right line over the longitudinal CG arm, with a straight line between neighbouring points. Past a line's first or last point, that point's lateral arm applies; a line of one point holds at every arm. */
export const lateralWeightBandSchema = z.strictObject({
  maxWeight: weightSchema,
  leftLimits: makeLimitLineSchema(lateralArmLimitPointSchema, 'arm'),
  rightLimits: makeLimitLineSchema(lateralArmLimitPointSchema, 'arm'),
});
export type LateralWeightBand = z.infer<typeof lateralWeightBandSchema>;

/** Lateral CG limits for one category in weight bands, in any order, where the limits may change with the longitudinal CG arm. */
export const lateralBandEnvelopeSchema = z.strictObject({
  category: envelopeCategorySchema,
  bands: z
    .array(lateralWeightBandSchema)
    .min(1)
    .refine(
      (bands) =>
        new Set(bands.map(({ maxWeight }) => maxWeight)).size === bands.length,
    ),
});
export type LateralBandEnvelope = z.infer<typeof lateralBandEnvelopeSchema>;

/** A profile's lateral CG limits for one category: lines by weight, or weight bands. */
export const anyLateralEnvelopeSchema = z.union([
  lateralEnvelopeSchema,
  lateralBandEnvelopeSchema,
]);
export type AnyLateralEnvelope = z.infer<typeof anyLateralEnvelopeSchema>;
