import { z } from 'zod';

/** The broad kind of aircraft, as 14 CFR names the categories for airmen (14 CFR 61.5(b)(1)). Not an envelope's category. */
export const aircraftCategorySchema = z.enum([
  'airplane',
  'rotorcraft',
  'glider',
  'lighterThanAir',
  'poweredLift',
  'poweredParachute',
  'weightShiftControl',
]);
export type AircraftCategory = z.infer<typeof aircraftCategorySchema>;

/** The class of a lighter-than-air aircraft, as 14 CFR names the classes for airmen (14 CFR 61.5(b)(4)). */
export const lighterThanAirClassSchema = z.enum(['airship', 'balloon']);
export type LighterThanAirClass = z.infer<typeof lighterThanAirClassSchema>;
