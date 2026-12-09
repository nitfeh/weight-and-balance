import { z } from 'zod';
import { stationSchema } from './station.js';
import { lengthUnitSchema, weightUnitSchema } from './units.js';
import { weightSchema } from './weight.js';

/** An aircraft's fixed data. Weight is what ICAO calls mass. Arms are positive aft of the datum. */
export const aircraftProfileSchema = z.strictObject({
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
  basicEmptyWeight: weightSchema,
  basicEmptyArm: z.number(),
  maxRampWeight: weightSchema,
  maxTakeoffWeight: weightSchema,
  maxLandingWeight: weightSchema,
  maxZeroFuelWeight: weightSchema.optional(),
  stations: z.array(stationSchema),
});
export type AircraftProfile = z.infer<typeof aircraftProfileSchema>;
