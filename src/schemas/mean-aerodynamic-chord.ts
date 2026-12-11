import { z } from 'zod';

/** A wing's mean aerodynamic chord: the arm of its leading edge (LEMAC) and its length, in the profile's length unit. */
export const meanAerodynamicChordSchema = z.strictObject({
  leadingEdgeArm: z.number(),
  length: z.number().positive(),
});
export type MeanAerodynamicChord = z.infer<typeof meanAerodynamicChordSchema>;
