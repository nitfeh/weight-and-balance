import { z } from 'zod';

import { burnSequenceSchema } from '@/schemas/burn-sequence.js';
import { fuelLoadSchema } from '@/schemas/fuel-load.js';
import { loadSchema } from '@/schemas/load.js';

/** Everything on board for one flight: installed optional equipment, loads, fuel, the fuel used during start and taxi and en route, and a burn sequence that replaces the profile's for this flight. */
export const loadingSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  loads: z.array(loadSchema),
  fuelLoads: z.array(fuelLoadSchema),
  startAndTaxiFuel: z.number().nonnegative(),
  fuelBurned: z.number().nonnegative(),
  burnSequence: burnSequenceSchema.optional(),
});
export type Loading = z.infer<typeof loadingSchema>;
