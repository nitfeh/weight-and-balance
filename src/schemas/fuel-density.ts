import { z } from 'zod';

import { volumeUnitSchema, weightUnitSchema } from '@/schemas/units.js';

/** A fuel density: the weight of one volume unit of fuel. */
export const fuelDensitySchema = z.strictObject({
  weight: z.number().positive(),
  weightUnit: weightUnitSchema,
  volumeUnit: volumeUnitSchema,
});
export type FuelDensity = z.infer<typeof fuelDensitySchema>;
