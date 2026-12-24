import { describe, expect, it } from 'vitest';

import { findQuadraticRoots } from '@/quadratic.js';

describe('findQuadraticRoots', () => {
  it('solves the straight line when a is zero', () => {
    // 2 t − 4 = 0.
    expect(findQuadraticRoots(0, 2, -4)).toEqual([2]);
  });

  it('returns no root when a and b are zero', () => {
    expect(findQuadraticRoots(0, 0, 5)).toEqual([]);
  });

  it('returns both roots', () => {
    // t² − 3 t + 2 = (t − 1)(t − 2).
    expect(findQuadraticRoots(1, -3, 2).sort((x, y) => x - y)).toEqual([1, 2]);
  });

  it('returns both roots when b is zero', () => {
    // 2 t² − 8 = 2 (t + 2)(t − 2).
    const roots = findQuadraticRoots(2, 0, -8).sort((x, y) => x - y);

    expect(roots).toEqual([-2, 2]);
  });

  it('returns a double root twice', () => {
    // t² − 2 t + 1 = (t − 1)².
    expect(findQuadraticRoots(1, -2, 1)).toEqual([1, 1]);
  });

  it('returns zero once when b and c are zero', () => {
    expect(findQuadraticRoots(1, 0, 0)).toEqual([0]);
  });

  it('returns no root when there is no real root', () => {
    // t² + 1 = 0.
    expect(findQuadraticRoots(1, 0, 1)).toEqual([]);
  });

  it('keeps the small root precise when b is much larger than a and c', () => {
    // t² − 10⁸ t + 1 = 0 has roots near 10⁸ and 10⁻⁸; the textbook formula
    // gives the small one as 7.45e-9, off by a quarter.
    const [large, small] = findQuadraticRoots(1, -1e8, 1).sort((x, y) => y - x);

    expect(large).toBeCloseTo(1e8, 6);
    expect(Math.abs((small ?? 0) - 1e-8) / 1e-8).toBeLessThan(1e-12);
  });
});
