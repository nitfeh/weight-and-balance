import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
  checkLoadingPhases,
  findCgPath,
  findFuelBurnBeforeLanding,
  findLoadingPhases,
} from '@/weight-and-balance.js';

/** The landing's least weight margin, flat maximum and line, for one envelope. */
const findLandingMargin = (
  profile: AircraftProfile,
  loading: Loading,
  fuelBurned: number,
  envelopeIndex = 0,
): number => {
  const { landing } = checkLoadingPhases(
    profile,
    findLoadingPhases(profile, { ...loading, fuelBurned }),
  );
  return Math.min(
    landing.weightMargin,
    landing.maxLandingWeightLines?.[envelopeIndex]?.weightMargin ?? Infinity,
  );
};

describe('findFuelBurnBeforeLanding: a maximum landing weight', () => {
  // FAA-H-8083-1B, Fig. 5-1 (p. 5-2): 3,100 lb for takeoff and flight, 2,950 lb
  // for landing.
  const fig51: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1874,
    basicEmptyArm: 36.1,
    maxRampWeight: 3100,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 2950,
    stations: [
      { type: 'seatRow', id: 'front', arm: 37, seats: 2 },
      { type: 'seatRow', id: 'rear', arm: 74, seats: 2 },
      { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
      { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
    ],
    fuelTanks: [
      { id: 'left', arm: 46.6, capacity: 276, unusableFuel: 12 },
      { id: 'right', arm: 46.6, capacity: 276, unusableFuel: 12 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 2250, arm: 33.0 },
          { weight: 3100, arm: 40.9 },
        ],
        aftLimits: [
          { weight: 2250, arm: 46.0 },
          { weight: 3100, arm: 46.0 },
        ],
      },
    ],
  };
  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3): 3,027 lb at takeoff. Ours: 100 lb
  // burned en route.
  const fig53: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 120 },
      { stationId: 'front', kind: 'person', weight: 180 },
      { stationId: 'rear', kind: 'person', weight: 175 },
      { stationId: 'baggage-a', kind: 'object', weight: 100 },
      { stationId: 'baggage-b', kind: 'object', weight: 50 },
    ],
    fuelLoads: [
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 264, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 100,
  };

  // "It would need to fly long enough to burn 77 pounds" (p. 5-6).
  it('finds the 77 lb FAA Fig. 5-3 burns before it can land', () => {
    expect(
      findFuelBurnBeforeLanding(fig51, fig53, { category: 'normal' }),
    ).toEqual({
      status: 'found',
      fuelBurned: 77,
      fuelUsed: 77,
      isLandableAtTakeoff: false,
    });
  });

  it('counts start and taxi fuel in the fuel used, not the fuel burned', () => {
    // Ours: 10 lb of the fuel used for start and taxi, so 3,017 lb at takeoff.
    expect(
      findFuelBurnBeforeLanding(
        fig51,
        { ...fig53, startAndTaxiFuel: 10 },
        { category: 'normal' },
      ),
    ).toEqual({
      status: 'found',
      fuelBurned: 67,
      fuelUsed: 77,
      isLandableAtTakeoff: false,
    });
  });

  it('finds the burn when the planned landing is exactly at it', () => {
    expect(
      findFuelBurnBeforeLanding(
        fig51,
        { ...fig53, fuelBurned: 77 },
        { category: 'normal' },
      ),
    ).toEqual({
      status: 'found',
      fuelBurned: 77,
      fuelUsed: 77,
      isLandableAtTakeoff: false,
    });
  });

  it('reports a planned landing short of the burn as not reached', () => {
    expect(
      findFuelBurnBeforeLanding(
        fig51,
        { ...fig53, fuelBurned: 76 },
        { category: 'normal' },
      ),
    ).toEqual({ status: 'notReached' });
  });

  it('reports a loading under the maximum landing weight at takeoff as landable there', () => {
    // Ours: no baggage, 2,877 lb at takeoff.
    const noBaggage: Loading = {
      ...fig53,
      loads: fig53.loads.filter(
        ({ stationId }) => !stationId.startsWith('baggage'),
      ),
    };

    expect(
      findFuelBurnBeforeLanding(fig51, noBaggage, { category: 'normal' }),
    ).toEqual({ status: 'landableAtTakeoff' });
  });

  it("leaves out the destination's maximum landing weight and the alternates", () => {
    const withAerodromes: Loading = {
      ...fig53,
      aerodromeMaxLandingWeight: 2900,
      alternates: [{ alternateFuel: 20, aerodromeMaxLandingWeight: 2800 }],
    };

    expect(
      findFuelBurnBeforeLanding(fig51, withAerodromes, { category: 'normal' }),
    ).toEqual({
      status: 'found',
      fuelBurned: 77,
      fuelUsed: 77,
      isLandableAtTakeoff: false,
    });
  });

  it('ignores a problem with an alternate', () => {
    // Ours: alternate fuel over the 428 lb left at landing.
    const overAlternate: Loading = {
      ...fig53,
      alternates: [{ alternateFuel: 500 }],
    };

    expect(() => findLoadingPhases(fig51, overAlternate)).toThrow(RangeError);
    expect(
      findFuelBurnBeforeLanding(fig51, overAlternate, { category: 'normal' }),
    ).toEqual({
      status: 'found',
      fuelBurned: 77,
      fuelUsed: 77,
      isLandableAtTakeoff: false,
    });
  });

  it('throws for a CG path problem whether or not the planned landing is over a limit', () => {
    // Ours: the left tank's moment table starts at 100 lb, and the left tank
    // burns empty first, so its fuel passes below the table on the way. The
    // landing alone has no problem: the tank is empty there.
    const gapped: AircraftProfile = {
      ...fig51,
      fuelTanks: [
        {
          id: 'left',
          capacity: 276,
          unusableFuel: 12,
          momentTable: [
            { weight: 100, moment: 4660 },
            { weight: 264, moment: 12302.4 },
          ],
        },
        { id: 'right', arm: 46.6, capacity: 276, unusableFuel: 12 },
      ],
    };
    const leftFirst: Loading = {
      ...fig53,
      fuelBurned: 300,
      burnSequence: [{ tankIds: ['left'] }, { tankIds: ['right'] }],
    };
    // Ours: a 2,700 lb maximum landing weight, which the 2,727 lb landing is
    // over.
    const lowerLanding: AircraftProfile = { ...gapped, maxLandingWeight: 2700 };

    for (const on of [gapped, lowerLanding]) {
      expect(() => findLoadingPhases(on, leftFirst)).not.toThrow();
      expect(() =>
        findFuelBurnBeforeLanding(on, leftFirst, { category: 'normal' }),
      ).toThrow(/below its moment table/);
    }
  });

  it('throws for a category with no envelope', () => {
    expect(() =>
      findFuelBurnBeforeLanding(fig51, fig53, { category: 'utility' }),
    ).toThrow(RangeError);
  });

  // FAA-H-8083-1B, Fig. 9-36 (p. 9-12): a 171,000 lb cruise weight, taken here
  // as the takeoff weight, and a 142,500 lb maximum landing weight. Ours: the
  // rest of the profile and the loading.
  it('finds the 28,500 lb of FAA Fig. 9-36', () => {
    const transport: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 100500,
      basicEmptyArm: 580,
      maxRampWeight: 185000,
      maxTakeoffWeight: 184200,
      maxLandingWeight: 142500,
      stations: [{ type: 'cargo', id: 'cargo', arm: 580 }],
      fuelTanks: [{ id: 'main', arm: 580, capacity: 70000, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'transport',
          forwardLimits: [
            { weight: 100000, arm: 560 },
            { weight: 184200, arm: 560 },
          ],
          aftLimits: [
            { weight: 100000, arm: 600 },
            { weight: 184200, arm: 600 },
          ],
        },
      ],
    };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [{ stationId: 'cargo', kind: 'object', weight: 16500 }],
      fuelLoads: [{ tankId: 'main', weight: 54000, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 40000,
    };

    expect(
      findFuelBurnBeforeLanding(transport, loading, { category: 'transport' }),
    ).toEqual({
      status: 'found',
      fuelBurned: 28500,
      fuelUsed: 28500,
      isLandableAtTakeoff: false,
    });
  });
});

