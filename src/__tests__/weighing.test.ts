import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type GearMeasurements,
  type Station,
  type VariableArmFuelTank,
  type Weighing,
  type WeighingPoint,
  checkEmptyWeightCgAgainstRange,
  checkEmptyWeightCgRange,
  convertLength,
  convertWeight,
  findCgAfterWeightChange,
  findFuelMoment,
  findFuelWeight,
  findLoadingPhases,
  findNoseOrTailWheelArm,
  findOilWeight,
  findPercentMac,
  findProfileProblems,
  findWeighedEmptyWeight,
  findWeighingProblems,
  fuelDensityPresets,
  oilDensityPresets,
} from '@/weight-and-balance.js';

const pounds = { weightUnit: 'lb', lengthUnit: 'in' } as const;

// FAA-H-8083-1B, Fig. 3-5 (p. 3-5), datum at the firewall (Fig. 3-6): right
// side 846 lb, tare 16, at 46.0; left side 852 lb, tare 16, at 46.0; nose
// 348 lb, tare 8, at -32.0. Net 2,006 lb, moment 65,756, CG 32.8.
const fig35Points: WeighingPoint[] = [
  { scaleReading: 846, tare: 16, arm: 46 },
  { scaleReading: 852, tare: 16, arm: 46 },
  { scaleReading: 348, tare: 8, arm: -32 },
];
const fig35: Weighing = { ...pounds, points: fig35Points, corrections: [] };

/** The same three readings with the main and nose weighing points at other arms. */
const atArms = (mainArm: number, noseArm: number): Weighing => ({
  ...pounds,
  points: [
    { scaleReading: 846, tare: 16, arm: mainArm },
    { scaleReading: 852, tare: 16, arm: mainArm },
    { scaleReading: 348, tare: 8, arm: noseArm },
  ],
  corrections: [],
});

