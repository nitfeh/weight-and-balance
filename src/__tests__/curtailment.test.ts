import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type CabinZone,
  type CgEnvelope,
  type Load,
  type LoadingPhases,
  type PassengerDistribution,
  type PassengerDistributionCurtailment,
  type SeatedPassenger,
  checkCgEnvelope,
  curtailCgEnvelopes,
  findAdverseLoadings,
  findCabinZone,
  findCategoryBalances,
  findCautions,
  findCgLimits,
  findCurtailmentWeight,
  findEnvelopePolygon,
  findEnvelopeStatus,
  findLoadingPhases,
  findPassengerCurtailment,
  findPassengerDistributionCurtailment,
  findProfileProblems,
  findRowFactor,
  findSeatingCurtailment,
  findViolations,
  removeCgCurtailments,
} from '@/weight-and-balance.js';

// FAA AC 120-27F, Table C-1 (p. C-2): zone 1, three rows of two seats at 198,
// 228 and 258 in.
const zone1: CabinZone = {
  rows: [
    { arm: 198, seats: 2 },
    { arm: 228, seats: 2 },
    { arm: 258, seats: 2 },
  ],
};

// FAA AC 120-27F, Figure C-1 and Tables C-1 to C-3 (pp. C-1-C-2): a 19-seat
// cabin, rows 1 to 8 with two seats and row 9 with three.
const acRows = [
  { arm: 198, seats: 2 },
  { arm: 228, seats: 2 },
  { arm: 258, seats: 2 },
  { arm: 289, seats: 2 },
  { arm: 318, seats: 2 },
  { arm: 347, seats: 2 },
  { arm: 377, seats: 2 },
  { arm: 407, seats: 2 },
  { arm: 436, seats: 3 },
] as const;
const acRow = (row: number) => {
  const found = acRows[row - 1];
  if (found === undefined) {
    throw new RangeError(`No row ${row}`);
  }
  return found;
};
const acZone = (...rows: number[]): CabinZone => {
  const [first, ...rest] = rows.map(acRow);
  if (first === undefined) {
    throw new RangeError('No rows');
  }
  return { rows: [first, ...rest] };
};

describe('findRowFactor', () => {
  it('reads AC 120-27F Table D-1', () => {
    expect(findRowFactor(2, 2)).toBe(2.96);
    expect(findRowFactor(3, 2)).toBe(2.41);
    expect(findRowFactor(9, 2)).toBe(1.7);
    expect(findRowFactor(2, 3)).toBe(2.73);
    expect(findRowFactor(8, 4)).toBe(1.69);
    expect(findRowFactor(11, 3)).toBe(1.59);
    expect(findRowFactor(18, 4)).toBe(1.46);
  });

  it('throws outside the table', () => {
    expect(() => findRowFactor(1, 2)).toThrow(RangeError);
    expect(() => findRowFactor(19, 2)).toThrow(RangeError);
    expect(() => findRowFactor(3, 1)).toThrow(RangeError);
    expect(() => findRowFactor(3, 5)).toThrow(RangeError);
    expect(() => findRowFactor(2.5, 2)).toThrow(RangeError);
    expect(() => findRowFactor(3, Number.NaN)).toThrow(RangeError);
  });
});

describe('findCurtailmentWeight', () => {
  // Three rows two abreast (Table D-1: 2.41), a 47 lb standard deviation and
  // 200 and 160 lb male and female averages, so 20 lb of male excess.
  it('works a three-row cabin raw', () => {
    expect(findCurtailmentWeight(47, 2.41, (200 - 160) / 2)).toBeCloseTo(
      133.27,
      12,
    );
  });

  // AC 120-27F: D.2 (47 × 1.70) + 10, printed 90 lb; D.3.1 47 × 2.41 + 10,
  // printed 123; D.3.2 47 × 2.96 + 10, printed 149.
  it('works AC 120-27F Appendix D raw', () => {
    expect(findCurtailmentWeight(47, 1.7, 10)).toBeCloseTo(89.9, 12);
    expect(findCurtailmentWeight(47, 2.41, 10)).toBeCloseTo(123.27, 12);
    expect(findCurtailmentWeight(47, 2.96, 10)).toBeCloseTo(149.12, 12);
  });

  // AC 120-27F §E.1 (p. E-1): (47 × 1.70) + 24, printed 104 lb.
  it('works AC 120-27F Appendix E raw', () => {
    expect(findCurtailmentWeight(47, 1.7, 24)).toBeCloseTo(103.9, 12);
  });

  it('accepts zeros and rejects negative or non-finite values', () => {
    expect(findCurtailmentWeight(0, 2.41, 0)).toBe(0);
    expect(() => findCurtailmentWeight(-1, 2.41, 20)).toThrow(RangeError);
    expect(() => findCurtailmentWeight(47, -2.41, 20)).toThrow(RangeError);
    expect(() => findCurtailmentWeight(47, 2.41, -20)).toThrow(RangeError);
    expect(() => findCurtailmentWeight(Number.NaN, 2.41, 20)).toThrow(
      RangeError,
    );
    expect(() =>
      findCurtailmentWeight(47, Number.POSITIVE_INFINITY, 20),
    ).toThrow(RangeError);
  });
});

