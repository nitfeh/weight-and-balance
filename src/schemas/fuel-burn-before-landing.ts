import { z } from 'zod';

import { envelopeCategorySchema } from '@/schemas/cg-envelope.js';

/** The envelope category whose maximum landing weight line readings apply. */
export const fuelBurnBeforeLandingOptionsSchema = z.strictObject({
  category: envelopeCategorySchema,
});
export type FuelBurnBeforeLandingOptions = z.infer<
  typeof fuelBurnBeforeLandingOptionsSchema
>;
