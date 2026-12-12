import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

/** An item that can be installed or removed. `inBasicEmptyWeight` says whether basic empty weight was found with it installed. `lateralArm` is from butt line zero, positive right. */
export const optionalEquipmentSchema = z.strictObject({
  id: z.string().min(1),
  weight: weightSchema,
  arm: z.number(),
  lateralArm: z.number().optional(),
  inBasicEmptyWeight: z.boolean(),
});
export type OptionalEquipment = z.infer<typeof optionalEquipmentSchema>;
