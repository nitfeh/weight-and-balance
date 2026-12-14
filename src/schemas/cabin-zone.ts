import { z } from 'zod';

/** A row of passenger seats at one arm. */
export const cabinRowSchema = z.strictObject({
  arm: z.number(),
  seats: z.number().int().positive(),
});
export type CabinRow = z.infer<typeof cabinRowSchema>;

/** Passenger rows taken together. `centroidArm` is the arm a loading schedule puts the zone's passengers at; without it, the zone's centroid is each row's seats times its arm, summed, divided by the zone's seats. */
export const cabinZoneSchema = z.strictObject({
  rows: z.array(cabinRowSchema).min(1),
  centroidArm: z.number().optional(),
});
export type CabinZone = z.infer<typeof cabinZoneSchema>;
