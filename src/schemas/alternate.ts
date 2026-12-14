import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** A destination alternate: its alternate fuel, burned from a missed approach at the destination to landing there, and the aerodrome's maximum landing weight for this flight when the caller gives one, the lowest maximum that applies there. */
export const alternateSchema = z.strictObject({
  alternateFuel: z.number().nonnegative(),
  aerodromeMaxLandingWeight: weightSchema.optional(),
});
export type Alternate = z.infer<typeof alternateSchema>;