describe('findWeighedEmptyWeight', () => {
  it('works Fig. 3-5: 2,006 lb, 65,756 lb-in, CG 32.8', () => {
    const result = findWeighedEmptyWeight(fig35);
    const total = { weight: 2006, moment: 65756, arm: 32.779661016949156 };

    expect(result).toEqual({
      points: [
        { netWeight: 830, moment: 38180 },
        { netWeight: 836, moment: 38456 },
        { netWeight: 340, moment: -10880 },
      ],
      asWeighed: total,
      emptyWeight: total,
    });
    expect(result.asWeighed.arm).toBeCloseTo(32.8, 1);
    // Fig. 3-9's formula with D = 46: the same CG, one ulp apart.
    expect(result.asWeighed.arm).toBeCloseTo(46 - (340 * 78) / 2006, 12);
  });

  describe("the four formulas, with D the main wheels' arm", () => {
    it('works Fig. 3-9, the datum forward of a nosewheel: 114.8', () => {
      const noseArm = findNoseOrTailWheelArm({
        landingGearType: 'nosewheel',
        mainWheelArm: 128,
        mainToNoseOrTailDistance: 78,
      });
      const { asWeighed } = findWeighedEmptyWeight(atArms(128, noseArm));

      expect(noseArm).toBe(50);
      expect(asWeighed).toEqual({
        weight: 2006,
        moment: 230248,
        arm: 114.77966101694915,
      });
      expect(asWeighed.arm).toBe(128 - (340 * 78) / 2006);
      expect(asWeighed.arm).toBeCloseTo(114.8, 1);
      // "13.2 inches forward of the main-wheel weighing points".
      expect(128 - asWeighed.arm).toBeCloseTo(13.2, 1);
    });

    it('works Fig. 3-11, the datum aft of a nosewheel: -88.2', () => {
      const noseArm = findNoseOrTailWheelArm({
        landingGearType: 'nosewheel',
        mainWheelArm: -75,
        mainToNoseOrTailDistance: 78,
      });
      const { asWeighed } = findWeighedEmptyWeight(atArms(-75, noseArm));

      // Fig. 3-10 marks the nosewheel 153 forward of the datum.
      expect(noseArm).toBe(-153);
      expect(asWeighed).toEqual({
        weight: 2006,
        moment: -176970,
        arm: -88.22033898305085,
      });
      expect(asWeighed.arm).toBe(-(75 + (340 * 78) / 2006));
      expect(asWeighed.arm).toBeCloseTo(-88.2, 1);
    });

    // Figs. 3-12 to 3-15 give only R = 67 and W = 1,218 lb, so the main
    // wheels are one point of 1,151 lb.
    const tailwheel = (measurements: GearMeasurements): Weighing => ({
      ...pounds,
      points: [
        { scaleReading: 1151, arm: measurements.mainWheelArm },
        { scaleReading: 67, arm: findNoseOrTailWheelArm(measurements) },
      ],
      corrections: [],
    });

    it('works Fig. 3-13, the datum forward of a tailwheel: 19.7', () => {
      const measurements: GearMeasurements = {
        landingGearType: 'tailwheel',
        mainWheelArm: 7.5,
        mainToNoseOrTailDistance: 222,
      };
      const { asWeighed } = findWeighedEmptyWeight(tailwheel(measurements));

      // Fig. 3-12 marks the tailwheel 229.5 aft of the datum.
      expect(findNoseOrTailWheelArm(measurements)).toBe(229.5);
      expect(asWeighed).toEqual({
        weight: 1218,
        moment: 24009,
        arm: 19.711822660098523,
      });
      expect(asWeighed.arm).toBeCloseTo(7.5 + (67 * 222) / 1218, 12);
      expect(asWeighed.arm).toBeCloseTo(19.7, 1);
    });

    it('works Fig. 3-15, the datum aft of a tailwheel: -67.8', () => {
      const measurements: GearMeasurements = {
        landingGearType: 'tailwheel',
        mainWheelArm: -80,
        mainToNoseOrTailDistance: 222,
      };
      const { asWeighed } = findWeighedEmptyWeight(tailwheel(measurements));

      // Fig. 3-14 marks the tailwheel 142 aft of the datum.
      expect(findNoseOrTailWheelArm(measurements)).toBe(142);
      expect(asWeighed).toEqual({
        weight: 1218,
        moment: -82566,
        arm: -67.78817733990148,
      });
      expect(asWeighed.arm).toBe(-80 + (67 * 222) / 1218);
      expect(asWeighed.arm).toBeCloseTo(-67.8, 1);
      // "12.2 inches aft of the main-gear weighing points".
      expect(asWeighed.arm - -80).toBeCloseTo(12.2, 1);
    });

    it('works Fig. 10-2, the datum at the main wheels: -13.2', () => {
      // FAA-H-8083-1B, p. 10-2: right side 830 and left side 836 at 0, nose
      // 340 at -78, "L is negative because the nosewheel is ahead of the
      // main wheels".
      const noseArm = findNoseOrTailWheelArm({
        landingGearType: 'nosewheel',
        mainWheelArm: 0,
        mainToNoseOrTailDistance: 78,
      });
      const { asWeighed } = findWeighedEmptyWeight({
        ...pounds,
        points: [
          { scaleReading: 830, arm: 0 },
          { scaleReading: 836, arm: 0 },
          { scaleReading: 340, arm: noseArm },
        ],
        corrections: [],
      });

      expect(noseArm).toBe(-78);
      expect(asWeighed).toEqual({
        weight: 2006,
        moment: -26520,
        arm: -13.220338983050848,
      });
      expect(asWeighed.arm).toBe((340 * -78) / 2006);
    });
  });

  it('places the CG at the same distance from the main wheels whatever the datum (p. 3-7)', () => {
    const fromMains = [
      46 - findWeighedEmptyWeight(atArms(46, -32)).asWeighed.arm,
      128 - findWeighedEmptyWeight(atArms(128, 50)).asWeighed.arm,
      -75 - findWeighedEmptyWeight(atArms(-75, -153)).asWeighed.arm,
    ];

    expect(fromMains).toEqual([
      13.220338983050844, 13.220338983050851, 13.220338983050851,
    ]);
    for (const distance of fromMains) {
      expect(distance).toBeCloseTo((340 * 78) / 2006, 12);
    }
  });

  it('works Fig. 10-6: 230,248 lb-in, CG 114.8', () => {
    // FAA-H-8083-1B, p. 10-5: right side 830 and left side 836 at 128, nose
    // 340 at 50.
    const result = findWeighedEmptyWeight(atArms(128, 50));

    expect(result.points.map(({ moment }) => moment)).toEqual([
      106240, 107008, 17000,
    ]);
    expect(result.asWeighed.moment).toBe(230248);
    expect(result.asWeighed.arm).toBeCloseTo(114.8, 1);
  });

  it('works AC 43.13-1B Fig. 10-5, a tailwheel airplane: 1,169 lb at 10.6', () => {
    // Datum the wing root leading edge; D = 3, L = 222; right 564 and left
    // 565, tare 0; rear 67, tare 27.
    const tailArm = findNoseOrTailWheelArm({
      landingGearType: 'tailwheel',
      mainWheelArm: 3,
      mainToNoseOrTailDistance: 222,
    });
    const result = findWeighedEmptyWeight({
      ...pounds,
      points: [
        { scaleReading: 564, tare: 0, arm: 3 },
        { scaleReading: 565, tare: 0, arm: 3 },
        { scaleReading: 67, tare: 27, arm: tailArm },
      ],
      corrections: [],
    });

    expect(tailArm).toBe(225);
    expect(result.points).toEqual([
      { netWeight: 564, moment: 1692 },
      { netWeight: 565, moment: 1695 },
      { netWeight: 40, moment: 9000 },
    ]);
    expect(result.asWeighed).toEqual({
      weight: 1169,
      moment: 12387,
      arm: 10.596236099230111,
    });
    expect(result.asWeighed.arm).toBe(3 + (40 * 222) / 1169);
    expect(result.asWeighed.arm).toBeCloseTo(10.6, 1);
    // Item 10, the CG relative to the main wheel weighing point: +7.6.
    expect(result.asWeighed.arm - 3).toBeCloseTo(7.6, 1);
  });

  it('works AC 43.13-1B Fig. 10-6, a nosewheel airplane: 1,673 lb at 15.6', () => {
    // Datum the wing root leading edge; D = 34.0, L = 67.8; right 609 and
    // left 620, tare 5 each; front 464, tare 10.
    const noseArm = findNoseOrTailWheelArm({
      landingGearType: 'nosewheel',
      mainWheelArm: 34,
      mainToNoseOrTailDistance: 67.8,
    });
    const result = findWeighedEmptyWeight({
      ...pounds,
      points: [
        { scaleReading: 609, tare: 5, arm: 34 },
        { scaleReading: 620, tare: 5, arm: 34 },
        { scaleReading: 464, tare: 10, arm: noseArm },
      ],
      corrections: [],
    });

    expect(noseArm).toBe(-33.8);
    expect(result.points).toEqual([
      { netWeight: 604, moment: 20536 },
      { netWeight: 615, moment: 20910 },
      { netWeight: 454, moment: -15345.199999999999 },
    ]);
    expect(result.asWeighed).toEqual({
      weight: 1673,
      moment: 26100.800000000003,
      arm: 15.601195457262405,
    });
    expect(result.asWeighed.arm).toBeCloseTo(34 - (454 * 67.8) / 1673, 12);
    expect(result.asWeighed.arm).toBeCloseTo(15.6, 1);
  });

  it('works AC 43.13-1B Fig. 10-9, oil subtracted: 1,169 lb at 10.6', () => {
    // "Aircraft as weighed +1186 x +9.7", the aircraft at its CG and not a
    // scale reading; "Less oil -17 x -49.0".
    const result = findWeighedEmptyWeight({
      ...pounds,
      points: [{ scaleReading: 1186, arm: 9.7 }],
      corrections: [{ weight: -17, arm: -49 }],
    });

    expect(result.asWeighed).toEqual({
      weight: 1186,
      moment: 11504.199999999999,
      arm: 9.7,
    });
    expect(result.emptyWeight).toEqual({
      weight: 1169,
      moment: 12337.199999999999,
      arm: 10.553635585970914,
    });
    expect(result.emptyWeight).toEqual(
      findCgAfterWeightChange(1186, 9.7, -17, -49),
    );
    expect(result.emptyWeight.arm).toBeCloseTo(10.6, 1);
  });

  it('adds p. 6-2’s three net weights: 3,404 lb', () => {
    // FAA-H-8083-1B, p. 6-2: right 1,084 lb, tare 8; left 1,148, tare 8; nose
    // 1,202, tare 14. The source gives no arms; 0 is ours.
    const { asWeighed } = findWeighedEmptyWeight({
      ...pounds,
      points: [
        { scaleReading: 1084, tare: 8, arm: 0 },
        { scaleReading: 1148, tare: 8, arm: 0 },
        { scaleReading: 1202, tare: 14, arm: 0 },
      ],
      corrections: [],
    });

    expect(asWeighed.weight).toBe(3404);
  });

  it('adds the R182 form’s oil and unusable fuel to a dry weighing', () => {
    // Cessna R182 POH, Fig. 6-1: "Add Oil: (9 Qts at 7.5 Lbs/Gal)" at -15.7
    // and "Add Unusable Fuel: (Std. Tanks (5 Gal at 6 Lbs/Gal)" at 46.0.
    // Applying them to Fig. 3-5's readings is ours.
    const result = findWeighedEmptyWeight({
      ...fig35,
      corrections: [
        {
          weight: findOilWeight(fig35, 9, oilDensityPresets.perUsQuart),
          arm: -15.7,
        },
        {
          weight: findFuelWeight(fig35, 5, fuelDensityPresets.avgas),
          arm: 46,
        },
      ],
    });

    expect(result.asWeighed).toEqual(findWeighedEmptyWeight(fig35).asWeighed);
    expect(result.emptyWeight).toEqual({
      weight: 2052.875,
      moment: 66871.0625,
      arm: 32.57434695244474,
    });
  });

  it('removes fuel weighed in a moment-table tank by its moment', () => {
    // Ours: a tank whose table gives 5,880 lb-in at 120 lb, weighed holding
    // 120 lb of usable fuel.
    const tank: VariableArmFuelTank = {
      id: 'main',
      capacity: 200,
      unusableFuel: 0,
      momentTable: [
        { weight: 60, moment: 2880 },
        { weight: 180, moment: 8880 },
      ],
    };
    const moment = findFuelMoment(tank, 120);
    const result = findWeighedEmptyWeight({
      ...fig35,
      corrections: [{ weight: -120, moment: -moment }],
    });

    expect(moment).toBe(5880);
    expect(result.emptyWeight).toEqual({
      weight: 1886,
      moment: 59876,
      arm: 31.74761399787911,
    });
  });

  it('takes a negative tare as a zero offset', () => {
    // Ours: the nose scale read -2 lb with the aircraft off it.
    const result = findWeighedEmptyWeight({
      ...fig35,
      points: [
        { scaleReading: 846, tare: 16, arm: 46 },
        { scaleReading: 852, tare: 16, arm: 46 },
        { scaleReading: 348, tare: -2, arm: -32 },
      ],
    });

    expect(result.points[2]).toEqual({ netWeight: 350, moment: -11200 });
    expect(result.asWeighed).toEqual({
      weight: 2016,
      moment: 65436,
      arm: 32.458333333333336,
    });
  });

  it('takes a point with a net weight of zero', () => {
    const result = findWeighedEmptyWeight({
      ...fig35,
      points: [...fig35Points, { scaleReading: 5, tare: 5, arm: 300 }],
    });

    expect(result.points[3]).toEqual({ netWeight: 0, moment: 0 });
    expect(result.asWeighed).toEqual(findWeighedEmptyWeight(fig35).asWeighed);
  });

  it('finds the lateral CG from lateral arms', () => {
    // Fig. 3-5 with lateral arms of ours: right main +50, left main -50,
    // nose 0.
    const result = findWeighedEmptyWeight({
      ...fig35,
      points: [
        { scaleReading: 846, tare: 16, arm: 46, lateralArm: 50 },
        { scaleReading: 852, tare: 16, arm: 46, lateralArm: -50 },
        { scaleReading: 348, tare: 8, arm: -32, lateralArm: 0 },
      ],
      corrections: [{ weight: 30, arm: 46, lateralArm: 10 }],
    });

    expect(result.points.map(({ lateralMoment }) => lateralMoment)).toEqual([
      41500, -41800, 0,
    ]);
    expect(result.asWeighed).toEqual({
      weight: 2006,
      moment: 65756,
      arm: 32.779661016949156,
      lateralMoment: -300,
      lateralArm: -0.14955134596211367,
    });
    expect(result.emptyWeight).toEqual({
      weight: 2036,
      moment: 67136,
      arm: 32.97445972495088,
      lateralMoment: 0,
      lateralArm: 0,
    });
  });

  it('gives no lateral CG without lateral arms', () => {
    expect(findWeighedEmptyWeight(fig35).asWeighed).not.toHaveProperty(
      'lateralArm',
    );
  });

  it('converts to kg and mm in an explicit step', () => {
    const { emptyWeight } = findWeighedEmptyWeight(fig35);

    expect(convertWeight(emptyWeight.weight, 'lb', 'kg')).toBe(
      909.9062942200001,
    );
    expect(convertLength(emptyWeight.arm, 'in', 'mm')).toBe(832.6033898305085);
  });

  it('gives the CG in percent MAC with findPercentMac', () => {
    // A MAC of ours: LEMAC at 20, 60 in long.
    const { emptyWeight } = findWeighedEmptyWeight(fig35);

    expect(
      findPercentMac(emptyWeight.arm, { leadingEdgeArm: 20, length: 60 }),
    ).toBe(((emptyWeight.arm - 20) * 100) / 60);
  });

  it.each([
    [
      'a tare more than its reading',
      {
        ...fig35,
        points: [
          ...fig35Points.slice(0, 2),
          { scaleReading: 8, tare: 16, arm: -32 },
        ],
      },
      'Weighing point 2: negativeNetWeight',
    ],
    [
      'net weights adding to zero',
      {
        ...fig35,
        points: [
          { scaleReading: 16, tare: 16, arm: 46 },
          { scaleReading: 16, tare: 16, arm: 46 },
          { scaleReading: 8, tare: 8, arm: -32 },
        ],
      },
      'Weighing: noNetWeight',
    ],
    [
      'corrections leaving no weight',
      { ...fig35, corrections: [{ weight: -2006, arm: 0 }] },
      'Weighing: noWeightAfterCorrections',
    ],
    [
      'a correction with no lateral arm',
      {
        ...fig35,
        points: fig35Points.map((point) => ({ ...point, lateralArm: 0 })),
        corrections: [{ weight: 30, arm: 46 }],
      },
      'Correction 0: missingLateralArm',
    ],
  ])('throws for %s', (_, weighing: Weighing, message) => {
    expect(() => findWeighedEmptyWeight(weighing)).toThrow(
      new RangeError(message),
    );
  });
});

