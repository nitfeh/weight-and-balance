import { z } from 'zod';

/** Weight units a profile can use. */
export const weightUnitSchema = z.enum(['lb', 'kg']);
export type WeightUnit = z.infer<typeof weightUnitSchema>;

/** Length units a profile can use for arms. */
export const lengthUnitSchema = z.enum(['in', 'ft', 'm', 'cm', 'mm']);
export type LengthUnit = z.infer<typeof lengthUnitSchema>;

/** Volume units a fuel or oil density can use. */
export const volumeUnitSchema = z.enum(['usGallon', 'usQuart', 'liter']);
export type VolumeUnit = z.infer<typeof volumeUnitSchema>;

/** The weight and length units of a profile, as a target to convert it to. */
export const profileUnitsSchema = z.strictObject({
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
});
export type ProfileUnits = z.infer<typeof profileUnitsSchema>;
