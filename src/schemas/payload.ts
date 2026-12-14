import { z } from 'zod';

import { alternateSchema } from '@/schemas/alternate.js';
import { envelopeCategorySchema } from '@/schemas/cg-envelope.js';
import { fuelPlanSchema } from '@/schemas/fuel-plan.js';
import { loadSchema } from '@/schemas/load.js';
import { weightSchema } from '@/schemas/weight.js';

/** A flight being planned: the optional equipment installed, its fuel plan, the envelope category it is flown in, required on a profile with CG envelopes and left out on one with none, the loads it carries at aircraft items holding oil or unusable fuel, the departure's and the destination's maximum takeoff and landing weight for this flight, and the destination alternates. */
export const maximumPayloadOptionsSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  fuelPlan: fuelPlanSchema,
  category: envelopeCategorySchema.optional(),
  aircraftItemLoads: z.array(loadSchema).optional(),
  aerodromeMaxTakeoffWeight: weightSchema.optional(),
  aerodromeMaxLandingWeight: weightSchema.optional(),
  alternates: z.array(alternateSchema).optional(),
});
export type MaximumPayloadOptions = z.infer<typeof maximumPayloadOptionsSchema>;

/** The envelope category a loading is flown in, required on a profile with CG envelopes and left out on one with none. */
export const remainingPayloadOptionsSchema = z.strictObject({
  category: envelopeCategorySchema.optional(),
});
export type RemainingPayloadOptions = z.infer<
  typeof remainingPayloadOptionsSchema
>;
