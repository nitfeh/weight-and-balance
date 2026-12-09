import { z } from 'zod';

/** Weight units a profile can use. */
export const weightUnitSchema = z.enum(['lb', 'kg']);
export type WeightUnit = z.infer<typeof weightUnitSchema>;

/** Length units a profile can use for arms. */
export const lengthUnitSchema = z.enum(['in', 'ft', 'm', 'cm', 'mm']);
export type LengthUnit = z.infer<typeof lengthUnitSchema>;

const weightSchema = z.number().positive();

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
});
export type AircraftProfile = z.infer<typeof aircraftProfileSchema>;
