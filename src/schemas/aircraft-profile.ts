import { z } from 'zod';

import { aircraftCategorySchema } from './aircraft-category.js';
import { cgEnvelopeSchema } from './cg-envelope.js';
import { combinedLimitSchema } from './combined-limit.js';
import { emptyWeightCgRangeSchema } from './empty-weight-cg-range.js';
import { fuelTankSchema } from './fuel-tank.js';
import { optionalEquipmentSchema } from './optional-equipment.js';
import { stationSchema } from './station.js';
import { lengthUnitSchema, weightUnitSchema } from './units.js';
import { weightSchema } from './weight.js';

/** Whether basic empty weight includes full oil or only undrainable oil. */
export const oilInEmptyWeightSchema = z.enum(['full', 'undrainable']);
export type OilInEmptyWeight = z.infer<typeof oilInEmptyWeightSchema>;

/** An aircraft's fixed data. Weight is what ICAO calls mass. Arms are positive aft of the datum. */
export const aircraftProfileSchema = z.strictObject({
  aircraftCategory: aircraftCategorySchema.optional(),
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
  basicEmptyWeight: weightSchema,
  basicEmptyArm: z.number(),
  emptyWeightCgRange: emptyWeightCgRangeSchema.optional(),
  oilInEmptyWeight: oilInEmptyWeightSchema.optional(),
  maxRampWeight: weightSchema,
  maxTakeoffWeight: weightSchema,
  maxLandingWeight: weightSchema,
  maxZeroFuelWeight: weightSchema.optional(),
  stations: z.array(stationSchema),
  fuelTanks: z.array(fuelTankSchema),
  cgEnvelopes: z.array(cgEnvelopeSchema).min(1),
  combinedLimits: z.array(combinedLimitSchema).optional(),
  optionalEquipment: z.array(optionalEquipmentSchema).optional(),
});
export type AircraftProfile = z.infer<typeof aircraftProfileSchema>;
