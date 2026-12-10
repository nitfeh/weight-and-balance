import { z } from 'zod';

/** A group of tanks filled together, in proportion to each tank's usable capacity. */
export const fuelFillGroupSchema = z
  .array(z.string().min(1))
  .min(1)
  .refine((tankIds) => new Set(tankIds).size === tankIds.length);
export type FuelFillGroup = z.infer<typeof fuelFillGroupSchema>;

/** The order tanks are filled in, as groups: each group fills until full before the next. */
export const fuelFillOrderSchema = z.array(fuelFillGroupSchema).min(1);
export type FuelFillOrder = z.infer<typeof fuelFillOrderSchema>;