describe('findWeighingProblems', () => {
  it('finds none in Fig. 3-5', () => {
    expect(findWeighingProblems(fig35)).toEqual([]);
  });

  it('finds a negative net weight at each point', () => {
    expect(
      findWeighingProblems({
        ...fig35,
        points: [
          { scaleReading: 846, tare: 900, arm: 46 },
          { scaleReading: 852, tare: 16, arm: 46 },
          { scaleReading: 8, tare: 16, arm: -32 },
        ],
      }),
    ).toEqual([
      { code: 'negativeNetWeight', pointIndex: 0 },
      { code: 'negativeNetWeight', pointIndex: 2 },
    ]);
  });

  it('finds net weights adding to zero', () => {
    expect(
      findWeighingProblems({
        ...fig35,
        points: [{ scaleReading: 16, tare: 16, arm: 46 }],
      }),
    ).toEqual([{ code: 'noNetWeight' }]);
  });

  it('finds corrections leaving zero or less', () => {
    expect(
      findWeighingProblems({
        ...fig35,
        corrections: [{ weight: -2006, arm: 0 }],
      }),
    ).toEqual([{ code: 'noWeightAfterCorrections' }]);
    expect(
      findWeighingProblems({
        ...fig35,
        corrections: [{ weight: -2007, arm: 0 }],
      }),
    ).toEqual([{ code: 'noWeightAfterCorrections' }]);
  });

  it('leaves out corrections when the net weights add to zero', () => {
    expect(
      findWeighingProblems({
        ...fig35,
        points: [{ scaleReading: 0, arm: 46 }],
        corrections: [{ weight: 10, arm: 46 }],
      }),
    ).toEqual([{ code: 'noNetWeight' }]);
  });

  it('finds every point and correction missing a lateral arm', () => {
    expect(
      findWeighingProblems({
        ...fig35,
        points: [
          { scaleReading: 846, tare: 16, arm: 46, lateralArm: 50 },
          { scaleReading: 852, tare: 16, arm: 46, lateralArm: -50 },
          { scaleReading: 348, tare: 8, arm: -32 },
        ],
        corrections: [{ weight: 30, arm: 46 }],
      }),
    ).toEqual([
      { code: 'missingLateralArm', pointIndex: 2 },
      { code: 'missingLateralArm', correctionIndex: 0 },
    ]);
  });

  it('finds every point missing one when only a correction has one', () => {
    expect(
      findWeighingProblems({
        ...fig35,
        corrections: [{ weight: -120, moment: -5880, lateralArm: 0 }],
      }),
    ).toEqual([
      { code: 'missingLateralArm', pointIndex: 0 },
      { code: 'missingLateralArm', pointIndex: 1 },
      { code: 'missingLateralArm', pointIndex: 2 },
    ]);
  });

  it('goes point by point, then through the corrections', () => {
    const weighing: Weighing = {
      ...pounds,
      points: [
        { scaleReading: 100, arm: 10 },
        { scaleReading: 1, tare: 5, arm: 10, lateralArm: 0 },
      ],
      corrections: [{ weight: 5, arm: 10 }],
    };

    expect(findWeighingProblems(weighing)).toEqual([
      { code: 'missingLateralArm', pointIndex: 0 },
      { code: 'negativeNetWeight', pointIndex: 1 },
      { code: 'missingLateralArm', correctionIndex: 0 },
    ]);
    expect(() => findWeighedEmptyWeight(weighing)).toThrow(
      new RangeError('Weighing point 0: missingLateralArm'),
    );
  });
});

