import { z } from 'zod';

import { ballastFuelSchema } from '@/schemas/ballast.js';
import { burnSequenceSchema } from '@/schemas/burn-sequence.js';
import { fuelLoadSchema } from '@/schemas/fuel-load.js';
import { loadSchema } from '@/schemas/load.js';

/** Everything on board for one flight: installed optional equipment, loads, fuel, the fuel used during start and taxi and en route, a burn sequence that replaces the profile's for this flight, and fuel kept in the tanks as ballast. */
export const loadingSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  loads: z.array(loadSchema),
  fuelLoads: z.array(fuelLoadSchema),
  startAndTaxiFuel: z.number().nonnegative(),
  fuelBurned: z.number().nonnegative(),
  burnSequence: burnSequenceSchema.optional(),
  ballastFuel: z.array(ballastFuelSchema).optional(),
});
export type Loading = z.infer<typeof loadingSchema>;
