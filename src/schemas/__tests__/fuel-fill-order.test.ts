import { describe, expect, it } from 'vitest';

import {
  fuelFillGroupSchema,
  fuelFillOrderSchema,
} from '@/weight-and-balance.js';

describe('fuelFillGroupSchema', () => {
  it.each([
    ['one tank', ['main']],
    ['tanks filled together', ['left', 'right']],
  ])('accepts %s', (_, group) => {
    expect(fuelFillGroupSchema.parse(group)).toEqual(group);
  });

  it.each([
    ['no tanks', []],
    ['a tank listed twice', ['left', 'left']],
    ['an empty tank id', ['']],
  ])('rejects %s', (_, group) => {
    expect(fuelFillGroupSchema.safeParse(group).success).toBe(false);
  });
});

describe('fuelFillOrderSchema', () => {
  it('accepts groups in order', () => {
    const fillOrder = [
      ['left', 'right'],
      ['leftTip', 'rightTip'],
    ];

    expect(fuelFillOrderSchema.parse(fillOrder)).toEqual(fillOrder);
  });

  it('rejects an order with no groups', () => {
    expect(fuelFillOrderSchema.safeParse([]).success).toBe(false);
  });

  it('rejects an order with an empty group', () => {
    expect(fuelFillOrderSchema.safeParse([['main'], []]).success).toBe(false);
  });
});
