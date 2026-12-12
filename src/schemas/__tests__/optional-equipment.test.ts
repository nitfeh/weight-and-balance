import { describe, expect, it } from 'vitest';

import {
  type OptionalEquipment,
  optionalEquipmentSchema,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, Fig. 7-4: an ELT at +135.0 in.
const elt: OptionalEquipment = {
  id: 'elt',
  weight: 3.2,
  arm: 135,
  inBasicEmptyWeight: true,
};

describe('optionalEquipmentSchema', () => {
  it('accepts an item in the basic empty weight', () => {
    expect(optionalEquipmentSchema.parse(elt)).toEqual(elt);
  });

  it('accepts an item not in the basic empty weight', () => {
    const item = { ...elt, inBasicEmptyWeight: false };
    expect(optionalEquipmentSchema.parse(item)).toEqual(item);
  });

  it('accepts a lateral arm', () => {
    const item = { ...elt, lateralArm: -10 };
    expect(optionalEquipmentSchema.parse(item)).toEqual(item);
  });

  it('accepts a negative arm', () => {
    expect(
      optionalEquipmentSchema.safeParse({ ...elt, arm: -14 }).success,
    ).toBe(true);
  });

  it.each([
    ['an empty id', { ...elt, id: '' }],
    ['a zero weight', { ...elt, weight: 0 }],
    ['a negative weight', { ...elt, weight: -3.2 }],
    ['a weight of NaN', { ...elt, weight: Number.NaN }],
    ['an infinite arm', { ...elt, arm: Number.POSITIVE_INFINITY }],
    [
      'an infinite lateral arm',
      { ...elt, lateralArm: Number.POSITIVE_INFINITY },
    ],
    ['a flag that is not a boolean', { ...elt, inBasicEmptyWeight: 'yes' }],
    ['a missing flag', { id: 'elt', weight: 3.2, arm: 135 }],
    [
      'a misspelled key',
      { id: 'elt', weight: 3.2, arm: 135, inBasicEmptyWieght: true },
    ],
  ])('rejects %s', (_, item) => {
    expect(optionalEquipmentSchema.safeParse(item).success).toBe(false);
  });
});
