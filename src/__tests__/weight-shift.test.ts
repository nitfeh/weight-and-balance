import { describe, expect, it } from 'vitest';

import {
  type MeanAerodynamicChord,
  findArmFromMomentIndex,
  findArmFromPercentMac,
  findBallastWeight,
  findCgAfterWeightChange,
  findCgShift,
  findPercentMac,
  findPercentMacShift,
  findShiftDistance,
  findTotalWeightFromShift,
  findWeightToShift,
} from '@/weight-and-balance.js';

// FAA-H-8083-1B, pp. 9-6 and 9-8: the cargo examples' LEMAC and MAC.
const p96: MeanAerodynamicChord = { leadingEdgeArm: 549.13, length: 141.5 };

describe('findCgShift', () => {
  it('moves p. 2-5’s lever CG 22 in forward, from +72 to +50', () => {
    // Weight B, 200 lb, from +80 to +25 on Fig. 2-11's 500 lb lever.
    expect(findCgShift(200, 25 - 80, 500)).toBe(-22);
    expect(72 + findCgShift(200, 25 - 80, 500)).toBe(50);
  });

  it('finds p. 10-6’s 1.36 in forward for 50 lb from 246 to 118', () => {
    expect(findCgShift(50, 118 - 246, 4709)).toBeCloseTo(-1.3591, 4);
  });

  it('finds Fig. 9-20’s 10.36 in aft and Fig. 9-21’s 591.33', () => {
    const shift = findCgShift(2500, 724.9 - 352, 90000);

    expect(shift).toBeCloseTo(10.3583, 4);
    expect(580.97 + shift).toBeCloseTo(591.33, 2);
  });

  it('finds Fig. 9-24’s 10.36 in from index arms and Fig. 9-25’s 11.33', () => {
    const shift = findCgShift(2500, 144.9 - -227.9, 90000);

    expect(shift).toBeCloseTo(10.3556, 4);
    expect(0.97 + shift).toBeCloseTo(11.33, 2);
  });

  it('finds Fig. 9-49’s 7.8 in, landing on Fig. 9-48’s 300.7', () => {
    const shift = findCgShift(550, 210, 14729);

    expect(shift).toBeCloseTo(7.8417, 4);
    expect(findArmFromMomentIndex(14729, 43139, 100) + shift).toBeCloseTo(
      findArmFromMomentIndex(14729, 44294, 100),
      10,
    );
    expect(findArmFromMomentIndex(14729, 44294, 100)).toBeCloseTo(300.7, 1);
  });

  it('is the weight times the distance over the total weight, raw', () => {
    expect(findCgShift(50, -128, 4709)).toBe((50 * -128) / 4709);
  });

  it('is zero for no weight or no distance', () => {
    expect(findCgShift(0, 128, 4709)).toBe(0);
    expect(findCgShift(50, 0, 4709)).toBe(0);
  });

  it('moves the CG the whole distance when the whole weight moves', () => {
    expect(findCgShift(4709, 10, 4709)).toBe(10);
  });

  it('matches removing the weight at one arm and adding it at the other', () => {
    const removed = findCgAfterWeightChange(4709, 120, -50, 246);
    const added = findCgAfterWeightChange(removed.weight, removed.arm, 50, 118);

    expect(added.weight).toBe(4709);
    expect(added.arm).toBeCloseTo(120 + findCgShift(50, 118 - 246, 4709), 10);
  });

  it.each([
    ['a negative weight shifted', -1, 10, 4709],
    ['a weight shifted over the total weight', 5000, 10, 4709],
    ['a zero total weight', 0, 10, 0],
    ['a negative total weight', 50, 10, -4709],
    ['a NaN distance', 50, Number.NaN, 4709],
    ['an infinite weight shifted', Infinity, 10, 4709],
    ['an infinite total weight', 50, 10, Infinity],
  ])('throws a RangeError for %s', (_, weight, distance, total) => {
    expect(() => findCgShift(weight, distance, total)).toThrow(RangeError);
  });
});

