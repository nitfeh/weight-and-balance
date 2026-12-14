import { z } from 'zod';

/** How far a CG path check goes. `toFuelExhausted` checks the path on past the last landing until no usable fuel is left, which holding and the reserve fuel can reach. */
export const cgPathOptionsSchema = z.strictObject({
  toFuelExhausted: z.boolean().optional(),
});
export type CgPathOptions = z.infer<typeof cgPathOptionsSchema>;
