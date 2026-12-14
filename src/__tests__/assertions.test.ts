import { describe, expect, it } from 'vitest';

import {
  assertAmount,
  assertCategory,
  assertDensityFits,
} from '@/assertions.js';

describe('assertAmount', () => {
  it.each([0, 1, 22.5])('accepts %s', (amount) => {
    expect(() => {
      assertAmount('Volume', amount);
    }).not.toThrow();
  });

  it.each([
    ['negative', -1],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s amount, naming it', (_, amount) => {
    expect(() => {
      assertAmount('Weight', amount);
    }).toThrow(new RangeError(`Weight ${amount} is not zero or more`));
  });
});

describe('assertDensityFits', () => {
  it('accepts a density in the profile weight unit', () => {
    expect(() => {
      assertDensityFits(
        { weightUnit: 'lb' },
        { weightUnit: 'lb', volumeUnit: 'usGallon' },
      );
    }).not.toThrow();
  });

  it('refuses a density in another weight unit', () => {
    expect(() => {
      assertDensityFits(
        { weightUnit: 'kg' },
        { weightUnit: 'lb', volumeUnit: 'usQuart' },
      );
    }).toThrow(
      new RangeError(
        "Density is in lb per usQuart; the profile's weight unit is kg",
      ),
    );
  });
});

describe('assertCategory', () => {
  const profile = {
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 2550, arm: 35 }],
        aftLimits: [{ weight: 2550, arm: 47 }],
      },
    ],
  };

  it('accepts a category with an envelope', () => {
    expect(() => {
      assertCategory(profile, 'normal');
    }).not.toThrow();
  });

  it('refuses a category with none, naming it', () => {
    expect(() => {
      assertCategory(profile, 'utility');
    }).toThrow(new RangeError('No envelope in category "utility"'));
  });
});
