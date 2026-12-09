import { describe, expect, it } from 'vitest';
import { stationSchema, type Station } from '../../weight-and-balance.js';

const seat: Station = { type: 'seat', id: 'pilot', arm: 37, maxWeight: 300 };
const seatRow: Station = {
  type: 'seatRow',
  id: 'rear-seats',
  arm: 73,
  seats: 2,
  maxWeight: 400,
};
const cargo: Station = {
  type: 'cargo',
  id: 'baggage',
  arm: 95,
  maxWeight: 120,
};
const aircraftItem: Station = { type: 'aircraftItem', id: 'oil', arm: -14 };

describe('stationSchema', () => {
  it.each([
    ['a single seat', seat],
    ['a row of seats', seatRow],
    ['a cargo area', cargo],
    ['an aircraft item', aircraftItem],
  ])('accepts %s', (_, station) => {
    expect(stationSchema.parse(station)).toEqual(station);
  });

  it('accepts a station with no maximum weight', () => {
    const station = { type: 'cargo', id: 'baggage', arm: 95 };
    expect(stationSchema.safeParse(station).success).toBe(true);
  });

  it('accepts a negative arm', () => {
    expect(stationSchema.safeParse({ ...seat, arm: -14 }).success).toBe(true);
  });

  it.each([
    ['an unknown type', { ...seat, type: 'bunk' }],
    [
      'a misspelled key',
      { type: 'seat', id: 'pilot', arm: 37, maxWieght: 300 },
    ],
    ['a zero maximum weight', { ...cargo, maxWeight: 0 }],
    ['a negative maximum weight', { ...cargo, maxWeight: -120 }],
    ['an empty id', { ...seat, id: '' }],
    ['an infinite arm', { ...seat, arm: Number.POSITIVE_INFINITY }],
    ['a row of zero seats', { ...seatRow, seats: 0 }],
    ['a row of 2.5 seats', { ...seatRow, seats: 2.5 }],
    [
      'a row with no seat count',
      { type: 'seatRow', id: 'rear-seats', arm: 73 },
    ],
    ['a seat count on a single seat', { ...seat, seats: 1 }],
  ])('rejects %s', (_, station) => {
    expect(stationSchema.safeParse(station).success).toBe(false);
  });
});