describe('findWeightToShift', () => {
  it('finds p. 10-6’s 73.6 lb to move the CG 2 in forward', () => {
    expect(findWeightToShift(118 - 246, 4709, -2)).toBeCloseTo(73.578, 3);
  });

  it('finds p. 2-5’s 200 lb, printed "200 inches"', () => {
    expect(findWeightToShift(-55, 500, -22)).toBe(200);
  });

  it('is the total weight times the change over the distance, raw', () => {
    expect(findWeightToShift(-128, 4709, -2)).toBe((4709 * -2) / -128);
  });

  it('is zero for no change', () => {
    expect(findWeightToShift(128, 4709, 0)).toBe(0);
  });

  it('is the total weight when the change is the whole distance', () => {
    expect(findWeightToShift(-10, 4709, -10)).toBe(4709);
  });

  it('comes back to the weight findCgShift was given', () => {
    const shift = findCgShift(50, -128, 4709);

    expect(findWeightToShift(-128, 4709, shift)).toBeCloseTo(50, 10);
  });

  it.each([
    ['a change the other way from the distance', 128, 4709, -2],
    ['a change farther than the distance', 1, 4709, 2],
    ['a zero distance', 0, 4709, 2],
    ['a zero total weight', 128, 0, 2],
    ['a NaN change', 128, 4709, Number.NaN],
    ['an infinite distance', Infinity, 4709, 2],
  ])('throws a RangeError for %s', (_, distance, total, shift) => {
    expect(() => findWeightToShift(distance, total, shift)).toThrow(RangeError);
  });
});

describe('findShiftDistance', () => {
  it('finds p. 10-6’s 107.8 in aft for a 56 lb battery', () => {
    expect(findShiftDistance(56, 4026, 1.5)).toBeCloseTo(107.839, 3);
  });

  it('finds p. 2-5’s −55 in for weight B', () => {
    expect(findShiftDistance(200, 500, -22)).toBe(-55);
  });

  it('is the total weight times the change over the weight shifted, raw', () => {
    expect(findShiftDistance(56, 4026, 1.5)).toBe((4026 * 1.5) / 56);
  });

  it('is zero for no change', () => {
    expect(findShiftDistance(56, 4026, 0)).toBe(0);
  });

  it('comes back to the distance findCgShift was given', () => {
    const shift = findCgShift(56, 107.8, 4026);

    expect(findShiftDistance(56, 4026, shift)).toBeCloseTo(107.8, 10);
  });

  it.each([
    ['a zero weight shifted', 0, 4026, 1.5],
    ['a negative weight shifted', -56, 4026, 1.5],
    ['a weight shifted over the total weight', 5000, 4026, 1.5],
    ['a zero total weight', 56, 0, 1.5],
    ['an infinite change', 56, 4026, Infinity],
  ])('throws a RangeError for %s', (_, weight, total, shift) => {
    expect(() => findShiftDistance(weight, total, shift)).toThrow(RangeError);
  });
});

describe('findTotalWeightFromShift', () => {
  it('finds p. 10-7’s 24,000 lb for 500 lb moved 96 in forward', () => {
    expect(findTotalWeightFromShift(500, -96, -2)).toBe(24000);
  });

  it('is the weight shifted times the distance over the change, raw', () => {
    expect(findTotalWeightFromShift(50, -128, -1.36)).toBe((50 * -128) / -1.36);
  });

  it('is the weight shifted when the change is the whole distance', () => {
    expect(findTotalWeightFromShift(500, 96, 96)).toBe(500);
  });

  it('comes back to the total weight findCgShift was given', () => {
    const shift = findCgShift(50, -128, 4709);

    expect(findTotalWeightFromShift(50, -128, shift)).toBeCloseTo(4709, 8);
  });

  it.each([
    ['a change farther than the distance', 500, 1, 2],
    ['a change the other way from the distance', 500, -96, 2],
    ['a zero change', 500, 96, 0],
    ['a zero distance', 500, 0, 2],
    ['a zero weight shifted', 0, 96, 2],
    ['a negative weight shifted', -500, 96, 2],
    ['a NaN change', 500, 96, Number.NaN],
  ])('throws a RangeError for %s', (_, weight, distance, shift) => {
    expect(() => findTotalWeightFromShift(weight, distance, shift)).toThrow(
      RangeError,
    );
  });
});

describe('findPercentMacShift', () => {
  it('finds Figs. 9-22 and 9-26’s 7.32 % for 10.36 in', () => {
    expect(findPercentMacShift(10.36, p96)).toBeCloseTo(7.3216, 4);
  });

  it('moves Fig. 9-23’s 22.5 % to 29.82 %', () => {
    const shift = findCgShift(2500, 724.9 - 352, 90000);

    expect(22.5 + findPercentMacShift(shift, p96)).toBeCloseTo(29.82, 2);
  });

  it('is the change times 100 over the MAC, raw', () => {
    expect(findPercentMacShift(10.36, p96)).toBe((10.36 * 100) / 141.5);
  });

  it('is the difference of the CGs in percent MAC', () => {
    const before = findArmFromPercentMac(22.5, p96);
    const shift = findCgShift(2500, 372.9, 90000);

    expect(findPercentMacShift(shift, p96)).toBeCloseTo(
      findPercentMac(before + shift, p96) - findPercentMac(before, p96),
      10,
    );
  });

  it('is negative forward', () => {
    expect(findPercentMacShift(-10.36, p96)).toBeCloseTo(-7.3216, 4);
  });

  it.each([Number.NaN, Number.NEGATIVE_INFINITY])(
    'throws a RangeError for a change of %s',
    (shift) => {
      expect(() => findPercentMacShift(shift, p96)).toThrow(RangeError);
    },
  );
});

