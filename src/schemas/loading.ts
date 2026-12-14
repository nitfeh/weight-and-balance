import { z } from 'zod';

import { alternateSchema } from '@/schemas/alternate.js';
import { ballastFuelSchema } from '@/schemas/ballast.js';
import { burnSequenceSchema } from '@/schemas/burn-sequence.js';
import { fuelLoadSchema } from '@/schemas/fuel-load.js';
import { loadSchema } from '@/schemas/load.js';
import { weightSchema } from '@/schemas/weight.js';

/** Everything on board for one flight: installed optional equipment, loads, fuel, the fuel used during start and taxi and en route, a burn sequence that replaces the profile's for this flight, and fuel kept in the tanks as ballast. For the aerodromes: the departure's and the destination's maximum takeoff and landing weight for this flight when the caller gives them, each the lowest maximum that applies there, and the destination alternates. */
export const loadingSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  loads: z.array(loadSchema),
  fuelLoads: z.array(fuelLoadSchema),
  startAndTaxiFuel: z.number().nonnegative(),
  fuelBurned: z.number().nonnegative(),
  burnSequence: burnSequenceSchema.optional(),
  ballastFuel: z.array(ballastFuelSchema).optional(),
  aerodromeMaxTakeoffWeight: weightSchema.optional(),
  aerodromeMaxLandingWeight: weightSchema.optional(),
  alternates: z.array(alternateSchema).optional(),
});
export type Loading = z.infer<typeof loadingSchema>;
