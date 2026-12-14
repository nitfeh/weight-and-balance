import { z } from 'zod';

import { envelopeCategorySchema } from '@/schemas/cg-envelope.js';
import { fuelPlanSchema } from '@/schemas/fuel-plan.js';
import { loadSchema } from '@/schemas/load.js';

/** A flight being planned: the optional equipment installed, its fuel plan, the envelope category it is flown in, and the loads it carries at aircraft items holding oil or unusable fuel. */
export const maximumPayloadOptionsSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  fuelPlan: fuelPlanSchema,
  category: envelopeCategorySchema,
  aircraftItemLoads: z.array(loadSchema).optional(),
});
export type MaximumPayloadOptions = z.infer<typeof maximumPayloadOptionsSchema>;

/** The envelope category a loading is flown in. */
export const remainingPayloadOptionsSchema = z.strictObject({
  category: envelopeCategorySchema,
});
export type RemainingPayloadOptions = z.infer<
  typeof remainingPayloadOptionsSchema
>;
