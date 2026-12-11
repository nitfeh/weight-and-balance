import { z } from 'zod';

/** A number by which a moment is divided: 1 for a full moment, or 100 or 1,000. */
export const reductionFactorSchema = z.literal([1, 100, 1000]);
export type ReductionFactor = z.infer<typeof reductionFactorSchema>;
