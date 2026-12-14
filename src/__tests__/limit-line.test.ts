import { describe, expect, it } from 'vitest';

import { findLeastLimitLineValue, findLimitLineValue } from '@/limit-line.js';

// Ours: a line that rises, a line that falls, and one that dips between.
const rising = [
  { at: 141.4, value: 3210 },
  { at: 142.7, value: 3400 },
];
const falling = [
  { at: 146, value: 3400 },
  { at: 147.3, value: 3210 },
];
const dipping = [
  { at: 140, value: 3400 },
  { at: 142, value: 3200 },
  { at: 144, value: 3400 },
];

describe('findLeastLimitLineValue', () => {
  it('takes the forward end of a rising line', () => {
    expect(findLeastLimitLineValue(rising, 141.7, 142.7)).toBe(
      findLimitLineValue(rising, 141.7),
    );
  });

  it('takes the aft end of a falling line', () => {
    expect(findLeastLimitLineValue(falling, 146.5, 147)).toBe(
      findLimitLineValue(falling, 147),
    );
  });

  it('takes a point between the ends', () => {
    expect(findLeastLimitLineValue(dipping, 141, 143)).toBe(3200);
  });

  it('leaves out points outside the range', () => {
    expect(findLeastLimitLineValue(dipping, 142.5, 143)).toBe(
      findLimitLineValue(dipping, 142.5),
    );
  });

  it('holds the end values past the line', () => {
    expect(findLeastLimitLineValue(rising, 130, 135)).toBe(3210);
    expect(findLeastLimitLineValue(rising, 150, 160)).toBe(3400);
  });

  it('reads one point when the ends meet', () => {
    expect(findLeastLimitLineValue(rising, 142, 142)).toBe(
      findLimitLineValue(rising, 142),
    );
  });
});
