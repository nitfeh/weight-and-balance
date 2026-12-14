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

/** Area units a profile can use for floor loading: the square of each length unit. */
export const areaUnitSchema = z.enum(['in2', 'ft2', 'm2', 'cm2', 'mm2']);
export type AreaUnit = z.infer<typeof areaUnitSchema>;

/** The weight, length and area units of a profile, as a target to convert it to. An area unit left out keeps the profile's. */
export const profileUnitsSchema = z.strictObject({
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
  areaUnit: areaUnitSchema.optional(),
});
export type ProfileUnits = z.infer<typeof profileUnitsSchema>;

/** The units of a floor load: weight per area. */
export const floorLoadUnitsSchema = z.strictObject({
  weightUnit: weightUnitSchema,
  areaUnit: areaUnitSchema,
});
export type FloorLoadUnits = z.infer<typeof floorLoadUnitsSchema>;
