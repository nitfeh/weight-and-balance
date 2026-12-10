import { z } from 'zod';

import { fuelLoadSchema } from '@/schemas/fuel-load.js';
import { loadSchema } from '@/schemas/load.js';

/** Everything on board for one flight: installed optional equipment, loads, fuel, and the fuel used during start and taxi and en route. */
export const loadingSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  loads: z.array(loadSchema),
  fuelLoads: z.array(fuelLoadSchema),
  startAndTaxiFuel: z.number().nonnegative(),
  fuelBurned: z.number().nonnegative(),
});
export type Loading = z.infer<typeof loadingSchema>;
