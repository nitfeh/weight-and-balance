import { describe, expect, it } from 'vitest';

import {
  type CombinedLimit,
  combinedLimitSchema,
} from '../../weight-and-balance.js';

// FAA-H-8083-1B, Fig. 5-1: maximum baggage 160 lb across areas A and B.
const baggage: CombinedLimit = {
  id: 'baggage',
  stationIds: ['baggage-a', 'baggage-b'],
  maxWeight: 160,
};

describe('combinedLimitSchema', () => {
  it('accepts a limit across two stations', () => {
    expect(combinedLimitSchema.parse(baggage)).toEqual(baggage);
  });

  it('accepts a limit across three stations', () => {
    const limit = {
      ...baggage,
      stationIds: ['baggage-a', 'baggage-b', 'baggage-c'],
    };
    expect(combinedLimitSchema.parse(limit)).toEqual(limit);
  });

  it.each([
    ['one station', { ...baggage, stationIds: ['baggage-a'] }],
    ['no stations', { ...baggage, stationIds: [] }],
    [
      'a station listed twice',
      { ...baggage, stationIds: ['baggage-a', 'baggage-a'] },
    ],
    ['an empty id', { ...baggage, id: '' }],
    ['an empty station id', { ...baggage, stationIds: ['baggage-a', ''] }],
    ['a zero maximum weight', { ...baggage, maxWeight: 0 }],
    ['a negative maximum weight', { ...baggage, maxWeight: -160 }],
    ['a maximum weight of NaN', { ...baggage, maxWeight: Number.NaN }],
    [
      'a misspelled key',
      { id: 'baggage', stationIds: baggage.stationIds, maxWieght: 160 },
    ],
    [
      'a missing maximum weight',
      { id: 'baggage', stationIds: baggage.stationIds },
    ],
  ])('rejects %s', (_, limit) => {
    expect(combinedLimitSchema.safeParse(limit).success).toBe(false);
  });
});
