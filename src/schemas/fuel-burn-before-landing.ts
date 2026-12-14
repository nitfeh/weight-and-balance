import { z } from 'zod';

import { envelopeCategorySchema } from '@/schemas/cg-envelope.js';

/** The envelope category whose maximum landing weight line readings apply, required on a profile with CG envelopes and left out on one with none. */
export const fuelBurnBeforeLandingOptionsSchema = z.strictObject({
  category: envelopeCategorySchema.optional(),
});
export type FuelBurnBeforeLandingOptions = z.infer<
  typeof fuelBurnBeforeLandingOptionsSchema
>;
