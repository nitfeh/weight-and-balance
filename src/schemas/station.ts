import { z } from 'zod';

import { weightSchema } from '@/schemas/weight.js';

const stationFields = {
  id: z.string().min(1),
  arm: z.number(),
  lateralArm: z.number().optional(),
  maxWeight: weightSchema.optional(),
};

/** A weight always on board at the station, added to basic operating weight. A station with one takes no load. */
const fixedWeightField = {
  fixedWeight: weightSchema.optional(),
};

/** A single seat. `minWeight` is the least weight of persons the seat may carry, each with what they wear, such as a parachute, and with its fixed weight. It applies whether or not the seat is occupied, so it belongs on a seat that always carries a person, such as the pilot's. */
export const seatStationSchema = z.strictObject({
  type: z.literal('seat'),
  ...stationFields,
  ...fixedWeightField,
  minWeight: weightSchema.optional(),
});
export type SeatStation = z.infer<typeof seatStationSchema>;

/** A row of seats at one arm. Its maximum weight is for the whole row. */
export const seatRowStationSchema = z.strictObject({
  type: z.literal('seatRow'),
  ...stationFields,
  seats: z.number().int().positive(),
});
export type SeatRowStation = z.infer<typeof seatRowStationSchema>;

/** A cargo or baggage area. `maxFloorLoad` is the most weight a load may put on each unit of floor area, in the profile's weight unit per its area unit; with it, `floorArea` is the area's floor, in the profile's area unit, which the station's whole weight may not load past `maxFloorLoad` on average. */
export const cargoStationSchema = z.strictObject({
  type: z.literal('cargo'),
  ...stationFields,
  ...fixedWeightField,
  maxFloorLoad: z.number().positive().optional(),
  floorArea: z.number().positive().optional(),
});
export type CargoStation = z.infer<typeof cargoStationSchema>;

/** What an aircraft item holds, when it holds oil or unusable fuel. */
export const stationContentsSchema = z.enum(['oil', 'unusableFuel']);
export type StationContents = z.infer<typeof stationContentsSchema>;

/** An item carried on the aircraft, such as oil or a survival kit. */
export const aircraftItemStationSchema = z.strictObject({
  type: z.literal('aircraftItem'),
  ...stationFields,
  ...fixedWeightField,
  contents: stationContentsSchema.optional(),
});
export type AircraftItemStation = z.infer<typeof aircraftItemStationSchema>;

/** A cargo hook carrying an external load. `maxWeight` is the hook's rating and is required. */
export const cargoHookStationSchema = z.strictObject({
  type: z.literal('cargoHook'),
  ...stationFields,
  maxWeight: weightSchema,
});
export type CargoHookStation = z.infer<typeof cargoHookStationSchema>;

/** A place a load goes, at an arm from the datum, positive aft, and on a profile with lateral data a lateral arm from butt line zero, positive right. */
export const stationSchema = z.discriminatedUnion('type', [
  seatStationSchema,
  seatRowStationSchema,
  cargoStationSchema,
  aircraftItemStationSchema,
  cargoHookStationSchema,
]);
export type Station = z.infer<typeof stationSchema>;
