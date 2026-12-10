import { z } from 'zod';

/** The empty-weight CG range a type certificate data sheet may list: the forward and aft limits of the empty-weight CG. A profile without one has none, as a data sheet listing "None". */
export const emptyWeightCgRangeSchema = z
  .strictObject({
    forwardArm: z.number(),
    aftArm: z.number(),
  })
  .refine(({ forwardArm, aftArm }) => forwardArm <= aftArm);
export type EmptyWeightCgRange = z.infer<typeof emptyWeightCgRangeSchema>;
