import { z } from 'zod';

/** How close to a limit a loading may come before it gets a caution, in the profile's units: `cgArm` for forward and aft CG limits, `lateralArm` for left and right lateral CG limits, `phaseWeight` for each phase's maximum weight, the minimum weight, each envelope's maximum weight and the maximum landing weight line, `stationWeight` for station maximums, seat minimums and combined limits, `floorLoad` for each load's floor load and each station's average floor load, in the profile's weight unit per its area unit. A threshold left out gives no cautions of its kind. */
export const cautionThresholdsSchema = z.strictObject({
  cgArm: z.number().nonnegative().optional(),
  lateralArm: z.number().nonnegative().optional(),
  phaseWeight: z.number().nonnegative().optional(),
  stationWeight: z.number().nonnegative().optional(),
  floorLoad: z.number().nonnegative().optional(),
});
export type CautionThresholds = z.infer<typeof cautionThresholdsSchema>;