describe('findFuelBurnBeforeLanding: a maximum landing weight line', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10): the maximum landing weight runs from 3,210 lb at 141.4 in to
  // 3,400 lb at 142.7 in. From the SR20 excerpt (p. 2-9): seats at 143.5 and
  // 180 in, fuel at 154.9 in. Ours: the empty weight, the other maximums, the
  // tank capacities, an aft tank at 175 in, and an envelope that reaches
  // 3,400 lb.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2400,
    basicEmptyArm: 139,
    maxRampWeight: 3400,
    maxTakeoffWeight: 3400,
    maxLandingWeight: 3400,
    maxLandingWeightLine: [
      { arm: 141.4, weight: 3210 },
      { arm: 142.7, weight: 3400 },
    ],
    stations: [
      { type: 'seatRow', id: 'front', arm: 143.5, seats: 2 },
      { type: 'seatRow', id: 'rear', arm: 180, seats: 2 },
    ],
    fuelTanks: [
      { id: 'main', arm: 154.9, capacity: 552, unusableFuel: 12 },
      { id: 'aft', arm: 175, capacity: 60, unusableFuel: 0 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 2100, arm: 137.8 },
          { weight: 2700, arm: 138.5 },
          { weight: 3210, arm: 141.4 },
          { weight: 3400, arm: 142 },
        ],
        aftLimits: [
          { weight: 2100, arm: 148.1 },
          { weight: 3400, arm: 148.1 },
        ],
      },
    ],
  };
  // Ours: two 215 lb people in front and 536 lb of fuel, 6 lb for start and
  // taxi and 300 lb en route. Takeoff is 3,360 lb at 142.08 in.
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 215 },
      { stationId: 'front', kind: 'person', weight: 215 },
    ],
    fuelLoads: [{ tankId: 'main', weight: 536, basis: 'usable' }],
    startAndTaxiFuel: 6,
    fuelBurned: 300,
  };
  // Hand-worked: the line through (141.4, 3,210) and (142.7, 3,400) meets the
  // weight W = 3,360 − b where W² = 3,210W + (190 ÷ 1.3)(M − 141.4W), with M =
  // 477,402 − 154.9b, at b = 118.5425630837 lb.
  const burnToLine = 118.5425630837;

  /** The burn found, which the landing passes at and fails just short of. */
  const findLeastBurn = (
    on: AircraftProfile,
    flight: Loading,
    category: string,
    envelopeIndex: number,
  ): number => {
    const result = findFuelBurnBeforeLanding(on, flight, { category });
    if (result.status !== 'found') {
      throw new Error(`Expected a burn, got ${result.status}`);
    }
    const { fuelBurned, fuelUsed } = result;
    expect(fuelUsed).toBe(flight.startAndTaxiFuel + fuelBurned);
    expect(
      findLandingMargin(
        on,
        flight,
        fuelUsed - flight.startAndTaxiFuel,
        envelopeIndex,
      ),
    ).toBeGreaterThanOrEqual(0);
    expect(
      findLandingMargin(on, flight, fuelBurned, envelopeIndex),
    ).toBeGreaterThanOrEqual(0);
    expect(
      findLandingMargin(on, flight, fuelBurned - 1e-9, envelopeIndex),
    ).toBeLessThan(0);
    return fuelBurned;
  };

  it('finds the burn after which the landing meets the line, not the excess at takeoff', () => {
    expect(findLeastBurn(profile, loading, 'normal', 0)).toBeCloseTo(
      burnToLine,
      9,
    );
    // The landing at takeoff is 50.04 lb over the line there, less than the
    // burn: the line's weight falls as the CG moves forward with the burn.
    expect(findLandingMargin(profile, loading, 0)).toBeCloseTo(-50.0412088, 6);
  });

  it('finds the same burn when the aft tank burns first', () => {
    // Ours: 60 lb of the fuel in the aft tank, burned first. The landing at
    // takeoff is 2.83 lb over the line, and 26.64 lb over after 54 lb.
    const aftFirst: Loading = {
      ...loading,
      fuelLoads: [
        { tankId: 'main', weight: 476, basis: 'usable' },
        { tankId: 'aft', weight: 60, basis: 'usable' },
      ],
      burnSequence: [{ tankIds: ['aft'] }, { tankIds: ['main'] }],
    };

    expect(findLandingMargin(profile, aftFirst, 0)).toBeCloseTo(-2.8282967, 6);
    expect(findLandingMargin(profile, aftFirst, 54)).toBeCloseTo(
      -26.6366048,
      6,
    );
    expect(findLeastBurn(profile, aftFirst, 'normal', 0)).toBeCloseTo(
      burnToLine,
      9,
    );
  });

  it('says when the takeoff itself is landable though a later point is not', () => {
    // Ours: the aft-first loading with the second front seat at 205 lb. The
    // landing at takeoff is 6.69 lb under the line, 17.36 lb over after 54 lb
    // and under again after 100 lb.
    const lighter: Loading = {
      ...loading,
      loads: [
        { stationId: 'front', kind: 'person', weight: 215 },
        { stationId: 'front', kind: 'person', weight: 205 },
      ],
      fuelLoads: [
        { tankId: 'main', weight: 476, basis: 'usable' },
        { tankId: 'aft', weight: 60, basis: 'usable' },
      ],
      burnSequence: [{ tankIds: ['aft'] }, { tankIds: ['main'] }],
    };

    expect(findLandingMargin(profile, lighter, 0)).toBeCloseTo(6.6948335, 6);
    expect(findLandingMargin(profile, lighter, 54)).toBeCloseTo(-17.3573562, 6);
    expect(
      findFuelBurnBeforeLanding(profile, lighter, { category: 'normal' }),
    ).toMatchObject({ status: 'found', isLandableAtTakeoff: true });
    expect(findLeastBurn(profile, lighter, 'normal', 0)).toBeCloseTo(
      95.8483684915,
      9,
    );
  });

  it('finds a burn whose fuel used less the start and taxi fuel passes too', () => {
    // Ours: 4.18 lb for start and taxi. The burn 120.36256308366934 passes,
    // but its fuel used, 124.54256308366934, less 4.18 is an ulp lower and
    // fails.
    const taxi418: Loading = { ...loading, startAndTaxiFuel: 4.18 };
    expect(
      findLandingMargin(profile, taxi418, 120.36256308366934),
    ).toBeGreaterThanOrEqual(0);
    expect(
      findLandingMargin(profile, taxi418, 124.54256308366934 - 4.18),
    ).toBeLessThan(0);

    expect(findLeastBurn(profile, taxi418, 'normal', 0)).toBe(
      120.36256308366936,
    );
    for (let hundredths = 1; hundredths <= 1200; hundredths += 1) {
      findLeastBurn(
        profile,
        { ...loading, startAndTaxiFuel: hundredths / 100 },
        'normal',
        0,
      );
    }
  });

  it('reports the planned burn when it is the least, though its fuel used less the start and taxi fuel fails', () => {
    // Ours: 4.43 lb for start and taxi, and the planned landing just past the
    // line: the burn 1e-9 lb less is over it.
    const atLine: Loading = {
      ...loading,
      startAndTaxiFuel: 4.43,
      fuelBurned: 120.11256308368117,
    };
    const result = findFuelBurnBeforeLanding(profile, atLine, {
      category: 'normal',
    });

    expect(result).toEqual({
      status: 'found',
      fuelBurned: 120.11256308368117,
      fuelUsed: 124.54256308368116,
      isLandableAtTakeoff: false,
    });
    expect(
      findLandingMargin(profile, atLine, 120.11256308368117),
    ).toBeGreaterThanOrEqual(0);
    expect(
      findLandingMargin(profile, atLine, 120.11256308368117 - 1e-9),
    ).toBeLessThan(0);
    expect(
      findLandingMargin(profile, atLine, 124.54256308368116 - 4.43),
    ).toBeLessThan(0);
  });

  it('solves a moment table tank and burn steps of a given weight exactly', () => {
    // Ours: the main tank's moment from a table instead of an arm, and 30 lb
    // from the aft tank, 50 lb from the main tank, the rest of the aft tank,
    // then the main tank. Between fuel used 110 and 236 lb the aft tank is
    // empty and the main tank goes from 426 to 300 lb on the table's 300 to
    // 540 lb rows, 37,300 lb-in over 240 lb. Hand-worked: at fuel used u the
    // weight is 3,256 − (u − 110) and the moment 333,600 + 430 × 143.5 +
    // 46,400 + (426 − (u − 110)) × 37,300 ÷ 240, 461,287.5 at u = 110; they
    // meet the line at u = 126.0262417730 lb, a burn of 120.0262417730 lb.
    // The landing is over the line from takeoff to 53.4 lb burned, and from
    // 91.6 lb to that burn.
    const tabled: AircraftProfile = {
      ...profile,
      fuelTanks: [
        {
          id: 'main',
          capacity: 552,
          unusableFuel: 12,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 100, moment: 15400 },
            { weight: 300, moment: 46400 },
            { weight: 540, moment: 83700 },
          ],
        },
        { id: 'aft', arm: 175, capacity: 60, unusableFuel: 0 },
      ],
    };
    const stepped: Loading = {
      ...loading,
      fuelLoads: [
        { tankId: 'main', weight: 476, basis: 'usable' },
        { tankId: 'aft', weight: 60, basis: 'usable' },
      ],
      burnSequence: [
        { tankIds: ['aft'], weight: 30 },
        { tankIds: ['main'], weight: 50 },
        { tankIds: ['aft'] },
        { tankIds: ['main'] },
      ],
    };

    expect(findLandingMargin(tabled, stepped, 53.3)).toBeLessThan(0);
    expect(findLandingMargin(tabled, stepped, 53.4)).toBeGreaterThan(0);
    expect(findLandingMargin(tabled, stepped, 91.5)).toBeGreaterThan(0);
    expect(findLandingMargin(tabled, stepped, 91.6)).toBeLessThan(0);
    const fuelBurned = findLeastBurn(tabled, stepped, 'normal', 0);
    expect(fuelBurned).toBeCloseTo(120.026241773, 9);
    expect(findCgPath(tabled, stepped).map(({ fuelUsed }) => fuelUsed)).toEqual(
      [0, 6, 30, 80, 110, 236, 306],
    );
    for (let burn = fuelBurned; burn <= 300; burn += 0.5) {
      expect(findLandingMargin(tabled, stepped, burn)).toBeGreaterThanOrEqual(
        0,
      );
    }
  });

  it('reports a planned landing over the line as not reached', () => {
    expect(
      findFuelBurnBeforeLanding(
        profile,
        { ...loading, fuelBurned: 60 },
        { category: 'normal' },
      ),
    ).toEqual({ status: 'notReached' });
  });

  it("reads the line over the CG range of the category's curtailment", () => {
    // Ours: a utility envelope curtailed by 1,000 lb-in each way. Its CG range
    // reaches forward of 141.4 in, where the line holds 3,210 lb, so the
    // landing meets the line only at 3,210 lb.
    const curtailed: AircraftProfile = {
      ...profile,
      cgEnvelopes: [
        ...profile.cgEnvelopes,
        ...profile.cgEnvelopes.map((envelope) => ({
          ...envelope,
          category: 'utility',
          curtailment: { forwardMoment: 1000, aftMoment: 1000 },
        })),
      ],
    };

    expect(
      findFuelBurnBeforeLanding(curtailed, loading, { category: 'utility' }),
    ).toEqual({
      status: 'found',
      fuelBurned: 150,
      fuelUsed: 156,
      isLandableAtTakeoff: false,
    });
    expect(findLandingMargin(curtailed, loading, 150, 1)).toBe(0);
    expect(findLeastBurn(curtailed, loading, 'normal', 0)).toBeCloseTo(
      burnToLine,
      9,
    );
  });

  it('checks the whole weight against the line and the weight on the gear against the maximum landing weight', () => {
    // Ours: a 100 lb hook load at 142 in, a 3,600 lb maximum gross weight and
    // a 3,300 lb maximum landing weight. Takeoff is 3,460 lb whole, 3,360 lb
    // on the gear.
    const withHook: AircraftProfile = {
      ...profile,
      maxLandingWeight: 3300,
      maxExternalLoadGrossWeight: 3600,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 142, maxWeight: 500 },
      ],
    };
    const hookLoading: Loading = {
      ...loading,
      loads: [
        ...loading.loads,
        { stationId: 'hook', kind: 'object', weight: 100 },
      ],
      fuelBurned: 500,
    };
    const { maxLandingWeightLine: _, ...withoutLine } = withHook;

    expect(
      findFuelBurnBeforeLanding(withoutLine, hookLoading, {
        category: 'normal',
      }),
    ).toEqual({
      status: 'found',
      fuelBurned: 60,
      fuelUsed: 66,
      isLandableAtTakeoff: false,
    });
    expect(
      findFuelBurnBeforeLanding(withHook, hookLoading, { category: 'normal' }),
    ).toEqual({
      status: 'found',
      fuelBurned: 250,
      fuelUsed: 256,
      isLandableAtTakeoff: false,
    });
  });
});

