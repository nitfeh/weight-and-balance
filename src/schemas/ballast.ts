import { z } from 'zod';

import { adverseLoadingOptionsSchema } from '@/schemas/adverse-loading.js';
import { envelopeCategorySchema } from '@/schemas/cg-envelope.js';

/** Fuel kept in a tank as ballast for the whole flight, on top of the tank's fuel load: never burned, and counted in the zero fuel weight as unusable fuel is. */
export const ballastFuelSchema = z.strictObject({
  tankId: z.string().min(1),
  weight: z.number().nonnegative(),
});
export type BallastFuel = z.infer<typeof ballastFuelSchema>;

/** What temporary ballast must clear. `withinFlightLimits`: every error, and the CG path within limits from takeoff to the last landing, the farthest destination alternate's when the loading has alternates. `withinAllLimits`: every error and warning, and the whole CG path from the ramp to flight fuel exhausted. */
export const temporaryBallastGoalSchema = z.enum([
  'withinFlightLimits',
  'withinAllLimits',
]);
export type TemporaryBallastGoal = z.infer<typeof temporaryBallastGoalSchema>;

/** Permanent ballast to place at an arm, and on a profile with lateral data a lateral arm, for an empty weight with the given optional equipment installed, checked against one envelope category, with the assumptions of the adverse-loading check run after it. */
export const permanentBallastOptionsSchema = z.strictObject({
  installedEquipmentIds: z.array(z.string().min(1)),
  arm: z.number(),
  lateralArm: z.number().optional(),
  category: envelopeCategorySchema,
  adverseLoading: adverseLoadingOptionsSchema,
});
export type PermanentBallastOptions = z.infer<
  typeof permanentBallastOptionsSchema
>;
