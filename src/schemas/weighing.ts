import { z } from 'zod';

import { lengthUnitSchema, weightUnitSchema } from '@/schemas/units.js';

/** A point the aircraft's weight rested on when weighed, such as a wheel on a scale or a jack pad on a load cell: what the scale read there, the tare in that reading, and the point's arm and lateral arm. A negative tare is a scale's zero offset. An aircraft already weighed can be given as one point: its weight as weighed at its CG, with no tare. */
export const weighingPointSchema = z.strictObject({
  scaleReading: z.number().nonnegative(),
  tare: z.number().optional(),
  arm: z.number(),
  lateralArm: z.number().optional(),
});
export type WeighingPoint = z.infer<typeof weighingPointSchema>;

/** An item added to the aircraft as weighed, with a positive weight, or removed from it, with a negative weight, at its arm. */
export const weighingCorrectionAtArmSchema = z.strictObject({
  weight: z.number(),
  arm: z.number(),
  lateralArm: z.number().optional(),
});
export type WeighingCorrectionAtArm = z.infer<
  typeof weighingCorrectionAtArmSchema
>;

/** An item added to the aircraft as weighed, with a positive weight, or removed from it, with a negative weight, by its moment, such as fuel from a tank's moment table. The moment has the sign of the change: an item removed aft of the datum has a negative moment. */
export const weighingCorrectionByMomentSchema = z.strictObject({
  weight: z.number(),
  moment: z.number(),
  lateralArm: z.number().optional(),
});
export type WeighingCorrectionByMoment = z.infer<
  typeof weighingCorrectionByMomentSchema
>;

/** A correction from the aircraft as weighed toward its empty weight, at an arm or by a moment. */
export const weighingCorrectionSchema = z.union([
  weighingCorrectionAtArmSchema,
  weighingCorrectionByMomentSchema,
]);
export type WeighingCorrection = z.infer<typeof weighingCorrectionSchema>;

/** A weighing: its units, the points the aircraft rested on, and the corrections from the aircraft as weighed to its empty weight. Arms are positive aft of the datum and lateral arms positive right of butt line zero, measured with the aircraft level. With a lateral arm on any point or correction, every one needs one. A weighing can stand in for a profile where only `weightUnit` is read, as in findOilWeight and findFuelWeight, whose messages then name the profile's weight unit. */
export const weighingSchema = z.strictObject({
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
  points: z.array(weighingPointSchema).min(1),
  corrections: z.array(weighingCorrectionSchema),
});
export type Weighing = z.infer<typeof weighingSchema>;

/** Whether an airplane's weighing point other than the main wheels is a nosewheel or a tailwheel. */
export const landingGearTypeSchema = z.enum(['nosewheel', 'tailwheel']);
export type LandingGearType = z.infer<typeof landingGearTypeSchema>;

/** The measurements that place a nosewheel or tailwheel airplane's weighing points: `mainWheelArm`, the main-wheel weighing points' arm, negative when the datum is aft of them, and `mainToNoseOrTailDistance`, the horizontal distance from them to the nose or tail weighing point. */
export const gearMeasurementsSchema = z.strictObject({
  landingGearType: landingGearTypeSchema,
  mainWheelArm: z.number(),
  mainToNoseOrTailDistance: z.number().positive(),
});
export type GearMeasurements = z.infer<typeof gearMeasurementsSchema>;