describe('findCgAfterWeightChange', () => {
  it('finds Figs. 9-16 to 9-19 after 2,500 lb is offloaded from the forward hold', () => {
    const before = findArmFromPercentMac(22.5, p96);
    const after = findCgAfterWeightChange(90000, before, -2500, 352.1);

    expect(before).toBeCloseTo(580.97, 2);
    expect(after.weight).toBe(87500);
    expect(after.moment / 1000).toBeCloseTo(51406.825, 6);
    expect(after.arm).toBeCloseTo(587.5066, 4);
    expect(findPercentMac(after.arm, p96)).toBeCloseTo(27.12, 2);
  });

  it('finds pp. 7-8 and 10-7’s +33.0 after 7.7 lb of ballast at 228', () => {
    const after = findCgAfterWeightChange(1876, 32.2, 7.7, 228);

    expect(after.weight).toBeCloseTo(1883.7, 10);
    expect(after.arm).toBeCloseTo(33.0004, 4);
  });

  it('is the summed moment over the new weight, raw', () => {
    const after = findCgAfterWeightChange(1876, 32.2, 7.7, 228);

    expect(after.moment).toBe(1876 * 32.2 + 7.7 * 228);
    expect(after.arm).toBe(after.moment / after.weight);
  });

  it('keeps the CG for no change, or a change at the CG', () => {
    expect(findCgAfterWeightChange(1876, 32.2, 0, 228).arm).toBeCloseTo(
      32.2,
      10,
    );
    expect(findCgAfterWeightChange(1876, 32.2, -100, 32.2).arm).toBeCloseTo(
      32.2,
      10,
    );
  });

  it('accepts negative arms', () => {
    expect(findCgAfterWeightChange(1000, -10, 100, -21)).toEqual({
      weight: 1100,
      moment: -12100,
      arm: -11,
    });
  });

  it.each([
    ['all the weight removed', 1000, 40, -1000, 40],
    ['more than all the weight removed', 1000, 40, -1500, 40],
    ['a zero weight', 0, 40, 10, 40],
    ['a NaN arm', 1000, Number.NaN, 10, 40],
    ['an infinite weight changed', 1000, 40, Infinity, 40],
    ['an infinite arm changed', 1000, 40, 10, -Infinity],
  ])('throws a RangeError for %s', (_, weight, arm, changed, armChanged) => {
    expect(() =>
      findCgAfterWeightChange(weight, arm, changed, armChanged),
    ).toThrow(RangeError);
  });
});

describe('findBallastWeight', () => {
  it('finds p. 7-8’s 7.7 lb at station 228 for 1,876 lb at +32.2 to +33.0', () => {
    // Fig. 7-13: 1,876 × 0.8 ÷ 195 = 7.6964. The page prints the first
    // factor as 1.876; p. 10-7 has it as 1,876.
    const ballast = findBallastWeight(1876, 32.2, 33, 228);

    expect(ballast).toBeCloseTo(1500.8 / 195, 12);
    expect(ballast.toFixed(1)).toBe('7.7');
    expect(findCgAfterWeightChange(1876, 32.2, ballast, 228).arm).toBeCloseTo(
      33,
      12,
    );
  });

  it('works forward as well as aft', () => {
    // 1,000 lb at +50 to +45 with ballast at +20: 1,000 × 5 ÷ 25 = 200 lb.
    expect(findBallastWeight(1000, 50, 45, 20)).toBe(200);
  });

  it('is zero when the CG is at the desired arm', () => {
    expect(findBallastWeight(1876, 33, 33, 228)).toBe(0);
  });

  it.each([
    ['ballast on the same side as the CG', 1876, 32.2, 33, 20],
    ['ballast between the CG and the desired arm', 1876, 32.2, 33, 32.5],
    ['ballast at the desired arm', 1876, 32.2, 33, 33],
    ['no weight', 0, 32.2, 33, 228],
    ['an arm of NaN', 1876, Number.NaN, 33, 228],
    ['an infinite ballast arm', 1876, 32.2, 33, Number.POSITIVE_INFINITY],
  ])('throws for %s', (_, weight, arm, desiredArm, ballastArm) => {
    expect(() =>
      findBallastWeight(weight, arm, desiredArm, ballastArm),
    ).toThrow(RangeError);
  });
});