describe('findSeatingCurtailment', () => {
  // Zone 1 alone at that weight, taken as 133 lb.
  it('works zone 1 at 133 lb', () => {
    const result = findSeatingCurtailment([zone1], 133);
    const [zone] = result.zones;

    expect(zone?.centroidArm).toBe(228);
    expect(zone?.seats).toBe(6);
    expect(zone?.forwardSeating).toEqual([
      { arm: 198, totalWeight: 133, totalMoment: 26334, deviation: -3990 },
      { arm: 198, totalWeight: 266, totalMoment: 52668, deviation: -7980 },
      { arm: 228, totalWeight: 399, totalMoment: 82992, deviation: -7980 },
      { arm: 228, totalWeight: 532, totalMoment: 113316, deviation: -7980 },
      { arm: 258, totalWeight: 665, totalMoment: 147630, deviation: -3990 },
      { arm: 258, totalWeight: 798, totalMoment: 181944, deviation: 0 },
    ]);
    expect(zone?.aftSeating).toEqual([
      { arm: 258, totalWeight: 133, totalMoment: 34314, deviation: 3990 },
      { arm: 258, totalWeight: 266, totalMoment: 68628, deviation: 7980 },
      { arm: 228, totalWeight: 399, totalMoment: 98952, deviation: 7980 },
      { arm: 228, totalWeight: 532, totalMoment: 129276, deviation: 7980 },
      { arm: 198, totalWeight: 665, totalMoment: 155610, deviation: 3990 },
      { arm: 198, totalWeight: 798, totalMoment: 181944, deviation: 0 },
    ]);
    expect(zone?.forwardMoment).toBe(7980);
    expect(zone?.aftMoment).toBe(7980);
    expect(result.forwardMoment).toBe(7980);
    expect(result.aftMoment).toBe(7980);
  });

  // AC 120-27F Table D-2 (p. D-2): the whole cabin at 90 lb, centroid
  // 6,152 ÷ 19, printed 323.8; the largest deviations, printed ±59,031, are
  // 1,121,580 ÷ 19 at ten seats forward and nine aft.
  it('reproduces AC 120-27F Table D-2', () => {
    const result = findSeatingCurtailment(
      [acZone(1, 2, 3, 4, 5, 6, 7, 8, 9)],
      90,
    );
    const [zone] = result.zones;

    expect(zone?.centroidArm).toBeCloseTo(6152 / 19, 12);
    expect(zone?.seats).toBe(19);
    expect(zone?.forwardSeating[0]?.totalMoment).toBe(17820);
    expect(zone?.forwardSeating[0]?.deviation).toBeCloseTo(
      17820 - (90 * 6152) / 19,
      9,
    );
    expect(zone?.forwardSeating[9]?.totalMoment).toBe(232380);
    expect(zone?.forwardSeating[9]?.deviation).toBeCloseTo(-1121580 / 19, 9);
    expect(zone?.forwardSeating[18]?.totalMoment).toBe(553680);
    expect(zone?.aftSeating[8]?.totalMoment).toBe(321300);
    expect(zone?.aftSeating[8]?.deviation).toBeCloseTo(1121580 / 19, 9);
    expect(result.forwardMoment).toBeCloseTo(1121580 / 19, 9);
    expect(result.aftMoment).toBeCloseTo(1121580 / 19, 9);
  });

  // AC 120-27F Table D-3 (p. D-4): two-row zones at 149 lb, summed to
  // 17,880 each way.
  it('reproduces AC 120-27F Table D-3', () => {
    const result = findSeatingCurtailment(
      [acZone(1, 2), acZone(3, 4), acZone(5, 6), acZone(7, 8), acZone(9)],
      149,
    );

    expect(result.zones.map(({ centroidArm }) => centroidArm)).toEqual([
      213, 273.5, 332.5, 392, 436,
    ]);
    expect(result.zones.map(({ forwardMoment }) => forwardMoment)).toEqual([
      4470, 4619, 4321, 4470, 0,
    ]);
    expect(result.zones.map(({ aftMoment }) => aftMoment)).toEqual([
      4470, 4619, 4321, 4470, 0,
    ]);
    // The table prints -2,310 for 149 × -15.5.
    expect(
      result.zones[1]?.forwardSeating.map(({ deviation }) => deviation),
    ).toEqual([-2309.5, -4619, -2309.5, 0]);
    expect(
      result.zones[0]?.aftSeating.map(({ totalMoment }) => totalMoment),
    ).toEqual([33972, 67944, 97446, 126948]);
    expect(result.forwardMoment).toBe(17880);
    expect(result.aftMoment).toBe(17880);
  });

  // AC 120-27F §D.3.1 (p. D-3): three-row zones at 123 lb. The third zone's
  // centroid is 2,876 ÷ 7, and the total, printed 23,791, is 166,542 ÷ 7.
  it('reproduces AC 120-27F §D.3.1', () => {
    const result = findSeatingCurtailment(
      [acZone(1, 2, 3), acZone(4, 5, 6), acZone(7, 8, 9)],
      123,
    );

    expect(result.zones[0]?.forwardMoment).toBe(7380);
    expect(result.zones[1]?.forwardMoment).toBe(7134);
    expect(result.zones[2]?.forwardMoment).toBeCloseTo(64944 / 7, 9);
    expect(result.zones[2]?.aftMoment).toBeCloseTo(64944 / 7, 9);
    expect(result.forwardMoment).toBeCloseTo(166542 / 7, 9);
    expect(result.aftMoment).toBeCloseTo(166542 / 7, 9);
  });

  // AC 120-27F Tables C-4 to C-12 (pp. C-3-C-6): seating variation at the
  // 189 lb standard weight. Table C-3 rounds the third zone's centroid to
  // 411 in, and C.3.3.4's 36,666 uses it; unrounded, the zone gives 14,256.
  it('reproduces AC 120-27F Appendix C', () => {
    const zones = [acZone(1, 2, 3), acZone(4, 5, 6), acZone(7, 8, 9)];

    const unrounded = findSeatingCurtailment(zones, 189);
    expect(unrounded.zones.map(({ forwardMoment }) => forwardMoment)).toEqual([
      11340,
      10962,
      expect.closeTo(14256, 9),
    ]);
    expect(unrounded.forwardMoment).toBeCloseTo(36558, 9);
    expect(unrounded.aftMoment).toBeCloseTo(36558, 9);

    // Table C-4: the zone 1 centroid assumption, 43,092 each.
    expect(unrounded.zones[0]?.centroidArm).toBe(228);
    // Tables C-5 and C-6.
    expect(
      unrounded.zones[0]?.forwardSeating.map(({ totalMoment }) => totalMoment),
    ).toEqual([37422, 74844, 117936, 161028, 209790, 258552]);
    expect(
      unrounded.zones[0]?.forwardSeating.map(({ deviation }) => deviation),
    ).toEqual([-5670, -11340, -11340, -11340, -5670, 0]);
    // Tables C-8 and C-9.
    expect(
      unrounded.zones[1]?.forwardSeating.map(({ deviation }) => deviation),
    ).toEqual([-5481, -10962, -10962, -10962, -5481, 0]);

    const rounded = findSeatingCurtailment(
      [zones[0], zones[1], { ...acZone(7, 8, 9), centroidArm: 411 }].filter(
        (zone) => zone !== undefined,
      ),
      189,
    );
    // Tables C-11 and C-12.
    expect(
      rounded.zones[2]?.forwardSeating.map(({ totalMoment }) => totalMoment),
    ).toEqual([71253, 142506, 219429, 296352, 378756, 461160, 543564]);
    expect(
      rounded.zones[2]?.forwardSeating.map(({ deviation }) => deviation),
    ).toEqual([-6426, -12852, -13608, -14364, -9639, -4914, -189]);
    expect(rounded.forwardMoment).toBe(36666);
    // The AC works the forward seating only; aft-most first gives 14,175.
    expect(rounded.zones[2]?.aftMoment).toBe(14175);
    expect(rounded.aftMoment).toBe(36477);
  });

  it('gives nothing for an empty cabin', () => {
    expect(findSeatingCurtailment([], 133)).toEqual({
      forwardMoment: 0,
      aftMoment: 0,
      zones: [],
    });
  });

  it('gives nothing for one row', () => {
    const result = findSeatingCurtailment(
      [{ rows: [{ arm: 198, seats: 2 }] }],
      133,
    );
    expect(result.forwardMoment).toBe(0);
    expect(result.aftMoment).toBe(0);
    expect(result.zones[0]?.centroidArm).toBe(198);
  });

  it('gives nothing for a seat weight of zero', () => {
    const result = findSeatingCurtailment([zone1], 0);
    expect(result.forwardMoment).toBe(0);
    expect(result.aftMoment).toBe(0);
  });

  // Every seat at or aft of the zone's given arm: no forward curtailment,
  // and the full zone, 133 × (2 × 0 + 2 × 30 + 2 × 60), aft.
  it('curtails one side only when every seat is on one side of the centroid', () => {
    const result = findSeatingCurtailment(
      [{ ...zone1, centroidArm: 198 }],
      133,
    );
    expect(result.forwardMoment).toBe(0);
    expect(result.aftMoment).toBe(23940);
  });

  it('rejects a centroid arm outside the zone', () => {
    expect(() =>
      findSeatingCurtailment([{ ...zone1, centroidArm: 197.9 }], 133),
    ).toThrow(RangeError);
    expect(() =>
      findSeatingCurtailment([{ ...zone1, centroidArm: 258.1 }], 133),
    ).toThrow(RangeError);
  });

  // AC 120-27F §E.3.2 (pp. E-3-E-4): seating variation at 189 lb in the
  // two-row zones, summed to 22,680 each way. The table prints -2,930 for
  // 189 × -15.5.
  it('reproduces AC 120-27F Appendix E', () => {
    const result = findSeatingCurtailment(
      [acZone(1, 2), acZone(3, 4), acZone(5, 6), acZone(7, 8), acZone(9)],
      189,
    );

    expect(result.zones.map(({ forwardMoment }) => forwardMoment)).toEqual([
      5670, 5859, 5481, 5670, 0,
    ]);
    expect(
      result.zones[1]?.forwardSeating.map(({ totalMoment }) => totalMoment),
    ).toEqual([48762, 97524, 152145, 206766]);
    expect(
      result.zones[1]?.forwardSeating.map(({ deviation }) => deviation),
    ).toEqual([-2929.5, -5859, -2929.5, 0]);
    expect(result.forwardMoment).toBe(22680);
    expect(result.aftMoment).toBe(22680);
  });

  it('takes rows in any order', () => {
    const reversed = findSeatingCurtailment(
      [{ rows: [...zone1.rows].reverse() }],
      133,
    );
    expect(reversed).toEqual(findSeatingCurtailment([zone1], 133));
  });

  // In metres and kilograms, the deviation is in kg·m.
  it('works in the units it is given', () => {
    const result = findSeatingCurtailment(
      [
        {
          rows: [
            { arm: 5, seats: 2 },
            { arm: 6, seats: 2 },
            { arm: 7, seats: 2 },
          ],
        },
      ],
      60,
    );
    expect(result.forwardMoment).toBe(120);
    expect(result.aftMoment).toBe(120);
  });

  it('rejects a negative or non-finite seat weight', () => {
    expect(() => findSeatingCurtailment([zone1], -1)).toThrow(RangeError);
    expect(() => findSeatingCurtailment([zone1], Number.NaN)).toThrow(
      RangeError,
    );
  });

  // AC 120-27F §D.3 takes the row factor for each zone's rows: 123 lb for
  // rows 1 to 3 (§D.3.1) and 149 lb for rows 4 and 5, a two-row zone
  // (§D.3.2), whose largest deviation in Table D-3 is 4,321 = 29 × 149.
  it('takes a seat weight for each zone', () => {
    const result = findSeatingCurtailment(
      [acZone(1, 2, 3), acZone(4, 5)],
      [123, 149],
    );
    expect(result.zones.map(({ forwardMoment }) => forwardMoment)).toEqual([
      7380, 4321,
    ]);
    expect(result.zones.map(({ aftMoment }) => aftMoment)).toEqual([
      7380, 4321,
    ]);
    expect(result.forwardMoment).toBe(11701);
    expect(result.aftMoment).toBe(11701);
    expect(
      findSeatingCurtailment(
        [acZone(1, 2, 3), acZone(4, 5, 6), acZone(7, 8, 9)],
        [123, 123, 123],
      ),
    ).toEqual(
      findSeatingCurtailment(
        [acZone(1, 2, 3), acZone(4, 5, 6), acZone(7, 8, 9)],
        123,
      ),
    );
  });

  it('rejects seat weights that are not one for each zone', () => {
    expect(() => findSeatingCurtailment([zone1, zone1], [133])).toThrow(
      RangeError,
    );
    expect(() => findSeatingCurtailment([zone1], [133, 133])).toThrow(
      RangeError,
    );
    expect(() => findSeatingCurtailment([zone1, zone1], [133, -1])).toThrow(
      RangeError,
    );
    expect(findSeatingCurtailment([], [])).toEqual({
      forwardMoment: 0,
      aftMoment: 0,
      zones: [],
    });
  });
});

