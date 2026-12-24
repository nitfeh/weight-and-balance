import { z } from 'zod';

import {
  aircraftCategorySchema,
  lighterThanAirClassSchema,
} from '@/schemas/aircraft-category.js';
import { burnSequenceSchema } from '@/schemas/burn-sequence.js';
import { cgEnvelopeSchema } from '@/schemas/cg-envelope.js';
import { combinedLimitSchema } from '@/schemas/combined-limit.js';
import { emptyWeightCgRangeSchema } from '@/schemas/empty-weight-cg-range.js';
import { fuelTankSchema } from '@/schemas/fuel-tank.js';
import { anyLateralEnvelopeSchema } from '@/schemas/lateral-envelope.js';
import { maxLandingWeightLineSchema } from '@/schemas/max-landing-weight-line.js';
import { meanAerodynamicChordSchema } from '@/schemas/mean-aerodynamic-chord.js';
import { optionalEquipmentSchema } from '@/schemas/optional-equipment.js';
import { stationSchema } from '@/schemas/station.js';
import {
  areaUnitSchema,
  lengthUnitSchema,
  weightUnitSchema,
} from '@/schemas/units.js';
import { weightSchema } from '@/schemas/weight.js';

/** Whether basic empty weight includes full oil or only undrainable oil. */
export const oilInEmptyWeightSchema = z.enum(['full', 'undrainable']);
export type OilInEmptyWeight = z.infer<typeof oilInEmptyWeightSchema>;

/** An aircraft's fixed data. Weight is what ICAO calls mass. Arms are positive aft of the datum. `lighterThanAirClass` is a lighter-than-air aircraft's class. An empty `cgEnvelopes` means the profile gives no CG range, which only a weight-shift-control aircraft, a powered parachute or a balloon may have; on any other aircraft it is a profile problem, and the functions that judge a loading throw. `basicEmptyLateralArm` is the basic empty weight's lateral arm, positive right of butt line zero; with it the profile has lateral data, and every station, fuel tank and optional equipment item needs a `lateralArm`. `lateralEnvelopes` are the lateral CG limits, each named by the category of a CG envelope. `gearRetractionMomentChange` is the full moment the landing gear adds when it retracts, positive aft. `maxExternalLoadGrossWeight` is the maximum weight with a load on a cargo hook; with it, the other maximums apply to the weight less the hook loads. `maxLandingWeightLine` is a maximum landing weight that depends on the CG, which applies with `maxLandingWeight`. `minWeight` is the minimum weight, the lowest weight the aircraft may fly at, checked against zero fuel weight less the hook loads. `isCgLimitedAtZeroFuel` says the aircraft's handbook requires the CG within limits with no fuel, as the R22's and R44's do; with it, a CG or lateral CG out of limits at zero fuel is an error, and without it a warning. `areaUnit` is the unit of floor areas, and of the area in floor loads. */
export const aircraftProfileSchema = z.strictObject({
  aircraftCategory: aircraftCategorySchema.optional(),
  lighterThanAirClass: lighterThanAirClassSchema.optional(),
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
  areaUnit: areaUnitSchema.optional(),
  basicEmptyWeight: weightSchema,
  basicEmptyArm: z.number(),
  basicEmptyLateralArm: z.number().optional(),
  emptyWeightCgRange: emptyWeightCgRangeSchema.optional(),
  oilInEmptyWeight: oilInEmptyWeightSchema.optional(),
  maxRampWeight: weightSchema,
  maxTakeoffWeight: weightSchema,
  maxLandingWeight: weightSchema,
  maxLandingWeightLine: maxLandingWeightLineSchema.optional(),
  maxZeroFuelWeight: weightSchema.optional(),
  maxExternalLoadGrossWeight: weightSchema.optional(),
  minWeight: weightSchema.optional(),
  isCgLimitedAtZeroFuel: z.boolean().optional(),
  stations: z.array(stationSchema),
  fuelTanks: z.array(fuelTankSchema),
  burnSequence: burnSequenceSchema.optional(),
  cgEnvelopes: z.array(cgEnvelopeSchema),
  lateralEnvelopes: z.array(anyLateralEnvelopeSchema).optional(),
  meanAerodynamicChord: meanAerodynamicChordSchema.optional(),
  gearRetractionMomentChange: z.number().optional(),
  combinedLimits: z.array(combinedLimitSchema).optional(),
  optionalEquipment: z.array(optionalEquipmentSchema).optional(),
});
export type AircraftProfile = z.infer<typeof aircraftProfileSchema>;
