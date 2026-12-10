import { z } from 'zod';

import { volumeUnitSchema, weightUnitSchema } from '@/schemas/units.js';

/** An oil density: the weight of one volume unit of oil. */
export const oilDensitySchema = z.strictObject({
  weight: z.number().positive(),
  weightUnit: weightUnitSchema,
  volumeUnit: volumeUnitSchema,
});
export type OilDensity = z.infer<typeof oilDensitySchema>;