describe('findPassengerCurtailment', () => {
  // AC 120-27F §D.1: the passenger-weight curtailment "is in addition to" the
  // seating curtailment of Appendix C. For the AC's three zones, seating at
  // 189 lb gives 36,558 with the computed centroids (C.3.3.4 prints 36,666,
  // with zone 3 at 411 in) and weight variation at 123 lb 166,542 ÷ 7
  // (§D.3.1, printed 23,791).
  const zones = [acZone(1, 2, 3), acZone(4, 5, 6), acZone(7, 8, 9)];
  const both = 36558 + 166542 / 7;

  it('adds the seating and the weight variation', () => {
    const result = findPassengerCurtailment(zones, 189, 123);
    expect(result.seatingVariation).toEqual(findSeatingCurtailment(zones, 189));
    expect(result.weightVariation).toEqual(findSeatingCurtailment(zones, 123));
    expect(result.forwardMoment).toBeCloseTo(both, 9);
    expect(result.aftMoment).toBeCloseTo(both, 9);
  });

  // At 11,000 lb the seating variation alone is 3.32 in of each limit, and
  // weight variation 2.16 in more.
  it('narrows the envelope by both', () => {
    const curtailed = curtailCgEnvelopes(
      cabinProfile,
      findPassengerCurtailment(zones, 189, [123, 123, 123]),
    );
    const [envelope] = curtailed.cgEnvelopes as [CgEnvelope];
    expect(findCgLimits(envelope, 11000)?.forwardArm).toBeCloseTo(
      200 + both / 11000,
      9,
    );
    expect(findCgLimits(envelope, 11000)?.aftArm).toBeCloseTo(
      220 - both / 11000,
      9,
    );
    expect(36558 / 11000).toBeCloseTo(3.32, 2);
    expect(166542 / 7 / 11000).toBeCloseTo(2.16, 2);
  });

  it('throws as findSeatingCurtailment does', () => {
    expect(() => findPassengerCurtailment(zones, 189, [123])).toThrow(
      RangeError,
    );
    expect(() => findPassengerCurtailment(zones, -1, 123)).toThrow(RangeError);
  });
});

// Ours: a cabin with zone 1's rows, crew at 150 in, and an envelope
// from 200 to 220 in between 6,000 and 12,500 lb.
const cabinProfile: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 7000,
  basicEmptyArm: 205,
  maxRampWeight: 12600,
  maxTakeoffWeight: 12500,
  maxLandingWeight: 12000,
  stations: [
    { type: 'seatRow', id: 'crew', arm: 150, seats: 2 },
    { type: 'seatRow', id: 'row-1', arm: 198, seats: 2 },
    { type: 'seat', id: 'row-2-left', arm: 228 },
    { type: 'seat', id: 'row-2-right', arm: 228 },
    { type: 'seatRow', id: 'row-3', arm: 258, seats: 2 },
    { type: 'cargo', id: 'baggage', arm: 300 },
  ],
  fuelTanks: [],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 6000, arm: 200 },
        { weight: 12500, arm: 200 },
      ],
      aftLimits: [
        { weight: 6000, arm: 220 },
        { weight: 12500, arm: 220 },
      ],
    },
  ],
};

