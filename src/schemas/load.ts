import { z } from 'zod';

/** What a load is: a person, counted as an occupant, or an object. */
export const loadKindSchema = z.enum(['person', 'object']);
export type LoadKind = z.infer<typeof loadKindSchema>;

/** A person or object at a station. A weight of zero is allowed. `contactArea` is the floor area its weight bears on, in the profile's area unit. */
export const loadSchema = z.strictObject({
  stationId: z.string().min(1),
  kind: loadKindSchema,
  weight: z.number().nonnegative(),
  contactArea: z.number().positive().optional(),
});
export type Load = z.infer<typeof loadSchema>;