describe('findNoseOrTailWheelArm', () => {
  it('subtracts the distance for a nosewheel and adds it for a tailwheel', () => {
    // AC 43.13-1B, Fig. 10-4: D and L as measured.
    expect(
      findNoseOrTailWheelArm({
        landingGearType: 'nosewheel',
        mainWheelArm: 46,
        mainToNoseOrTailDistance: 78,
      }),
    ).toBe(-32);
    expect(
      findNoseOrTailWheelArm({
        landingGearType: 'tailwheel',
        mainWheelArm: -80,
        mainToNoseOrTailDistance: 222,
      }),
    ).toBe(142);
  });
});

describe('the formulas over random weighings', () => {
  let seed = 20261214;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const tenths = (max: number) => Math.round(random() * max * 10) / 10;

  it('agree with the moments to 1e-12 of the largest length', () => {
    let nearDatum = 0;
    for (let index = 0; index < 5000; index += 1) {
      const landingGearType = random() < 0.5 ? 'nosewheel' : 'tailwheel';
      const distance = 1 + tenths(400);
      const mainNet = 1 + tenths(40000);
      const thirdNet = tenths(mainNet);
      const totalNet = mainNet + thirdNet;
      // Every fourth weighing puts the datum at the CG, give or take a tenth.
      const towardCg = (thirdNet * distance) / totalNet;
      const mainWheelArm =
        index % 4 === 0
          ? Math.round(
              (landingGearType === 'nosewheel' ? towardCg : -towardCg) * 10,
            ) /
              10 +
            tenths(0.2) -
            0.1
          : tenths(2000) - 1000;
      const measurements: GearMeasurements = {
        landingGearType,
        mainWheelArm,
        mainToNoseOrTailDistance: distance,
      };
      const thirdArm = findNoseOrTailWheelArm(measurements);
      const { asWeighed } = findWeighedEmptyWeight({
        ...pounds,
        points: [
          { scaleReading: mainNet, arm: mainWheelArm },
          { scaleReading: thirdNet, arm: thirdArm },
        ],
        corrections: [],
      });
      const formula =
        landingGearType === 'nosewheel'
          ? mainWheelArm - (thirdNet * distance) / totalNet
          : mainWheelArm + (thirdNet * distance) / totalNet;
      const tolerance =
        1e-12 * Math.max(Math.abs(mainWheelArm), distance, Math.abs(thirdArm));

      if (Math.abs(asWeighed.arm) < 0.2) {
        nearDatum += 1;
      }
      expect(Math.abs(asWeighed.arm - formula)).toBeLessThanOrEqual(tolerance);
    }
    expect(nearDatum).toBeGreaterThan(1000);
  });

  it('moves the CG with the datum (p. 3-7)', () => {
    for (let index = 0; index < 5000; index += 1) {
      const points = Array.from(
        { length: 2 + Math.floor(random() * 4) },
        () => ({
          scaleReading: 50 + tenths(20000),
          tare: tenths(50),
          arm: tenths(1000) - 500,
        }),
      );
      const shift = tenths(2000) - 1000;
      const weighing: Weighing = { ...pounds, points, corrections: [] };
      const shifted: Weighing = {
        ...weighing,
        points: points.map((point) => ({ ...point, arm: point.arm + shift })),
      };
      const largest = Math.max(
        Math.abs(shift),
        ...points.map(({ arm }) => Math.abs(arm)),
        ...shifted.points.map(({ arm }) => Math.abs(arm)),
      );

      expect(
        Math.abs(
          findWeighedEmptyWeight(shifted).asWeighed.arm -
            (findWeighedEmptyWeight(weighing).asWeighed.arm + shift),
        ),
      ).toBeLessThanOrEqual(1e-12 * largest);
    }
  });
});