describe('findCabinZone', () => {
  it('makes zone 1 from seat stations, merging seats at one arm', () => {
    expect(
      findCabinZone(cabinProfile, [
        'row-3',
        'row-2-left',
        'row-1',
        'row-2-right',
      ]),
    ).toEqual(zone1);
  });

  it('throws for no ids, a repeated id, an unknown id or a station that is not a seat', () => {
    expect(() => findCabinZone(cabinProfile, [])).toThrow(RangeError);
    expect(() => findCabinZone(cabinProfile, ['row-1', 'row-1'])).toThrow(
      RangeError,
    );
    expect(() => findCabinZone(cabinProfile, ['row-4'])).toThrow(RangeError);
    expect(() => findCabinZone(cabinProfile, ['baggage'])).toThrow(RangeError);
    expect(() =>
      findCabinZone(
        {
          ...cabinProfile,
          stations: [
            ...cabinProfile.stations,
            { type: 'seat', id: 'jump', arm: 170, fixedWeight: 15 },
          ],
        },
        ['jump'],
      ),
    ).toThrow(RangeError);
  });
});

describe('curtailCgEnvelopes', () => {
  const zone1Curtailment = findSeatingCurtailment(
    [
      findCabinZone(cabinProfile, [
        'row-1',
        'row-2-left',
        'row-2-right',
        'row-3',
      ]),
    ],
    133,
  );
  const curtailed = curtailCgEnvelopes(cabinProfile, zone1Curtailment);
  const [envelope] = curtailed.cgEnvelopes as [CgEnvelope];

  it('puts the moments on every envelope and leaves the profile passed in alone', () => {
    expect(envelope.curtailment).toEqual({
      forwardMoment: 7980,
      aftMoment: 7980,
    });
    expect(cabinProfile.cgEnvelopes[0]?.curtailment).toBeUndefined();
  });

  it('adds to a curtailment already there', () => {
    expect(
      curtailCgEnvelopes(curtailed, { forwardMoment: 20, aftMoment: 1000 })
        .cgEnvelopes[0]?.curtailment,
    ).toEqual({ forwardMoment: 8000, aftMoment: 8980 });
  });

  it('takes curtailments off again', () => {
    expect(removeCgCurtailments(curtailed)).toEqual(cabinProfile);
    expect(removeCgCurtailments(cabinProfile)).toEqual(cabinProfile);
  });

  it('rejects negative or non-finite moments', () => {
    expect(() =>
      curtailCgEnvelopes(cabinProfile, { forwardMoment: -1, aftMoment: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      curtailCgEnvelopes(cabinProfile, {
        forwardMoment: 0,
        aftMoment: Number.NaN,
      }),
    ).toThrow(RangeError);
  });

  // 7,980 lb-in at 10,000 lb is 0.798 in.
  it('narrows the limits by the moment over the weight', () => {
    expect(findCgLimits(envelope, 10000)).toEqual({
      forwardArm: 200 + 7980 / 10000,
      aftArm: 220 - 7980 / 10000,
    });
    expect(findCgLimits(envelope, 10000)?.forwardArm).toBeCloseTo(200.798, 12);
    expect(findCgLimits(envelope, 6000)?.forwardArm).toBeCloseTo(201.33, 12);
    expect(findCgLimits(envelope, 12500)?.aftArm).toBeCloseTo(219.3616, 12);
    expect(findCgLimits(envelope, 12600)).toBeUndefined();
  });

  it('keeps a point on a curtailed limit within', () => {
    expect(findEnvelopeStatus(envelope, 10000, 200 + 7980 / 10000)).toBe(
      'within',
    );
    expect(findEnvelopeStatus(envelope, 10000, 220 - 7980 / 10000)).toBe(
      'within',
    );
    expect(findEnvelopeStatus(envelope, 10000, 200.5)).toBe('forwardOfLimit');
    expect(findEnvelopeStatus(envelope, 10000, 219.5)).toBe('aftOfLimit');
    expect(checkCgEnvelope(envelope, 10000, 210).cgMargins?.forward).toBe(
      210 - (200 + 7980 / 10000),
    );
  });

  it('changes nothing with a curtailment of zero', () => {
    const zero = curtailCgEnvelopes(cabinProfile, {
      forwardMoment: 0,
      aftMoment: 0,
    });
    const [zeroEnvelope] = zero.cgEnvelopes as [CgEnvelope];
    expect(findCgLimits(zeroEnvelope, 10000)).toEqual({
      forwardArm: 200,
      aftArm: 220,
    });
  });

  it('crosses the lines when the curtailment is wider than the envelope', () => {
    const closed = curtailCgEnvelopes(cabinProfile, {
      forwardMoment: 70000,
      aftMoment: 70000,
    });
    const [closedEnvelope] = closed.cgEnvelopes as [CgEnvelope];
    // At 6,000 lb each limit moves 11.67 in, past the other.
    expect(findEnvelopeStatus(closedEnvelope, 6000, 210)).toBe(
      'forwardOfLimit',
    );
    expect(findEnvelopeStatus(closedEnvelope, 12500, 210)).toBe('within');
  });

  // The lines meet where 20 in × W = 140,000 lb-in: 7,000 lb at 210 in.
  it('starts the polygon where crossed lines meet', () => {
    const closed = curtailCgEnvelopes(cabinProfile, {
      forwardMoment: 70000,
      aftMoment: 70000,
    });
    const [closedEnvelope] = closed.cgEnvelopes as [CgEnvelope];
    const points = findEnvelopePolygon(closedEnvelope);
    expect(points).toHaveLength(4);
    const [first, second, third, fourth] = points;
    expect(first?.weight).toBeCloseTo(7000, 9);
    expect(first?.arm).toBeCloseTo(210, 9);
    expect(second).toMatchObject({ weight: 12500, arm: 200 + 70000 / 12500 });
    expect(third).toMatchObject({ weight: 12500, arm: 220 - 70000 / 12500 });
    expect(fourth?.weight).toBeCloseTo(7000, 9);
    expect(fourth?.arm).toBeCloseTo(210, 9);
  });

  it('gives no polygon when the lines cross at the top', () => {
    const shut = curtailCgEnvelopes(cabinProfile, {
      forwardMoment: 200000,
      aftMoment: 200000,
    });
    const [shutEnvelope] = shut.cgEnvelopes as [CgEnvelope];
    expect(findEnvelopePolygon(shutEnvelope)).toEqual([]);
  });

  // Lines that meet at 7,500 lb leave no loading at the 7,000 lb basic
  // operating weight, though the manufacturer's envelope reaches every weight.
  it('reports an envelope a curtailment puts out of reach', () => {
    const shut = curtailCgEnvelopes(cabinProfile, {
      forwardMoment: 75000,
      aftMoment: 75000,
    });
    expect(
      findProfileProblems(cabinProfile).filter(
        ({ code }) => code === 'envelopeOutOfReach',
      ),
    ).toEqual([]);
    const problems = findProfileProblems(shut).filter(
      ({ code }) => code === 'envelopeOutOfReach',
    );
    expect(problems).toEqual([
      {
        code: 'envelopeOutOfReach',
        severity: 'warning',
        envelopeIndex: 0,
        category: 'normal',
        weight: 7000,
        forwardArm: 200 + 75000 / 7000,
        aftArm: 220 - 75000 / 7000,
        foremostArm: 205,
        aftmostArm: 205,
        isCausedByCurtailment: true,
      },
    ]);
  });

  it('finds adverse loadings against the manufacturer limits', () => {
    const options = { pilotStationId: 'crew', minimumFuel: 0 };
    expect(findAdverseLoadings(curtailed, options)).toEqual(
      findAdverseLoadings(cabinProfile, options),
    );
  });

  // 10,000 lb at 200.5 in: within the manufacturer's envelope, forward of
  // the curtailed one.
  const at = (arm: number) => ({ weight: 10000, moment: 10000 * arm, arm });
  const phases: LoadingPhases = {
    zeroFuel: at(200.5),
    ramp: at(200.5),
    takeoff: at(200.5),
    landing: at(200.5),
  };

  it('reports violations against the curtailed limits', () => {
    expect(findViolations(cabinProfile, phases, [])).toEqual([]);

    const violations = findViolations(curtailed, phases, []);
    expect(
      violations.map(({ code, severity, ...rest }) => [
        code,
        severity,
        'phase' in rest ? rest.phase : undefined,
      ]),
    ).toEqual([
      ['forwardOfLimit', 'warning', 'zeroFuel'],
      ['forwardOfLimit', 'warning', 'ramp'],
      ['forwardOfLimit', 'error', 'takeoff'],
      ['forwardOfLimit', 'error', 'landing'],
    ]);
    const [first] = violations;
    expect(first).toMatchObject({
      limit: 200 + 7980 / 10000,
      uncurtailedLimit: 200,
      actual: 200.5,
    });
    expect(first?.excess).toBeCloseTo(0.298, 12);
    expect(findCategoryBalances(curtailed, violations)).toEqual([
      { category: 'normal', isInBalance: false },
    ]);
  });
  it('gives cautions against the curtailed limits', () => {
    const near: LoadingPhases = {
      zeroFuel: at(201.2),
      ramp: at(201.2),
      takeoff: at(201.2),
      landing: at(201.2),
    };
    const cautions = findCautions(curtailed, near, [], { cgArm: 0.5 });
    expect(cautions.map(({ code }) => code)).toEqual([
      'nearForwardLimit',
      'nearForwardLimit',
      'nearForwardLimit',
      'nearForwardLimit',
    ]);
    expect(cautions[0]).toMatchObject({
      limit: 200 + 7980 / 10000,
      uncurtailedLimit: 200,
      margin: 201.2 - (200 + 7980 / 10000),
    });
  });

  // A ramp above the envelope's 12,500 lb top is checked at the top, where
  // the curtailment is 7,980 ÷ 12,500.
  it('holds a heavy ramp at the curtailed limits at the top', () => {
    const heavyRamp: LoadingPhases = {
      ...phases,
      zeroFuel: at(210),
      ramp: { weight: 12550, moment: 12550 * 200.6, arm: 200.6 },
      takeoff: at(210),
      landing: at(210),
    };
    expect(findViolations(curtailed, heavyRamp, [])).toEqual([
      {
        code: 'forwardOfLimit',
        severity: 'warning',
        phase: 'ramp',
        category: 'normal',
        limit: 200 + 7980 / 12500,
        uncurtailedLimit: 200,
        actual: 200.6,
        excess: 200 + 7980 / 12500 - 200.6,
      },
    ]);
  });

  // A gear retraction of -5,000 lb-in moves 200.9 in at 10,000 lb to 200.4,
  // forward of the curtailed 200.798 with the gear up only.
  it('checks the gear-up CG against the curtailed limits', () => {
    const gearUp = { ...curtailed, gearRetractionMomentChange: -5000 };
    const gearPhases: LoadingPhases = {
      zeroFuel: at(210),
      ramp: at(210),
      takeoff: at(200.9),
      landing: at(210),
    };
    const violations = findViolations(gearUp, gearPhases, []);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      code: 'forwardOfLimit',
      phase: 'takeoff',
      isGearUp: true,
      limit: 200 + 7980 / 10000,
      uncurtailedLimit: 200,
    });
  });
});

