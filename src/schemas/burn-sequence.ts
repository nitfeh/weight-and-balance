import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** One step of a burn sequence: the tanks fuel is burned from together, in proportion to the fuel in each when the step starts, and the weight burned before the next step. With no weight, the step burns its tanks empty. */
export const burnStepSchema = z
  .strictObject({
    tankIds: z.array(z.string().min(1)).min(1),
    weight: weightSchema.optional(),
  })
  .refine(({ tankIds }) => new Set(tankIds).size === tankIds.length);
export type BurnStep = z.infer<typeof burnStepSchema>;

/** The order fuel is burned from the tanks, as steps. A tank may come back in a later step. */
export const burnSequenceSchema = z.array(burnStepSchema).min(1);
export type BurnSequence = z.infer<typeof burnSequenceSchema>;
