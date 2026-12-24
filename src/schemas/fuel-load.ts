import { z } from 'zod';

/** Whether a fuel weight is usable fuel only or all the fuel in the tank, unusable fuel included. */
export const fuelBasisSchema = z.enum(['usable', 'total']);
export type FuelBasis = z.infer<typeof fuelBasisSchema>;

/** Fuel in a tank. `basis` defaults to usable fuel. */
export const fuelLoadSchema = z.strictObject({
  tankId: z.string().min(1),
  weight: z.number().nonnegative(),
  basis: fuelBasisSchema.default('usable'),
});
export type FuelLoad = z.infer<typeof fuelLoadSchema>;