describe('findPassengerDistributionCurtailment', () => {
  // Ours, on cabinProfile: a crew of two at 150 in, and five passengers in
  // zone 1's six seats with row 2's right seat empty.
  const loads: Load[] = [
    { stationId: 'crew', kind: 'person', weight: 170 },
    { stationId: 'crew', kind: 'person', weight: 170 },
    { stationId: 'row-1', kind: 'person', weight: 150 },
    { stationId: 'row-1', kind: 'person', weight: 120 },
    { stationId: 'row-2-left', kind: 'person', weight: 210 },
    { stationId: 'row-3', kind: 'person', weight: 180 },
    { stationId: 'row-3', kind: 'person', weight: 95 },
  ];
  const cabin = ['row-1', 'row-2-left', 'row-2-right', 'row-3'];
  const find = (
    zones: string[][],
    options: Omit<PassengerDistribution, 'zones'> = {},
    seated: readonly Load[] = loads,
    profile: AircraftProfile = cabinProfile,
  ): PassengerDistributionCurtailment =>
    findPassengerDistributionCurtailment(profile, seated, {
      zones,
      ...options,
    });

  // As loaded: 270 × 198 + 210 × 228 + 275 × 258 = 172,290 lb-in. Heaviest
  // forward-most: 390 × 198 + 270 × 228 + 95 × 258 = 163,290. Heaviest
  // aft-most: 390 × 258 + 270 × 228 + 95 × 198 = 180,990.
  it('seats the heaviest forward-most and aft-most', () => {
    expect(find([cabin])).toEqual({
      forwardMoment: 9000,
      aftMoment: 8700,
      loadedMoment: 172290,
      forwardMostSeating: [
        { loadIndex: 4, weight: 210, stationId: 'row-1', arm: 198 },
        { loadIndex: 5, weight: 180, stationId: 'row-1', arm: 198 },
        { loadIndex: 2, weight: 150, stationId: 'row-2-left', arm: 228 },
        { loadIndex: 3, weight: 120, stationId: 'row-2-right', arm: 228 },
        { loadIndex: 6, weight: 95, stationId: 'row-3', arm: 258 },
      ],
      forwardMostMoment: 163290,
      aftMostSeating: [
        { loadIndex: 4, weight: 210, stationId: 'row-3', arm: 258 },
        { loadIndex: 5, weight: 180, stationId: 'row-3', arm: 258 },
        { loadIndex: 2, weight: 150, stationId: 'row-2-left', arm: 228 },
        { loadIndex: 3, weight: 120, stationId: 'row-2-right', arm: 228 },
        { loadIndex: 6, weight: 95, stationId: 'row-1', arm: 198 },
      ],
      aftMostMoment: 180990,
      unzonedPersons: [0, 1],
      unzonedSeats: [],
    });
    expect(find([cabin], { zoneControl: 'passenger' })).toEqual(find([cabin]));
  });

  // Rows 1 and 2 hold three, row 3 two. Counted by zone, the forward-most
  // seats are 198, 198 and 228 and both of row 3's: 77,220 + 34,200 + 215 ×
  // 258 = 166,890. Kept to their zones, rows 1 and 2 give 101,340 as loaded,
  // 98,640 forward and 105,840 aft, and row 3 is full.
  it('keeps zones by count or by passenger', () => {
    const zones = [['row-1', 'row-2-left', 'row-2-right'], ['row-3']];
    expect(find(zones)).toMatchObject({
      forwardMoment: 5400,
      aftMoment: 8700,
      forwardMostMoment: 166890,
    });
    expect(find(zones, { zoneControl: 'passenger' })).toMatchObject({
      forwardMoment: 2700,
      aftMoment: 4500,
    });
  });

  // Two in row 1 and two in row 3, each zone full. Counted by zone, 210 and
  // 180 may be the two forward: as loaded 215 × 198 + 390 × 258 = 143,190,
  // forward 390 × 198 + 215 × 258 = 132,690.
  it('moves the heavy passengers between zones counted by zone', () => {
    const counted: Load[] = [
      { stationId: 'row-1', kind: 'person', weight: 120 },
      { stationId: 'row-1', kind: 'person', weight: 95 },
      { stationId: 'row-3', kind: 'person', weight: 210 },
      { stationId: 'row-3', kind: 'person', weight: 180 },
    ];
    const zones = [['row-1'], ['row-3']];
    expect(find(zones, {}, counted)).toMatchObject({
      forwardMoment: 10500,
      aftMoment: 0,
    });
    expect(find(zones, { zoneControl: 'passenger' }, counted)).toMatchObject({
      forwardMoment: 0,
      aftMoment: 0,
    });
  });

  // Kept to their zones: rows 1 and 2's left seat are full, but 210 and 150
  // forward of 120 is 98,640, 2,700 under 101,340 as loaded. Row 2's right
  // seat and row 3 hold 180 and 95: 180 forward is 180 × 228 + 95 × 258 =
  // 65,550, 5,400 under 70,950 as loaded.
  it('tells seats at one arm apart by station', () => {
    const zones = [
      ['row-1', 'row-2-left'],
      ['row-2-right', 'row-3'],
    ];
    const kept = find(zones, { zoneControl: 'passenger' });
    expect(kept).toMatchObject({ forwardMoment: 8100, aftMoment: 0 });
    expect(kept.forwardMostSeating.slice(3)).toEqual([
      { loadIndex: 5, weight: 180, stationId: 'row-2-right', arm: 228 },
      { loadIndex: 6, weight: 95, stationId: 'row-3', arm: 258 },
    ]);
    // Counted: forward as in one zone; aft 390 × 258 + 150 × 228 + 215 × 198.
    expect(find(zones)).toMatchObject({ forwardMoment: 9000, aftMoment: 5100 });
  });

  // A pilot of 170 lb and a passenger of 200 lb on the crew bench at 150 in,
  // 150 lb in row 3. With the pilot fixed, the passenger may sit aft: 200 ×
  // 108 = 21,600. With the pilot free too, 23,760; with the bench left out,
  // nothing, though the passenger can move.
  it('keeps fixed persons in their seats', () => {
    const bench: Load[] = [
      { stationId: 'crew', kind: 'person', weight: 170 },
      { stationId: 'crew', kind: 'person', weight: 200 },
      { stationId: 'row-3', kind: 'person', weight: 150 },
    ];
    expect(
      find([['crew', 'row-3']], { fixedLoadIndexes: [0] }, bench),
    ).toMatchObject({
      forwardMoment: 0,
      aftMoment: 21600,
      loadedMoment: 68700,
      unzonedPersons: [],
    });
    expect(find([['crew', 'row-3']], {}, bench)).toMatchObject({
      aftMoment: 23760,
    });
    expect(find([['row-3']], {}, bench)).toMatchObject({
      forwardMoment: 0,
      aftMoment: 0,
      unzonedPersons: [0, 1],
    });
  });

  // 190 lb in each of the same five seats: 190 × 1,140 as loaded, 190 ×
  // 1,110 forward and 190 × 1,170 aft.
  it('works standard weights the same way', () => {
    const standard = loads.map((load) =>
      load.stationId === 'crew' ? load : { ...load, weight: 190 },
    );
    expect(find([cabin], {}, standard)).toMatchObject({
      forwardMoment: 5700,
      aftMoment: 5700,
    });
  });

  // Every seat taken, 170 lb in row 2's right seat: as loaded 211,050,
  // forward 205,650, aft 216,150.
  it('curtails a full cabin of unequal weights', () => {
    const full: Load[] = [
      ...loads,
      { stationId: 'row-2-right', kind: 'person', weight: 170 },
    ];
    expect(find([cabin], {}, full)).toMatchObject({
      forwardMoment: 5400,
      aftMoment: 5100,
    });
    const equal = full.map((load) => ({ ...load, weight: 180 }));
    expect(find([cabin], {}, equal)).toMatchObject({
      forwardMoment: 0,
      aftMoment: 0,
    });
  });

  it('gives nothing with no passengers or no zones', () => {
    expect(find([cabin], {}, loads.slice(0, 2))).toEqual({
      forwardMoment: 0,
      aftMoment: 0,
      loadedMoment: 0,
      forwardMostSeating: [],
      forwardMostMoment: 0,
      aftMostSeating: [],
      aftMostMoment: 0,
      unzonedPersons: [0, 1],
      unzonedSeats: [],
    });
    expect(find([])).toMatchObject({
      forwardMoment: 0,
      aftMoment: 0,
      unzonedPersons: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(
      find([['row-3']], {}, [
        { stationId: 'row-3', kind: 'person', weight: 180 },
      ]),
    ).toMatchObject({ forwardMoment: 0, aftMoment: 0 });
  });

  // A 0 lb passenger is an empty seat: 150 lb alone is 29,700 as loaded and
  // forward, and 150 × 258 = 38,700 aft.
  it('treats a zero weight as an empty seat', () => {
    expect(
      find([cabin], {}, [
        { stationId: 'row-1', kind: 'person', weight: 150 },
        { stationId: 'row-3', kind: 'person', weight: 0 },
      ]),
    ).toMatchObject({ forwardMoment: 0, aftMoment: 9000 });
  });

  it('leaves objects where they are, taking no seat', () => {
    const withObjects: Load[] = [
      ...loads,
      { stationId: 'row-1', kind: 'object', weight: 15 },
      { stationId: 'row-2-right', kind: 'object', weight: 40 },
      { stationId: 'baggage', kind: 'object', weight: 100 },
    ];
    expect(find([cabin], {}, withObjects)).toEqual(find([cabin]));
  });

  // 210 lb becomes 110: as loaded 270 × 198 + 110 × 228 + 275 × 258 =
  // 149,490; forward-most 330 × 198 + 230 × 228 + 95 × 258 = 142,290; aft-most
  // 330 × 258 + 230 × 228 + 95 × 198 = 156,390.
  it('gives a curtailment for the loads it is given', () => {
    const lighter = loads.map((load) =>
      load.weight === 210 ? { ...load, weight: 110 } : load,
    );
    expect(find([cabin], {}, lighter)).toMatchObject({
      forwardMoment: 7200,
      aftMoment: 6900,
      loadedMoment: 149490,
    });
  });

  // A pilot of 170 lb alone on the crew bench, fixed, 210 lb in row 1 and
  // 150 lb in row 2's left seat, zoned with only those two stations. Held to
  // them, 210 aft is 210 × 228 + 150 × 198 = 77,580, 1,800 over 75,780 as
  // loaded; with the whole cabin zoned, both in row 3 is 360 × 258 = 92,880,
  // 17,100 over. The bench's free seat, row 2's right seat and row 3 are
  // listed.
  it('lists the free seats in no zone', () => {
    const partial: Load[] = [
      { stationId: 'crew', kind: 'person', weight: 170 },
      { stationId: 'row-1', kind: 'person', weight: 210 },
      { stationId: 'row-2-left', kind: 'person', weight: 150 },
    ];
    expect(
      find([['row-1', 'row-2-left']], { fixedLoadIndexes: [0] }, partial),
    ).toMatchObject({
      forwardMoment: 4500,
      aftMoment: 1800,
      unzonedPersons: [],
      unzonedSeats: ['crew', 'row-2-right', 'row-3'],
    });
    expect(find([cabin], { fixedLoadIndexes: [0] }, partial)).toMatchObject({
      forwardMoment: 4500,
      aftMoment: 17100,
      unzonedSeats: ['crew'],
    });
    expect(
      find([['crew', ...cabin]], { fixedLoadIndexes: [0] }, partial),
    ).toMatchObject({ unzonedSeats: [] });
    expect(find([cabin]).unzonedSeats).toEqual([]);

    const withFixedWeight: AircraftProfile = {
      ...cabinProfile,
      stations: [
        ...cabinProfile.stations,
        { type: 'seat', id: 'attendant', arm: 280, fixedWeight: 180 },
      ],
    };
    expect(find([cabin], {}, loads, withFixedWeight).unzonedSeats).toEqual([]);
  });

  // Ours, in kg and mm: ten single seats either side of the datum, each with
  // 88.5 kg. Every seating has the same moment, zero, but summed in load
  // order it rounds to 1.2e-9 kg·mm under the forward-most seating's: an
  // error of the size of the terms, 8.7 million kg·mm in all, not of the sum.
  it('takes rounding of moments that cancel as no shift', () => {
    const arms = [
      -10158.8, -7711.9, -14789, 10158.8, 7711.9, -4174.7, 14789, 4174.7,
      12173.3, -12173.3,
    ];
    const metric: AircraftProfile = {
      ...cabinProfile,
      weightUnit: 'kg',
      lengthUnit: 'mm',
      stations: arms.map((arm, index) => ({
        type: 'seat',
        id: `seat-${index}`,
        arm,
      })),
    };
    const seated: Load[] = arms.map((_, index) => ({
      stationId: `seat-${index}`,
      kind: 'person',
      weight: 88.5,
    }));
    const ids = arms.map((_, index) => `seat-${index}`);
    expect(find([ids], {}, seated, metric)).toMatchObject({
      forwardMoment: 0,
      aftMoment: 0,
    });
  });

  it('throws for more passengers than seats, a station in two zones or a fixed load that is not a person', () => {
    const lapChild: Load[] = [
      ...loads,
      { stationId: 'row-1', kind: 'person', weight: 20 },
    ];
    expect(() => find([cabin], {}, lapChild)).toThrow(RangeError);
    expect(() =>
      find([
        ['row-1', 'row-2-left'],
        ['row-2-left', 'row-3'],
      ]),
    ).toThrow(RangeError);
    expect(() => find([cabin], { fixedLoadIndexes: [7] })).toThrow(RangeError);
    expect(() =>
      find([cabin], { fixedLoadIndexes: [7] }, [
        ...loads,
        { stationId: 'row-1', kind: 'object', weight: 15 },
      ]),
    ).toThrow(RangeError);
  });

  it('throws as findCabinZone does', () => {
    expect(() => find([['row-1', 'row-1']])).toThrow(RangeError);
    expect(() => find([['row-4']])).toThrow(RangeError);
    expect(() => find([['baggage']])).toThrow(RangeError);
  });

  // Ours: single seats at 2 and 3 m. 80 kg at 2 m and 60 kg at 3 m is
  // 340 kg·m as loaded and forward; 80 × 3 + 60 × 2 = 360 aft.
  it('works in the units it is given', () => {
    const metric: AircraftProfile = {
      ...cabinProfile,
      weightUnit: 'kg',
      lengthUnit: 'm',
      stations: [
        { type: 'seat', id: 'front', arm: 2 },
        { type: 'seat', id: 'back', arm: 3 },
      ],
    };
    expect(
      find(
        [['front', 'back']],
        {},
        [
          { stationId: 'front', kind: 'person', weight: 80 },
          { stationId: 'back', kind: 'person', weight: 60 },
        ],
        metric,
      ),
    ).toMatchObject({ forwardMoment: 0, aftMoment: 20 });
  });

  // Zone 1's App. D curtailment at 133 lb is 7,980 each side.
  it('adds to the standard-weights curtailment', () => {
    const withSeating = curtailCgEnvelopes(
      cabinProfile,
      findSeatingCurtailment([zone1], 133),
    );
    expect(
      curtailCgEnvelopes(withSeating, find([cabin])).cgEnvelopes[0]
        ?.curtailment,
    ).toEqual({ forwardMoment: 16980, aftMoment: 16680 });
  });

  // Every seating of random passengers in random zones lies between the two
  // seatings, and both are reached. Some persons are fixed, some stations are
  // in no zone, and objects sit on seats and in the hold.
  it('bounds every seating the zones allow', () => {
    let state = 20261213;
    const random = (below: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * below);
    };
    const weightsToPick = [0, 95, 120, 150, 150, 180, 210, 77.3];

    for (let trial = 0; trial < 300; trial += 1) {
      const seatStations = Array.from({ length: 2 + random(4) }, (_, index) => {
        const arm = 150 + 10 * random(12);
        return random(2) === 0
          ? { type: 'seat' as const, id: `s${index}`, arm, seats: 1 }
          : {
              type: 'seatRow' as const,
              id: `s${index}`,
              arm,
              seats: 1 + random(2),
            };
      });
      const profile: AircraftProfile = {
        ...cabinProfile,
        stations: [
          ...seatStations.map((station) =>
            station.type === 'seat'
              ? { type: station.type, id: station.id, arm: station.arm }
              : station,
          ),
          { type: 'cargo', id: 'hold', arm: 300 },
        ],
      };
      const zoneOfStation = new Map(
        seatStations.map(({ id }) => [id, random(3) - 1]),
      );
      const zones = [0, 1]
        .map((zoneIndex) =>
          seatStations
            .filter(({ id }) => zoneOfStation.get(id) === zoneIndex)
            .map(({ id }) => id),
        )
        .filter((zone) => zone.length > 0);
      const zoneOf = (id: string): number =>
        zones.findIndex((zone) => zone.includes(id));

      const seats = seatStations.flatMap((station) =>
        Array.from({ length: station.seats }, () => station),
      );
      const persons: Load[] = seats
        .filter(() => random(4) !== 0)
        .slice(0, 6)
        .map(({ id }) => ({
          stationId: id,
          kind: 'person',
          weight: weightsToPick[random(weightsToPick.length)] ?? 0,
        }));
      const trialLoads: Load[] = persons.flatMap((load) =>
        random(4) === 0
          ? [{ stationId: load.stationId, kind: 'object', weight: 30 }, load]
          : [load],
      );
      trialLoads.push({ stationId: 'hold', kind: 'object', weight: 50 });
      const fixedLoadIndexes = trialLoads.flatMap((load, index) =>
        load.kind === 'person' && random(4) === 0 ? [index] : [],
      );

      const isMovable = (load: Load, index: number): boolean =>
        load.kind === 'person' &&
        zoneOf(load.stationId) >= 0 &&
        !fixedLoadIndexes.includes(index);
      const movable = trialLoads.filter(isMovable);
      const freeSeats = seats.filter(
        (seat, seatIndex) =>
          zoneOf(seat.id) >= 0 &&
          seats.slice(0, seatIndex).filter(({ id }) => id === seat.id).length >=
            trialLoads.filter(
              (load, index) =>
                load.stationId === seat.id && fixedLoadIndexes.includes(index),
            ).length,
      );
      const counts = zones.map(
        (_, zoneIndex) =>
          movable.filter(({ stationId }) => zoneOf(stationId) === zoneIndex)
            .length,
      );
      const personsAt = (id: string): number =>
        trialLoads.filter(
          (load) => load.stationId === id && load.kind === 'person',
        ).length;

      for (const zoneControl of ['count', 'passenger'] as const) {
        let least = Infinity;
        let most = -Infinity;
        const place = (taken: readonly number[], moment: number): void => {
          const next = movable[taken.length];
          if (next === undefined) {
            const occupied = zones.map(
              (_, zoneIndex) =>
                taken.filter(
                  (seatIndex) =>
                    zoneOf(freeSeats[seatIndex]?.id ?? '') === zoneIndex,
                ).length,
            );
            if (
              occupied.every((count, zoneIndex) => count === counts[zoneIndex])
            ) {
              least = Math.min(least, moment);
              most = Math.max(most, moment);
            }
            return;
          }
          freeSeats.forEach((seat, seatIndex) => {
            const sameZone = zoneOf(seat.id) === zoneOf(next.stationId);
            if (
              !taken.includes(seatIndex) &&
              (zoneControl === 'count' || sameZone)
            ) {
              place([...taken, seatIndex], moment + next.weight * seat.arm);
            }
          });
        };
        place([], 0);

        const result = find(
          zones,
          { zoneControl, fixedLoadIndexes },
          trialLoads,
          profile,
        );
        expect(result.loadedMoment).toBeCloseTo(
          movable.reduce(
            (sum, { stationId, weight }) =>
              sum +
              weight *
                (seatStations.find(({ id }) => id === stationId)?.arm ?? 0),
            0,
          ),
          6,
        );
        expect(result.forwardMostMoment).toBeCloseTo(least, 6);
        expect(result.aftMostMoment).toBeCloseTo(most, 6);
        expect(result.forwardMoment).toBeCloseTo(
          result.loadedMoment - least,
          6,
        );
        expect(result.aftMoment).toBeCloseTo(most - result.loadedMoment, 6);
        expect(result.unzonedPersons).toEqual(
          trialLoads.flatMap((load, index) =>
            load.kind === 'person' &&
            zoneOf(load.stationId) < 0 &&
            !fixedLoadIndexes.includes(index)
              ? [index]
              : [],
          ),
        );
        expect(result.unzonedSeats).toEqual(
          seatStations
            .filter(
              ({ id, seats: count }) => zoneOf(id) < 0 && count > personsAt(id),
            )
            .map(({ id }) => id),
        );
      }
    }
  });

  // With fuel burned between takeoff and landing, the curtailed check passes
  // a loading exactly when both worst seatings pass the manufacturer's
  // envelope, at takeoff and at landing.
  it('checks the worst seatings through the envelope in every phase', () => {
    const fuelled: AircraftProfile = {
      ...cabinProfile,
      fuelTanks: [{ id: 'main', capacity: 1000, unusableFuel: 10, arm: 235 }],
    };
    const curtailment = find([cabin]);
    const reseat = (seating: readonly SeatedPassenger[]): Load[] => [
      ...loads.slice(0, 2),
      ...seating.map(({ stationId, weight }) => ({
        stationId,
        kind: 'person' as const,
        weight,
      })),
    ];
    const phasesOf = (profile: AircraftProfile, seated: Load[]) =>
      findLoadingPhases(profile, {
        installedEquipmentIds: [],
        loads: seated,
        fuelLoads: [{ tankId: 'main', weight: 800, basis: 'total' }],
        startAndTaxiFuel: 20,
        fuelBurned: 600,
      });

    let curtailedOnly = 0;
    for (let arm = 195.03; arm <= 216; arm += 0.17) {
      const profile = { ...fuelled, basicEmptyArm: arm };
      const [envelope] = profile.cgEnvelopes as [CgEnvelope];
      const [curtailedEnvelope] = curtailCgEnvelopes(profile, curtailment)
        .cgEnvelopes as [CgEnvelope];
      const loaded = phasesOf(profile, loads);
      const forward = phasesOf(profile, reseat(curtailment.forwardMostSeating));
      const aft = phasesOf(profile, reseat(curtailment.aftMostSeating));

      for (const phase of ['takeoff', 'landing'] as const) {
        const isWithin = (
          envelopeToCheck: CgEnvelope,
          { weight, arm: cgArm }: { weight: number; arm: number },
        ) => findEnvelopeStatus(envelopeToCheck, weight, cgArm) === 'within';
        const bothWithin =
          isWithin(envelope, forward[phase]) && isWithin(envelope, aft[phase]);
        const curtailedWithin = isWithin(curtailedEnvelope, loaded[phase]);
        expect(curtailedWithin).toBe(bothWithin);
        if (!curtailedWithin && isWithin(envelope, loaded[phase])) {
          curtailedOnly += 1;
        }
      }
    }
    expect(curtailedOnly).toBeGreaterThan(0);
  });
});

describe('curtailCgEnvelopes with no CG range', () => {
  // UK HADS data sheet HM16 (Tanarg 912 / iXess 15), issue 7: 250 kg
  // typical empty weight ((5)(f)), 450 kg maximum ((7)(A)), seats of 55-120
  // kg front and up to 120 kg rear, 240 kg in all ((7)(B)), the cockpit
  // weight including seats and baggage (Annex D(c)), front bags of 5 kg each
  // side and a 14 kg luggage box (Annex D(f)), and 65 litres of fuel as 47 kg
  // ((5)(h)). Its empty weight holds no unusable fuel, so none is in it here.
  // The arms are ours: a weight-shift-control aircraft has no CG range
  // (FAA-H-8083-1B p. 1-6).
  const trike: AircraftProfile = {
    aircraftCategory: 'weightShiftControl',
    weightUnit: 'kg',
    lengthUnit: 'mm',
    basicEmptyWeight: 250,
    basicEmptyArm: 0,
    maxRampWeight: 450,
    maxTakeoffWeight: 450,
    maxLandingWeight: 450,
    stations: [
      { type: 'seat', id: 'front', arm: 0, maxWeight: 120, minWeight: 55 },
      { type: 'seat', id: 'rear', arm: 0, maxWeight: 120 },
      { type: 'cargo', id: 'frontBagLeft', arm: 0, maxWeight: 5 },
      { type: 'cargo', id: 'frontBagRight', arm: 0, maxWeight: 5 },
      { type: 'cargo', id: 'luggageBox', arm: 0, maxWeight: 14 },
    ],
    combinedLimits: [
      {
        id: 'cockpit',
        stationIds: [
          'front',
          'rear',
          'frontBagLeft',
          'frontBagRight',
          'luggageBox',
        ],
        maxWeight: 240,
      },
    ],
    fuelTanks: [{ id: 'main', arm: 0, capacity: 47, unusableFuel: 0 }],
    cgEnvelopes: [],
  };

  it('has no envelope to curtail', () => {
    expect(
      curtailCgEnvelopes(trike, { forwardMoment: 1, aftMoment: 1 }),
    ).toEqual(trike);
    expect(removeCgCurtailments(trike)).toEqual(trike);
  });
});
