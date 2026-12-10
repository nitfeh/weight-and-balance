import { z } from 'zod';

import { fuelMomentTableSchema } from '@/schemas/fuel-moment-table.js';
import { weightSchema } from '@/schemas/weight.js';

const fuelTankFields = {
  id: z.string().min(1),
  capacity: weightSchema,
  unusableFuel: z.number().nonnegative(),
};

/** A fuel tank whose fuel sits at one arm. */
export const fixedArmFuelTankSchema = z.strictObject({
  ...fuelTankFields,
  arm: z.number(),
});
export type FixedArmFuelTank = z.infer<typeof fixedArmFuelTankSchema>;

/** A fuel tank whose fuel moment comes from a moment table of usable fuel. */
export const variableArmFuelTankSchema = z.strictObject({
  ...fuelTankFields,
  momentTable: fuelMomentTableSchema,
});
export type VariableArmFuelTank = z.infer<typeof variableArmFuelTankSchema>;

/** A fuel tank with a fixed arm or a moment table. `capacity` is all the fuel it holds; `unusableFuel` is the part of it already in basic empty weight. */
export const fuelTankSchema = z
  .union([fixedArmFuelTankSchema, variableArmFuelTankSchema])
  .refine(({ capacity, unusableFuel }) => unusableFuel < capacity);
export type FuelTank = z.infer<typeof fuelTankSchema>;
