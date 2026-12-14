import { describe, expect, it } from 'vitest';

import { cgPathOptionsSchema } from '@/weight-and-balance.js';

describe('cgPathOptionsSchema', () => {
  it.each([
    ['no options', {}],
    ['to fuel exhausted', { toFuelExhausted: true }],
    ['to the last landing', { toFuelExhausted: false }],
  ])('accepts %s', (_, value) => {
    expect(cgPathOptionsSchema.parse(value)).toEqual(value);
  });

  it.each([
    ['a string', { toFuelExhausted: 'yes' }],
    ['a misspelled key', { toFuelExhaused: true }],
  ])('rejects %s', (_, value) => {
    expect(cgPathOptionsSchema.safeParse(value).success).toBe(false);
  });
});
