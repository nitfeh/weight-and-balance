import { describe, expect, it } from 'vitest';

import {
  type PassengerDistribution,
  passengerDistributionSchema,
} from '@/weight-and-balance.js';

const cabin: PassengerDistribution = {
  zones: [['row-1', 'row-2'], ['row-3']],
  zoneControl: 'passenger',
  fixedLoadIndexes: [0],
};

describe('passengerDistributionSchema', () => {
  it('accepts zones with a zone control and fixed loads', () => {
    expect(passengerDistributionSchema.parse(cabin)).toEqual(cabin);
  });

  it('accepts zones alone, and no zones', () => {
    expect(passengerDistributionSchema.parse({ zones: [['row-1']] })).toEqual({
      zones: [['row-1']],
    });
    expect(passengerDistributionSchema.parse({ zones: [] })).toEqual({
      zones: [],
    });
  });

  it.each([
    ['an empty zone', { zones: [[]] }],
    ['an empty station id', { zones: [['']] }],
    ['an unknown zone control', { ...cabin, zoneControl: 'seat' }],
    ['a negative fixed load index', { ...cabin, fixedLoadIndexes: [-1] }],
    ['a fractional fixed load index', { ...cabin, fixedLoadIndexes: [0.5] }],
    ['a misspelled key', { zone: [['row-1']] }],
  ])('rejects %s', (_, distribution) => {
    expect(passengerDistributionSchema.safeParse(distribution).success).toBe(
      false,
    );
  });
});
