import { z } from 'zod';

/** What keeps passengers to their zones: `count`, as many passengers in each zone as are loaded there, any of them; `passenger`, each passenger in the zone they are loaded in. */
export const zoneControlSchema = z.enum(['count', 'passenger']);
export type ZoneControl = z.infer<typeof zoneControlSchema>;

/** Where a loading's passengers may sit: `zones`, each a list of seat and seat row station ids; `zoneControl`, `count` when left out; and `fixedLoadIndexes`, person loads that stay in their seats, such as a pilot on a bench shared with a passenger. */
export const passengerDistributionSchema = z.strictObject({
  zones: z.array(z.array(z.string().min(1)).min(1)),
  zoneControl: zoneControlSchema.optional(),
  fixedLoadIndexes: z.array(z.number().int().nonnegative()).optional(),
});
export type PassengerDistribution = z.infer<typeof passengerDistributionSchema>;
