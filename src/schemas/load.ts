import { z } from 'zod';

/** What a load is: a person, counted as an occupant, or an object. */
export const loadKindSchema = z.enum(['person', 'object']);
export type LoadKind = z.infer<typeof loadKindSchema>;

/** A person or object at a station. A weight of zero is allowed. */
export const loadSchema = z.strictObject({
  stationId: z.string().min(1),
  kind: loadKindSchema,
  weight: z.number().nonnegative(),
});
export type Load = z.infer<typeof loadSchema>;
