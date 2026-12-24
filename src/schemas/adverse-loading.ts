import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** How an adverse loading picks its items. `limitAtEssentialWeight` loads every item forward of the forward limit (or aft of the aft limit) at the essentials' weight. `everyCombination` finds, among every legal fill of the items, part fills and stations with no maximum weight included, the one nearest the limit or furthest past it. */
export const adverseLoadingRuleSchema = z.enum([
  'limitAtEssentialWeight',
  'everyCombination',
]);
export type AdverseLoadingRule = z.infer<typeof adverseLoadingRuleSchema>;

/** What an adverse-loading check assumes. Left out, `occupantWeight`, the minimum fuel and `rule` take the FAA defaults. `minimumFuel` and `metoHorsepower` are alternatives; give at most one. */
export const adverseLoadingOptionsSchema = z
  .strictObject({
    pilotStationId: z.string().min(1),
    occupantWeight: weightSchema.optional(),
    minimumFuel: z.number().nonnegative().optional(),
    metoHorsepower: z.number().positive().optional(),
    rule: adverseLoadingRuleSchema.optional(),
  })
  .refine(
    ({ minimumFuel, metoHorsepower }) =>
      minimumFuel === undefined || metoHorsepower === undefined,
  );
export type AdverseLoadingOptions = z.infer<typeof adverseLoadingOptionsSchema>;