describe('a weighing into a profile', () => {
  // Fig. 3-5's readings, weighed dry and completed with the R182 form's lines
  // (Cessna R182 POH, Fig. 6-1): 9 qt of oil at -15.7 and 5 gal of unusable
  // fuel at 46.0. The result holds full oil and both tanks' 2.5 gal of
  // unusable fuel. Limits from the R182 POH, p. 2-7: 3,100 lb, forward 33.0
  // at 2,250 lb or less, 35.5 at 2,700 lb, 40.9 at 3,100 lb, aft 47.0; two
  // 30.5 gal standard tanks (p. 2-8), usable fuel at 48.0 (Fig. 6-5). The
  // envelope's bottom at the empty weight and the front seats at 37 are ours.
  const oil = { weight: 16.875, arm: -15.7 };
  const unusableFuel = { weight: 30, arm: 46 };
  const { asWeighed, emptyWeight } = findWeighedEmptyWeight({
    ...fig35,
    corrections: [oil, unusableFuel],
  });
  const handOff: AircraftProfile = {
    ...pounds,
    basicEmptyWeight: emptyWeight.weight,
    basicEmptyArm: emptyWeight.arm,
    oilInEmptyWeight: 'full',
    maxRampWeight: 3112,
    maxTakeoffWeight: 3100,
    maxLandingWeight: 3100,
    stations: [{ type: 'seatRow', id: 'front', arm: 37, seats: 2 }],
    fuelTanks: [
      { id: 'left', arm: 48, capacity: 183, unusableFuel: 15 },
      { id: 'right', arm: 48, capacity: 183, unusableFuel: 15 },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 2052.875, arm: 33.0 },
          { weight: 2250, arm: 33.0 },
          { weight: 2700, arm: 35.5 },
          { weight: 3100, arm: 40.9 },
        ],
        aftLimits: [
          { weight: 2052.875, arm: 47.0 },
          { weight: 3100, arm: 47.0 },
        ],
      },
    ],
  };
  // The oil as the engine counts it outside the empty weight: an aircraft
  // item holding oil.
  const oilStation: Station = {
    type: 'aircraftItem',
    id: 'oil',
    arm: oil.arm,
    fixedWeight: oil.weight,
    contents: 'oil',
  };
  const countedTwice = (profile: AircraftProfile) =>
    findProfileProblems(profile).filter(({ code }) => code === 'countedTwice');

  it('reports the oil counted twice only when an oil station is kept beside full oil', () => {
    expect(countedTwice(handOff)).toEqual([]);
    expect(
      countedTwice({ ...handOff, stations: [...handOff.stations, oilStation] }),
    ).toEqual([
      {
        code: 'countedTwice',
        severity: 'error',
        stationId: 'oil',
        contents: 'oil',
      },
    ]);
  });

  it("puts in the empty weight the oil and the tanks' unusable fuel, from the corrections", () => {
    const tanksUnusable = handOff.fuelTanks.reduce(
      (sum, tank) => sum + tank.unusableFuel,
      0,
    );

    expect(tanksUnusable).toBe(unusableFuel.weight);
    expect(emptyWeight.weight - asWeighed.weight).toBe(
      oil.weight + tanksUnusable,
    );
    expect(emptyWeight.weight).toBe(2052.875);
  });

  it('weighs a full-tank loading as empty weight, usable fuel and seats', () => {
    const { zeroFuel, ramp } = findLoadingPhases(handOff, {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 170 },
        { stationId: 'front', kind: 'person', weight: 170 },
      ],
      fuelLoads: [
        { tankId: 'left', weight: 183, basis: 'total' },
        { tankId: 'right', weight: 183, basis: 'total' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    expect(zeroFuel.weight).toBe(emptyWeight.weight + 340);
    expect(ramp.weight).toBe(emptyWeight.weight + 2 * (183 - 15) + 340);
    expect(ramp.weight).toBe(2728.875);
  });
});

