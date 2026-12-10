import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** A fuel tank at a fixed arm. `capacity` is all the fuel it holds; `unusableFuel` is the part of it already in basic empty weight. */
export const fuelTankSchema = z
  .strictObject({
    id: z.string().min(1),
    arm: z.number(),
    capacity: weightSchema,
    unusableFuel: z.number().nonnegative(),
  })
  .refine(({ capacity, unusableFuel }) => unusableFuel < capacity);
export type FuelTank = z.infer<typeof fuelTankSchema>;
