import { describe, expect, it } from 'vitest';

import {
  type MeanAerodynamicChord,
  meanAerodynamicChordSchema,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, p. 3-9: MAC from station 144 to 206.
const mac: MeanAerodynamicChord = { leadingEdgeArm: 144, length: 62 };

describe('meanAerodynamicChordSchema', () => {
  it('accepts a mean aerodynamic chord', () => {
    expect(meanAerodynamicChordSchema.parse(mac)).toEqual(mac);
  });

  it('accepts a leading edge forward of the datum', () => {
    // FAA-H-8083-1B, p. 9-8: LEMAC at index arm -30.87, MAC 141.5.
    const indexed = { leadingEdgeArm: -30.87, length: 141.5 };
    expect(meanAerodynamicChordSchema.parse(indexed)).toEqual(indexed);
  });

  it.each([
    ['a zero length', { length: 0 }],
    ['a negative length', { length: -62 }],
    ['an infinite length', { length: Number.POSITIVE_INFINITY }],
    ['a leading edge that is not a number', { leadingEdgeArm: '144' }],
    ['an unknown key', { trailingEdgeArm: 206 }],
  ])('rejects %s', (_, change) => {
    expect(
      meanAerodynamicChordSchema.safeParse({ ...mac, ...change }).success,
    ).toBe(false);
  });

  it('rejects a chord with no length', () => {
    expect(
      meanAerodynamicChordSchema.safeParse({ leadingEdgeArm: 144 }).success,
    ).toBe(false);
  });
});
