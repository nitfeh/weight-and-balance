import { describe, expect, it } from 'vitest';

import { type Station, stationSchema } from '@/weight-and-balance.js';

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
// MD 500 RFM, CSP-HE/HS-1: hook at 99.3 in (Table 9-3), rated 1,800 lb (p. 9-6).
const cargoHook: Station = {
  type: 'cargoHook',
  id: 'hook',
  arm: 99.3,
  lateralArm: 0,
  maxWeight: 1800,
};

describe('stationSchema', () => {
  it.each([
    ['a single seat', seat],
    ['a row of seats', seatRow],
    ['a cargo area', cargo],
    ['an aircraft item', aircraftItem],
    ['a cargo hook', cargoHook],
  ])('accepts %s', (_, station) => {
    expect(stationSchema.parse(station)).toEqual(station);
  });

  it('accepts a maximum floor load and a floor area on a cargo area', () => {
    // MD 500 RFM, CSP-HE/HS-1, p. 2-4: cargo deck 1,300 lb at 115 lb per square
    // foot. The floor area is ours.
    const deck = {
      ...cargo,
      maxWeight: 1300,
      maxFloorLoad: 115,
      floorArea: 14,
    };
    expect(stationSchema.parse(deck)).toEqual(deck);
  });

  it('accepts a station with no maximum weight', () => {
    const station = { type: 'cargo', id: 'baggage', arm: 95 };
    expect(stationSchema.safeParse(station).success).toBe(true);
  });

  it('accepts a negative arm', () => {
    expect(stationSchema.safeParse({ ...seat, arm: -14 }).success).toBe(true);
  });

  // FAA-H-8083-1B, Fig. 8-1 (p. 8-2): seats at (L-13.5) and (R+13.5).
  it.each([
    ['a single seat', { ...seat, lateralArm: -13.5 }],
    ['a row of seats', { ...seatRow, lateralArm: 0 }],
    ['a cargo area', { ...cargo, lateralArm: 13.5 }],
    ['an aircraft item', { ...aircraftItem, lateralArm: 0 }],
  ])('accepts a lateral arm on %s', (_, station) => {
    expect(stationSchema.parse(station)).toEqual(station);
  });

  it.each([
    ['a single seat', { ...seat, fixedWeight: 170 }],
    ['a cargo area', { ...cargo, fixedWeight: 25 }],
    ['an aircraft item', { ...aircraftItem, fixedWeight: 15 }],
  ])('accepts a fixed weight on %s', (_, station) => {
    expect(stationSchema.parse(station)).toEqual(station);
  });

  it.each([['oil'], ['unusableFuel']])(
    'accepts an aircraft item holding %s',
    (contents) => {
      const station = { ...aircraftItem, contents };
      expect(stationSchema.parse(station)).toEqual(station);
    },
  );

  it('accepts a fixed weight on a station with no maximum weight', () => {
    const station = {
      type: 'cargo',
      id: 'survival-kit',
      arm: 95,
      fixedWeight: 12,
    };
    expect(stationSchema.safeParse(station).success).toBe(true);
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
    ['a fixed weight on a row of seats', { ...seatRow, fixedWeight: 340 }],
    ['a zero fixed weight', { ...cargo, fixedWeight: 0 }],
    ['a negative fixed weight', { ...cargo, fixedWeight: -25 }],
    ['a fixed weight of NaN', { ...cargo, fixedWeight: Number.NaN }],
    ['unknown contents', { ...aircraftItem, contents: 'water' }],
    ['contents on a single seat', { ...seat, contents: 'oil' }],
    ['contents on a cargo area', { ...cargo, contents: 'unusableFuel' }],
    [
      'an infinite fixed weight',
      { ...cargo, fixedWeight: Number.POSITIVE_INFINITY },
    ],
    [
      'an infinite lateral arm',
      { ...seat, lateralArm: Number.NEGATIVE_INFINITY },
    ],
    ['a lateral arm as text', { ...seat, lateralArm: '13.5' }],
    [
      'a cargo hook with no rating',
      { type: 'cargoHook', id: 'hook', arm: 99.3 },
    ],
    ['a zero hook rating', { ...cargoHook, maxWeight: 0 }],
    ['a fixed weight on a cargo hook', { ...cargoHook, fixedWeight: 50 }],
    ['contents on a cargo hook', { ...cargoHook, contents: 'oil' }],
    ['a zero maximum floor load', { ...cargo, maxFloorLoad: 0 }],
    ['a negative floor area', { ...cargo, floorArea: -1 }],
    [
      'an infinite maximum floor load',
      { ...cargo, maxFloorLoad: Number.POSITIVE_INFINITY },
    ],
    ['a floor area of NaN', { ...cargo, floorArea: Number.NaN }],
    ['a maximum floor load on a seat', { ...seat, maxFloorLoad: 100 }],
    ['a floor area on a row of seats', { ...seatRow, floorArea: 10 }],
    [
      'a maximum floor load on an aircraft item',
      { ...aircraftItem, maxFloorLoad: 100 },
    ],
    [
      'a maximum floor load on a cargo hook',
      { ...cargoHook, maxFloorLoad: 100 },
    ],
  ])('rejects %s', (_, station) => {
    expect(stationSchema.safeParse(station).success).toBe(false);
  });
});

describe('stationSchema with a seat minimum', () => {
  // PIK-20 E Flight Manual §3.4 (p. I-10): pilot and parachute 55 to 110 kg.
  it('accepts a minimum weight on a single seat', () => {
    const pilot = { ...seat, minWeight: 55, maxWeight: 110 };
    expect(stationSchema.parse(pilot)).toEqual(pilot);
  });

  it.each([
    ['a row of seats', { ...seatRow, minWeight: 55 }],
    ['a cargo area', { ...cargo, minWeight: 55 }],
    ['an aircraft item', { ...aircraftItem, minWeight: 55 }],
    ['a cargo hook', { ...cargoHook, minWeight: 55 }],
    ['a seat with a zero minimum', { ...seat, minWeight: 0 }],
  ])('rejects a minimum weight on %s', (_, station) => {
    expect(stationSchema.safeParse(station).success).toBe(false);
  });
});
