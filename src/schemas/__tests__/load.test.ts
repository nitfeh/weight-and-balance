import { describe, expect, it } from 'vitest';

import { type Load, loadSchema } from '@/weight-and-balance.js';

const pilot: Load = { stationId: 'pilot', kind: 'person', weight: 170 };

describe('loadSchema', () => {
  it('accepts a person', () => {
    expect(loadSchema.parse(pilot)).toEqual(pilot);
  });

  it('accepts an object', () => {
    const bag: Load = { stationId: 'baggage-a', kind: 'object', weight: 40 };
    expect(loadSchema.parse(bag)).toEqual(bag);
  });

  it('accepts a contact area', () => {
    const pallet = {
      stationId: 'hold',
      kind: 'object',
      weight: 857.5,
      contactArea: 11.28,
    };
    expect(loadSchema.parse(pallet)).toEqual(pallet);
  });

  it('accepts a zero weight and keeps it', () => {
    const empty = { ...pilot, weight: 0 };
    expect(loadSchema.parse(empty)).toEqual(empty);
  });

  it.each([
    ['a negative weight', { ...pilot, weight: -10 }],
    ['a weight of NaN', { ...pilot, weight: Number.NaN }],
    ['an infinite weight', { ...pilot, weight: Number.POSITIVE_INFINITY }],
    ['an empty station id', { ...pilot, stationId: '' }],
    ['an unknown kind', { ...pilot, kind: 'animal' }],
    ['a missing kind', { stationId: 'pilot', weight: 170 }],
    ['a misspelled key', { stationId: 'pilot', kind: 'person', wieght: 170 }],
    ['a zero contact area', { ...pilot, contactArea: 0 }],
    ['a negative contact area', { ...pilot, contactArea: -1 }],
    ['a contact area of NaN', { ...pilot, contactArea: Number.NaN }],
    [
      'an infinite contact area',
      { ...pilot, contactArea: Number.POSITIVE_INFINITY },
    ],
  ])('rejects %s', (_, load) => {
    expect(loadSchema.safeParse(load).success).toBe(false);
  });
});
