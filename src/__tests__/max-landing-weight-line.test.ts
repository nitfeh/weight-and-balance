import { describe, expect, it } from 'vitest';

import { toMaxLandingWeightLinePoints } from '@/max-landing-weight-line.js';

describe('toMaxLandingWeightLinePoints', () => {
  it('reads each weight at its arm', () => {
    expect(
      toMaxLandingWeightLinePoints([
        { arm: 141.4, weight: 3210 },
        { arm: 142.7, weight: 3400 },
      ]),
    ).toEqual([
      { at: 141.4, value: 3210 },
      { at: 142.7, value: 3400 },
    ]);
  });
});