describe('findFuelBurnBeforeLanding with no CG range', () => {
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

  const person = (stationId: string, weight: number) =>
    ({ stationId, kind: 'person', weight }) as const;
  const loadingOf = (loads: Loading['loads'], fuel: number): Loading => ({
    installedEquipmentIds: [],
    loads,
    fuelLoads: [{ tankId: 'main', weight: fuel, basis: 'usable' }],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  });
  // HADS (5)(g): 172 kg of crew and 22 litres, 16 kg, of fuel.
  const crewAndHourOfFuel = loadingOf(
    [person('front', 86), person('rear', 86)],
    16,
  );
  // Ours: the same data on an airplane, which has a CG range.
  const airplane: AircraftProfile = { ...trike, aircraftCategory: 'airplane' };
  const noRange = new RangeError(
    'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
  );

  it('lands at takeoff within the maximum weight', () => {
    expect(findFuelBurnBeforeLanding(trike, crewAndHourOfFuel)).toEqual({
      status: 'landableAtTakeoff',
    });
  });

  // HADS (5)(i): at 262 kg empty, a kilogram more fuel than loading (g)
  // is over 450 kg and none of it burns.
  it('does not reach a landing over the maximum weight', () => {
    expect(
      findFuelBurnBeforeLanding(
        { ...trike, basicEmptyWeight: 262 },
        loadingOf([person('front', 86), person('rear', 86)], 17),
      ),
    ).toEqual({ status: 'notReached' });
  });

  it('throws for a category, and for none on an aircraft that has a CG range', () => {
    expect(() =>
      findFuelBurnBeforeLanding(trike, crewAndHourOfFuel, {
        category: 'normal',
      }),
    ).toThrow(new RangeError('No envelope in category "normal"'));
    expect(() =>
      findFuelBurnBeforeLanding(airplane, crewAndHourOfFuel),
    ).toThrow(noRange);
  });
});
