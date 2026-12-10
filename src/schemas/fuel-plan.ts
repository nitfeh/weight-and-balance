import { z } from 'zod';

const fuelAmountSchema = z.number().nonnegative();

/** A fuel plan in usable fuel: the start and taxi fuel and two of the takeoff, trip and reserve fuel. Takeoff fuel is trip fuel plus reserve fuel. */
export const fuelPlanSchema = z.union([
  z.strictObject({
    startAndTaxiFuel: fuelAmountSchema,
    takeoffFuel: fuelAmountSchema,
    tripFuel: fuelAmountSchema,
  }),
  z.strictObject({
    startAndTaxiFuel: fuelAmountSchema,
    takeoffFuel: fuelAmountSchema,
    reserveFuel: fuelAmountSchema,
  }),
  z.strictObject({
    startAndTaxiFuel: fuelAmountSchema,
    tripFuel: fuelAmountSchema,
    reserveFuel: fuelAmountSchema,
  }),
]);
export type FuelPlan = z.infer<typeof fuelPlanSchema>;
