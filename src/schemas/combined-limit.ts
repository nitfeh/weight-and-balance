import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** A maximum weight shared by several stations, such as two baggage areas with one limit between them. */
export const combinedLimitSchema = z
  .strictObject({
    id: z.string().min(1),
    stationIds: z.array(z.string().min(1)).min(2),
    maxWeight: weightSchema,
  })
  .refine(({ stationIds }) => new Set(stationIds).size === stationIds.length);
export type CombinedLimit = z.infer<typeof combinedLimitSchema>;
