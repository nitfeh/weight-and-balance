import { z } from 'zod';

import { reductionFactorSchema } from '@/schemas/reduction-factor.js';

/** A row of a fuel moment table: the full moment of a usable fuel weight. */
export const fuelMomentRowSchema = z.strictObject({
  weight: z.number().nonnegative(),
  moment: z.number(),
});
export type FuelMomentRow = z.infer<typeof fuelMomentRowSchema>;

/** A tank's moment for each usable fuel weight, as rows in any order, with a straight line between neighbouring rows. No weight is given twice, and a row at zero weight has zero moment. */
export const fuelMomentTableSchema = z
  .array(fuelMomentRowSchema)
  .min(2)
  .refine(
    (rows) => new Set(rows.map(({ weight }) => weight)).size === rows.length,
  )
  .refine((rows) =>
    rows.every(({ weight, moment }) => weight !== 0 || moment === 0),
  );
export type FuelMomentTable = z.infer<typeof fuelMomentTableSchema>;

/** A fuel moment table printed as moment indexes: each row's moment is divided by `reductionFactor`. */
export const fuelMomentIndexTableSchema = z.strictObject({
  reductionFactor: reductionFactorSchema,
  rows: fuelMomentTableSchema,
});
export type FuelMomentIndexTable = z.infer<typeof fuelMomentIndexTableSchema>;