describe('checkEmptyWeightCgAgainstRange', () => {
  // TCDS A-675, Rev. 7, p. 1: Model 50-C, empty weight C.G. range (+14.3) to
  // (+20.5) "with standard fuel tank only". An illustration of the range
  // check, ours: AC 43.13-1B Fig. 10-5's weighed CG is not a 50-C's, and its
  // 1,169 lb is more than the 50-C's 1,150 lb maximum weight. Only the arm is
  // judged.
  const range = { forwardArm: 14.3, aftArm: 20.5 };

  it('finds an arm forward of the range', () => {
    expect(checkEmptyWeightCgAgainstRange(10.596236099230111, range)).toEqual({
      forwardArm: 14.3,
      aftArm: 20.5,
      arm: 10.596236099230111,
      cgMargins: {
        forward: 10.596236099230111 - 14.3,
        aft: 20.5 - 10.596236099230111,
      },
      isWithinRange: false,
    });
  });

  it('agrees with checkEmptyWeightCgRange on a profile', () => {
    const profile: AircraftProfile = {
      ...pounds,
      basicEmptyWeight: 640,
      basicEmptyArm: 17,
      emptyWeightCgRange: range,
      maxRampWeight: 1150,
      maxTakeoffWeight: 1150,
      maxLandingWeight: 1150,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [],
    };

    expect(checkEmptyWeightCgRange(profile, [])).toEqual(
      checkEmptyWeightCgAgainstRange(17, range),
    );
  });
});
