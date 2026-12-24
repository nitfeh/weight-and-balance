import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type FuelLoad,
  type FuelPlan,
  type FuelTank,
  type Loading,
  type LoadingPhase,
  type MaximumPayloadOptions,
  type ProfileFile,
  type ProfileUnits,
  aircraftProfileSchema,
  checkFloorLoads,
  convertAdverseLoadingOptions,
  convertArea,
  convertCautionThresholds,
  convertFloorLoad,
  convertFuelDensity,
  convertFuelPlan,
  convertLength,
  convertLoading,
  convertMaximumPayloadOptions,
  convertMoment,
  convertOilDensity,
  convertPermanentBallastOptions,
  convertProfile,
  convertProfileFile,
  convertVolume,
  convertWeight,
  findCgLimits,
  findFuelPlanProblems,
  findFuelProblems,
  findLoadingFuelPlan,
  findLoadingPhases,
  findMaximumPayload,
  findPercentMac,
  findProfileProblems,
  findViolations,
  fuelDensityPresets,
  maximumPayloadOptionsSchema,
  oilDensityPresets,
  profileFileSchema,
} from '@/weight-and-balance.js';

const lbIn: ProfileUnits = { weightUnit: 'lb', lengthUnit: 'in' };
const kgMm: ProfileUnits = { weightUnit: 'kg', lengthUnit: 'mm' };
const lb = 0.45359237;

describe('convertWeight', () => {
  it('converts pounds at 0.453 592 37 kg, exactly (NIST HB 44, p. C-27)', () => {
    expect(convertWeight(1, 'lb', 'kg')).toBe(0.45359237);
    expect(convertWeight(1, 'kg', 'lb')).toBe(1 / 0.45359237);
  });

  it('converts FAA Fig. 5-3 weight', () => {
    expect(convertWeight(3027, 'lb', 'kg')).toBeCloseTo(1373.02410399, 8);
  });

  it('gives the weight back unchanged in the same unit', () => {
    expect(convertWeight(3027, 'lb', 'lb')).toBe(3027);
  });

  it.each([Number.NaN, Infinity, -Infinity])('refuses %s', (value) => {
    expect(() => convertWeight(value, 'lb', 'kg')).toThrow(
      new RangeError(`Weight ${value} is not a finite number`),
    );
  });
});

describe('convertLength', () => {
  it.each([
    // NIST HB 44, p. C-21: "1 inch (in) 2.54 centimeters (exactly)".
    ['in', 'cm', 2.54],
    ['in', 'mm', 25.4],
    // NIST HB 44, p. C-21: "1 foot (ft) … 0.304 8 meter (exactly)".
    ['ft', 'm', 0.3048],
    ['ft', 'cm', 30.48],
    ['m', 'mm', 1000],
    ['cm', 'mm', 10],
  ] as const)('converts 1 %s to %s', (fromUnit, toUnit, length) => {
    expect(convertLength(1, fromUnit, toUnit)).toBe(length);
  });

  it('converts feet to inches within float error', () => {
    expect(convertLength(1, 'ft', 'in')).toBeCloseTo(12, 12);
  });

  it('converts a negative arm', () => {
    // Fig. 5-1's oil at −15 in.
    expect(convertLength(-15, 'in', 'mm')).toBe(-381);
  });

  it('refuses NaN', () => {
    expect(() => convertLength(Number.NaN, 'in', 'mm')).toThrow(
      new RangeError('Length NaN is not a finite number'),
    );
  });
});

describe('convertVolume', () => {
  it('converts US gallons at 3.785 411 784 l (NIST HB 44, pp. C-16, C-25)', () => {
    expect(convertVolume(1, 'usGallon', 'liter')).toBe(3.785411784);
  });

  it('counts four quarts to the gallon (NIST HB 44, p. C-26)', () => {
    expect(convertVolume(1, 'usGallon', 'usQuart')).toBe(4);
    expect(convertVolume(1, 'usQuart', 'liter')).toBe(0.946352946);
  });

  it.each([
    [10, 37.9],
    [20, 75.7],
    [30, 113.6],
    [40, 151.4],
    [50, 189.3],
    [60, 227.1],
    [70, 265.0],
    [80, 302.8],
    [88, 333.1],
  ])('matches FAA Fig. 5-6: %s gal is %s l', (gallons, liters) => {
    expect(Number(convertVolume(gallons, 'usGallon', 'liter').toFixed(1))).toBe(
      liters,
    );
  });

  it('refuses Infinity', () => {
    expect(() => convertVolume(Infinity, 'liter', 'usGallon')).toThrow(
      new RangeError('Volume Infinity is not a finite number'),
    );
  });
});

describe('convertMoment', () => {
  it('converts FAA Fig. 5-3 moment by the weight and the length factor', () => {
    const moment = convertMoment(131806.2, lbIn, kgMm);
    const weight = convertWeight(3027, 'lb', 'kg');

    expect(moment).toBeCloseTo(1518571.6806228, 6);
    expect(moment / weight).toBeCloseTo((131806.2 / 3027) * 25.4, 9);
  });

  it('gives the moment back unchanged in the same units', () => {
    expect(convertMoment(131806.2, lbIn, lbIn)).toBe(131806.2);
  });
});

// A profile that uses every optional part. The numbers only exercise the
// conversion.
const everyPart: AircraftProfile = {
  aircraftCategory: 'airplane',
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1874,
  basicEmptyArm: 36.1,
  emptyWeightCgRange: { forwardArm: 35, aftArm: 38 },
  oilInEmptyWeight: 'undrainable',
  maxRampWeight: 2958,
  maxTakeoffWeight: 2950,
  maxLandingWeight: 2950,
  maxZeroFuelWeight: 2800,
  stations: [
    { type: 'seat', id: 'pilot', arm: 37, maxWeight: 300 },
    { type: 'seatRow', id: 'rear', arm: 73, seats: 2, maxWeight: 400 },
    { type: 'cargo', id: 'baggageA', arm: 97, maxWeight: 100 },
    { type: 'cargo', id: 'baggageB', arm: 116, maxWeight: 60 },
    {
      type: 'aircraftItem',
      id: 'oil',
      arm: -15,
      fixedWeight: 22.5,
      contents: 'oil',
    },
  ],
  fuelTanks: [
    { id: 'main', arm: 48, capacity: 276, unusableFuel: 12 },
    {
      id: 'aux',
      capacity: 60,
      unusableFuel: 0,
      momentTable: [
        { weight: 0, moment: 0 },
        { weight: 60, moment: 3000 },
      ],
    },
  ],
  burnSequence: [
    { tankIds: ['aux'], weight: 30 },
    { tankIds: ['main', 'aux'] },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 2950, arm: 35 },
        { weight: 1500, arm: 33 },
      ],
      aftLimits: [{ weight: 2950, arm: 47.3 }],
    },
    {
      category: 'utility',
      forwardLimits: [{ weight: 2200, arm: 35 }],
      aftLimits: [{ weight: 2200, arm: 40.5 }],
    },
  ],
  meanAerodynamicChord: { leadingEdgeArm: 20.1, length: 61.6 },
  gearRetractionMomentChange: 3052,
  combinedLimits: [
    { id: 'baggage', stationIds: ['baggageA', 'baggageB'], maxWeight: 160 },
  ],
  optionalEquipment: [
    { id: 'radio', weight: 2.42, arm: -79.65, inBasicEmptyWeight: true },
  ],
};

describe('convertProfile', () => {
  it('converts every weight and leaves arms alone in a new weight unit', () => {
    const w = (value: number): number => value * lb;

    expect(
      convertProfile(everyPart, { weightUnit: 'kg', lengthUnit: 'in' }),
    ).toEqual({
      ...everyPart,
      weightUnit: 'kg',
      basicEmptyWeight: w(1874),
      maxRampWeight: w(2958),
      maxTakeoffWeight: w(2950),
      maxLandingWeight: w(2950),
      maxZeroFuelWeight: w(2800),
      stations: [
        { type: 'seat', id: 'pilot', arm: 37, maxWeight: w(300) },
        { type: 'seatRow', id: 'rear', arm: 73, seats: 2, maxWeight: w(400) },
        { type: 'cargo', id: 'baggageA', arm: 97, maxWeight: w(100) },
        { type: 'cargo', id: 'baggageB', arm: 116, maxWeight: w(60) },
        {
          type: 'aircraftItem',
          id: 'oil',
          arm: -15,
          fixedWeight: w(22.5),
          contents: 'oil',
        },
      ],
      fuelTanks: [
        { id: 'main', arm: 48, capacity: w(276), unusableFuel: w(12) },
        {
          id: 'aux',
          capacity: w(60),
          unusableFuel: 0,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: w(60), moment: w(3000) },
          ],
        },
      ],
      burnSequence: [
        { tankIds: ['aux'], weight: w(30) },
        { tankIds: ['main', 'aux'] },
      ],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: w(2950), arm: 35 },
            { weight: w(1500), arm: 33 },
          ],
          aftLimits: [{ weight: w(2950), arm: 47.3 }],
        },
        {
          category: 'utility',
          forwardLimits: [{ weight: w(2200), arm: 35 }],
          aftLimits: [{ weight: w(2200), arm: 40.5 }],
        },
      ],
      gearRetractionMomentChange: w(3052),
      combinedLimits: [
        {
          id: 'baggage',
          stationIds: ['baggageA', 'baggageB'],
          maxWeight: w(160),
        },
      ],
      optionalEquipment: [
        { id: 'radio', weight: w(2.42), arm: -79.65, inBasicEmptyWeight: true },
      ],
    });
  });

  it('converts every arm and leaves weights alone in a new length unit', () => {
    const l = (value: number): number => value * 25.4;

    expect(
      convertProfile(everyPart, { weightUnit: 'lb', lengthUnit: 'mm' }),
    ).toEqual({
      ...everyPart,
      lengthUnit: 'mm',
      basicEmptyArm: l(36.1),
      emptyWeightCgRange: { forwardArm: l(35), aftArm: l(38) },
      stations: [
        { type: 'seat', id: 'pilot', arm: l(37), maxWeight: 300 },
        { type: 'seatRow', id: 'rear', arm: l(73), seats: 2, maxWeight: 400 },
        { type: 'cargo', id: 'baggageA', arm: l(97), maxWeight: 100 },
        { type: 'cargo', id: 'baggageB', arm: l(116), maxWeight: 60 },
        {
          type: 'aircraftItem',
          id: 'oil',
          arm: l(-15),
          fixedWeight: 22.5,
          contents: 'oil',
        },
      ],
      fuelTanks: [
        { id: 'main', arm: l(48), capacity: 276, unusableFuel: 12 },
        {
          id: 'aux',
          capacity: 60,
          unusableFuel: 0,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 60, moment: l(3000) },
          ],
        },
      ],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2950, arm: l(35) },
            { weight: 1500, arm: l(33) },
          ],
          aftLimits: [{ weight: 2950, arm: l(47.3) }],
        },
        {
          category: 'utility',
          forwardLimits: [{ weight: 2200, arm: l(35) }],
          aftLimits: [{ weight: 2200, arm: l(40.5) }],
        },
      ],
      meanAerodynamicChord: { leadingEdgeArm: l(20.1), length: l(61.6) },
      gearRetractionMomentChange: l(3052),
      optionalEquipment: [
        { id: 'radio', weight: 2.42, arm: l(-79.65), inBasicEmptyWeight: true },
      ],
    });
  });

  it('converts a moment table by both factors', () => {
    const [, aux] = convertProfile(everyPart, kgMm).fuelTanks;

    expect(aux).toEqual({
      id: 'aux',
      capacity: 60 * lb,
      unusableFuel: 0,
      momentTable: [
        { weight: 0, moment: 0 },
        { weight: 60 * lb, moment: 3000 * lb * 25.4 },
      ],
    });
  });

  it('converts the gear retraction moment change by both factors', () => {
    expect(convertProfile(everyPart, kgMm).gearRetractionMomentChange).toBe(
      convertMoment(3052, lbIn, kgMm),
    );
  });

  // 7,980 lb-in, AC 120-27F's zone 1 at 133 lb, on our envelope of 200 to
  // 220 in.
  it('converts a curtailment by both factors, so the limits convert with it', () => {
    const curtailed: AircraftProfile = {
      ...everyPart,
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
          curtailment: { forwardMoment: 7980, aftMoment: 3990 },
        },
      ],
    };
    const converted = convertProfile(curtailed, kgMm);
    const [envelope] = converted.cgEnvelopes;
    const [original] = curtailed.cgEnvelopes;
    if (envelope === undefined || original === undefined) {
      throw new RangeError('No envelope');
    }

    expect(envelope.curtailment).toEqual({
      forwardMoment: convertMoment(7980, lbIn, kgMm),
      aftMoment: convertMoment(3990, lbIn, kgMm),
    });
    expect(envelope.curtailment?.forwardMoment).toBeCloseTo(
      7980 * lb * 25.4,
      9,
    );
    // 0.798 in at 10,000 lb is 20.2692 mm at 4,535.9237 kg.
    expect(findCgLimits(envelope, 10000 * lb)?.forwardArm).toBeCloseTo(
      (200 + 0.798) * 25.4,
      9,
    );
    expect(findCgLimits(envelope, 10000 * lb)?.aftArm).toBeCloseTo(
      (220 - 0.399) * 25.4,
      9,
    );
    expect(aircraftProfileSchema.parse(converted)).toEqual(converted);
    expect(convertProfile(curtailed, lbIn)).toEqual(curtailed);
  });

  it('gives a profile that parses', () => {
    const converted = convertProfile(everyPart, kgMm);

    expect(aircraftProfileSchema.parse(converted)).toEqual(converted);
  });

  it('converts a maximum external-load gross weight and a cargo hook', () => {
    // MD 500 RFM, CSP-HE/HS-1: 3,000 lb (p. 9-6), hook rated 1,800 lb at
    // 99.3 in (Table 9-3).
    const withHook: AircraftProfile = {
      ...everyPart,
      maxExternalLoadGrossWeight: 3000,
      stations: [{ type: 'cargoHook', id: 'hook', arm: 99.3, maxWeight: 1800 }],
    };
    const converted = convertProfile(withHook, kgMm);

    expect(converted.maxExternalLoadGrossWeight).toBeCloseTo(3000 * lb, 10);
    const [hook] = converted.stations;
    expect(hook?.type).toBe('cargoHook');
    expect(hook?.arm).toBeCloseTo(99.3 * 25.4, 10);
    expect(hook?.maxWeight).toBeCloseTo(1800 * lb, 10);
  });

  it('gives the same profile in its own units', () => {
    expect(convertProfile(everyPart, lbIn)).toEqual(everyPart);
  });

  it('leaves optional parts out when the profile has none', () => {
    const {
      aircraftCategory: _category,
      emptyWeightCgRange: _range,
      oilInEmptyWeight: _oil,
      maxZeroFuelWeight: _zeroFuel,
      burnSequence: _sequence,
      meanAerodynamicChord: _mac,
      gearRetractionMomentChange: _gear,
      combinedLimits: _limits,
      optionalEquipment: _equipment,
      ...bare
    } = everyPart;

    expect(Object.keys(convertProfile(bare, kgMm)).sort()).toEqual(
      Object.keys(bare).sort(),
    );
  });

  it('comes back from kg and mm within float error', () => {
    const back = convertProfile(convertProfile(everyPart, kgMm), lbIn);

    expect(back.basicEmptyWeight).toBeCloseTo(1874, 10);
    expect(back.basicEmptyArm).toBeCloseTo(36.1, 10);
    expect(back.cgEnvelopes[0]?.aftLimits[0]?.arm).toBeCloseTo(47.3, 10);
    expect(back.fuelTanks[0]?.capacity).toBeCloseTo(276, 10);
    expect(back.gearRetractionMomentChange).toBeCloseTo(3052, 9);
  });

  it('keeps lines straight in moment', () => {
    const inMoment: AircraftProfile = {
      ...everyPart,
      cgEnvelopes: everyPart.cgEnvelopes.map((envelope) => ({
        ...envelope,
        interpolation: 'moment',
      })),
    };
    const [normal] = inMoment.cgEnvelopes;
    const [converted] = convertProfile(inMoment, kgMm).cgEnvelopes;
    if (normal === undefined || converted === undefined) {
      throw new Error('no envelope');
    }

    expect(converted.interpolation).toBe('moment');
    expect(findCgLimits(converted, 2000 * lb)?.forwardArm).toBeCloseTo(
      (findCgLimits(normal, 2000)?.forwardArm ?? 0) * 25.4,
      9,
    );
  });

  it('keeps a CG at the same percent MAC', () => {
    // FAA-H-8083-1B, Figs. 6-2 and 6-3: CG 42.47 with LEMAC 20.1 and MAC 61.6.
    const converted = convertProfile(everyPart, kgMm).meanAerodynamicChord;
    if (everyPart.meanAerodynamicChord === undefined || !converted) {
      throw new Error('no mean aerodynamic chord');
    }

    expect(findPercentMac(42.47 * 25.4, converted)).toBeCloseTo(
      findPercentMac(42.47, everyPart.meanAerodynamicChord),
      10,
    );
  });

  it('leaves the profile it was given unchanged', () => {
    const copy = structuredClone(everyPart);
    convertProfile(everyPart, kgMm);

    expect(everyPart).toEqual(copy);
  });
});

describe('convertProfileFile', () => {
  const file: ProfileFile = {
    formatVersion: 1,
    sources: [{ document: 'poh', title: 'Ours', covers: ['emptyWeight'] }],
    profile: everyPart,
  };

  it('converts the profile and keeps the version and sources', () => {
    const converted = convertProfileFile(file, kgMm);

    expect(converted).toEqual({
      ...file,
      profile: convertProfile(everyPart, kgMm),
    });
    expect(profileFileSchema.parse(converted)).toEqual(converted);
  });
});

// FAA-H-8083-1B, Fig. 6-6 (p. 6-4), as in the loading-phase tests: arms from
// the index tables, basic empty weight 2,625 lb at an index of 2,864. The ramp
// limit, the tank's capacity and the envelope are ours.
const twin: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 2625,
  basicEmptyArm: 286400 / 2625,
  maxRampWeight: 3900,
  maxTakeoffWeight: 3900,
  maxLandingWeight: 3900,
  maxZeroFuelWeight: 3500,
  stations: [
    { type: 'seatRow', id: 'front', arm: 105, seats: 2 },
    { type: 'seatRow', id: 'row2', arm: 142, seats: 2 },
    { type: 'cargo', id: 'baggage', arm: 167, maxWeight: 200 },
  ],
  fuelTanks: [{ id: 'main', arm: 117, capacity: 600, unusableFuel: 0 }],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 3900, arm: 100 }],
      aftLimits: [{ weight: 3900, arm: 120 }],
    },
  ],
};

// Fig. 6-6's loading with 160 lb more baggage than the figure, so the
// zero-fuel and ramp weights and the baggage station are over their limits.
const fig66: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'front', kind: 'person', weight: 320 },
    { stationId: 'row2', kind: 'person', weight: 290 },
    { stationId: 'baggage', kind: 'object', weight: 250 },
  ],
  fuelLoads: [{ tankId: 'main', weight: 480, basis: 'usable' }],
  startAndTaxiFuel: 24,
  fuelBurned: 210,
};

describe('a converted profile and loading', () => {
  const profile = convertProfile(twin, kgMm);
  const loading = convertLoading(twin, fig66, lbIn, kgMm);

  it('gives every phase the converted weight, moment and CG', () => {
    const phases = findLoadingPhases(twin, fig66);
    const converted = findLoadingPhases(profile, loading);
    const expectPhase = (actual: LoadingPhase, phase: LoadingPhase): void => {
      expect(actual.weight).toBeCloseTo(phase.weight * lb, 9);
      expect(actual.moment).toBeCloseTo(phase.moment * lb * 25.4, 6);
      expect(actual.arm).toBeCloseTo(phase.arm * 25.4, 9);
    };

    expectPhase(converted.zeroFuel, phases.zeroFuel);
    expectPhase(converted.ramp, phases.ramp);
    expectPhase(converted.takeoff, phases.takeoff);
    expectPhase(converted.landing, phases.landing);
  });

  it('breaks the same limits by the converted amounts', () => {
    const violations = findViolations(
      twin,
      findLoadingPhases(twin, fig66),
      fig66.loads,
    );
    const converted = findViolations(
      profile,
      findLoadingPhases(profile, loading),
      loading.loads,
    );

    expect(violations.map(({ code }) => code)).toEqual([
      'overMaxWeight',
      'overMaxWeight',
      'aboveEnvelope',
      'overStationMaxWeight',
    ]);
    expect(converted.map(({ code }) => code)).toEqual(
      violations.map(({ code }) => code),
    );
    converted.forEach((violation, index) => {
      const original = violations[index];
      expect(violation.excess).toBeCloseTo((original?.excess ?? 0) * lb, 9);
    });
  });

  it('has the same profile problems', () => {
    const codes = (value: AircraftProfile): string[] =>
      findProfileProblems(value).map(({ code }) => code);

    expect(codes(convertProfile(everyPart, kgMm))).toEqual(codes(everyPart));
  });
});

describe('convertLoading', () => {
  const loading: Loading = {
    installedEquipmentIds: ['radio'],
    loads: [
      { stationId: 'pilot', kind: 'person', weight: 170 },
      { stationId: 'baggageA', kind: 'object', weight: 0 },
    ],
    fuelLoads: [
      { tankId: 'main', weight: 200, basis: 'total' },
      { tankId: 'aux', weight: 30, basis: 'usable' },
    ],
    startAndTaxiFuel: 8,
    fuelBurned: 90,
    burnSequence: [{ tankIds: ['aux'], weight: 30 }, { tankIds: ['main'] }],
  };

  it('converts every weight', () => {
    expect(convertLoading(everyPart, loading, lbIn, kgMm)).toEqual({
      installedEquipmentIds: ['radio'],
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 170 * lb },
        { stationId: 'baggageA', kind: 'object', weight: 0 },
      ],
      fuelLoads: [
        { tankId: 'main', weight: 200 * lb, basis: 'total' },
        { tankId: 'aux', weight: 30 * lb, basis: 'usable' },
      ],
      startAndTaxiFuel: 8 * lb,
      fuelBurned: 90 * lb,
      burnSequence: [
        { tankIds: ['aux'], weight: 30 * lb },
        { tankIds: ['main'] },
      ],
    });
  });

  it("converts the aerodromes' maximum weights and each alternate's fuel", () => {
    const converted = convertLoading(
      everyPart,
      {
        ...loading,
        aerodromeMaxTakeoffWeight: 2400,
        aerodromeMaxLandingWeight: 2300,
        alternates: [
          { alternateFuel: 60 },
          { alternateFuel: 50, aerodromeMaxLandingWeight: 2250 },
        ],
      },
      lbIn,
      kgMm,
    );
    expect(converted.aerodromeMaxTakeoffWeight).toBe(2400 * lb);
    expect(converted.aerodromeMaxLandingWeight).toBe(2300 * lb);
    expect(converted.alternates).toEqual([
      { alternateFuel: 60 * lb },
      { alternateFuel: 50 * lb, aerodromeMaxLandingWeight: 2250 * lb },
    ]);
  });

  it('gives the same loading in the same weight unit', () => {
    expect(
      convertLoading(everyPart, loading, lbIn, {
        weightUnit: 'lb',
        lengthUnit: 'mm',
      }),
    ).toEqual(loading);
  });

  // FAA Fig. 6-1 (p. 6-2): 105 gal with 103 usable at 6 lb/gal is 630 lb,
  // 12 lb of it unusable.
  const fig61: AircraftProfile = {
    ...twin,
    fuelTanks: [{ id: 'left', arm: 61, capacity: 630, unusableFuel: 12 }],
  };

  it('fills a full tank of usable fuel exactly', () => {
    const full: Loading = {
      ...fig66,
      fuelLoads: [{ tankId: 'left', weight: 618, basis: 'usable' }],
    };
    const converted = convertLoading(fig61, full, lbIn, kgMm);

    expect(converted.fuelLoads).toEqual([
      { tankId: 'left', weight: 630 * lb - 12 * lb, basis: 'usable' },
    ]);
    expect(
      findFuelProblems(convertProfile(fig61, kgMm), converted.fuelLoads),
    ).toEqual([]);
  });

  it('fills a full tank of total fuel exactly', () => {
    const full: Loading = {
      ...fig66,
      fuelLoads: [{ tankId: 'left', weight: 630, basis: 'total' }],
    };

    expect(convertLoading(fig61, full, lbIn, kgMm).fuelLoads).toEqual([
      { tankId: 'left', weight: 630 * lb, basis: 'total' },
    ]);
  });

  it.each([
    ['lb', 'kg'],
    ['kg', 'lb'],
  ] as const)('never overfills a full tank from %s to %s', (from, to) => {
    const units: ProfileUnits = { weightUnit: to, lengthUnit: 'in' };
    const overfilled: string[] = [];

    for (let capacity = 10; capacity <= 2000; capacity += 1) {
      const fuelTanks: FuelTank[] = [];
      for (
        let unusable = 0;
        unusable <= 40 && unusable < capacity;
        unusable += 1
      ) {
        fuelTanks.push({
          id: `${unusable}`,
          arm: 48,
          capacity,
          unusableFuel: unusable,
        });
      }
      const profile: AircraftProfile = { ...twin, weightUnit: from, fuelTanks };
      const full: Loading = {
        ...fig66,
        fuelLoads: fuelTanks.flatMap((tank) => [
          {
            tankId: tank.id,
            weight: tank.capacity - tank.unusableFuel,
            basis: 'usable' as const,
          },
        ]),
      };
      const converted = convertLoading(
        profile,
        full,
        { weightUnit: from, lengthUnit: 'in' },
        units,
      );
      findFuelProblems(convertProfile(profile, units), converted.fuelLoads)
        .filter(({ code }) => code === 'overCapacity')
        .forEach(({ tankId }) => overfilled.push(`${capacity}/${tankId}`));
    }

    expect(overfilled).toEqual([]);
  });

  it('converts a part-full tank raw', () => {
    const part: Loading = {
      ...fig66,
      fuelLoads: [{ tankId: 'left', weight: 300, basis: 'usable' }],
    };

    expect(convertLoading(fig61, part, lbIn, kgMm).fuelLoads).toEqual([
      { tankId: 'left', weight: 300 * lb, basis: 'usable' },
    ]);
  });

  it('converts a load on an unknown tank raw', () => {
    const unknown: Loading = {
      ...fig66,
      fuelLoads: [{ tankId: 'right', weight: 618, basis: 'usable' }],
    };

    expect(convertLoading(fig61, unknown, lbIn, kgMm).fuelLoads).toEqual([
      { tankId: 'right', weight: 618 * lb, basis: 'usable' },
    ]);
  });
});

describe('convertFuelDensity', () => {
  it('converts the standard AVGAS and Jet A densities to kg per liter', () => {
    expect(convertFuelDensity(fuelDensityPresets.avgas, 'kg', 'liter')).toEqual(
      {
        weight: (6 * lb) / 3.785411784,
        weightUnit: 'kg',
        volumeUnit: 'liter',
      },
    );
    expect(
      convertFuelDensity(fuelDensityPresets.jetA, 'kg', 'liter').weight,
    ).toBeCloseTo(0.8088283843890522, 15);
  });

  it('comes back to 6 lb per US gallon', () => {
    const perLiter = convertFuelDensity(
      fuelDensityPresets.avgas,
      'kg',
      'liter',
    );

    expect(convertFuelDensity(perLiter, 'lb', 'usGallon').weight).toBeCloseTo(
      6,
      12,
    );
  });

  it('gives the same density in its own units', () => {
    expect(
      convertFuelDensity(fuelDensityPresets.avgas, 'lb', 'usGallon'),
    ).toEqual(fuelDensityPresets.avgas);
  });
});

describe('convertOilDensity', () => {
  it('gives the FAA 7.5 lb per gallon from 1.875 lb per quart (FAA p. 3-4)', () => {
    expect(
      convertOilDensity(oilDensityPresets.perUsQuart, 'lb', 'usGallon'),
    ).toEqual(oilDensityPresets.perUsGallon);
  });

  it('converts to kg per liter', () => {
    expect(
      convertOilDensity(oilDensityPresets.perUsQuart, 'kg', 'liter').weight,
    ).toBeCloseTo(0.8986982048767248, 15);
  });
});

// FAA-H-8083-1B, Figs. 8-1 and 8-4 (pp. 8-2 to 8-4): lateral arms from butt
// line zero, positive right; 50 gal of fuel, 48 gal usable, at 6 lb/gal.
const helicopter: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1545,
  basicEmptyArm: 101.4,
  basicEmptyLateralArm: 0.2,
  maxRampWeight: 2250,
  maxTakeoffWeight: 2250,
  maxLandingWeight: 2250,
  stations: [
    { type: 'seat', id: 'pilot', arm: 64, lateralArm: 13.5 },
    { type: 'seat', id: 'passenger', arm: 64, lateralArm: -13.5 },
  ],
  fuelTanks: [
    { id: 'main', arm: 96, lateralArm: -8.4, capacity: 300, unusableFuel: 12 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 1600, arm: 92 },
        { weight: 2250, arm: 92 },
      ],
      aftLimits: [
        { weight: 1600, arm: 98 },
        { weight: 2250, arm: 95 },
      ],
    },
  ],
};

// Fig. 8-4, with the 26 gal of the first leg (p. 8-3) burned.
const fig84: Loading = {
  installedEquipmentIds: [],
  loads: [
    { stationId: 'pilot', kind: 'person', weight: 200 },
    { stationId: 'passenger', kind: 'person', weight: 170 },
  ],
  fuelLoads: [{ tankId: 'main', weight: 288, basis: 'usable' }],
  startAndTaxiFuel: 0,
  fuelBurned: 156,
};

describe('convertProfile with lateral data', () => {
  // An item of ours, so every kind of part carries a lateral arm.
  const withEquipment: AircraftProfile = {
    ...helicopter,
    optionalEquipment: [
      {
        id: 'dualControls',
        weight: 10,
        arm: 64,
        lateralArm: -10,
        inBasicEmptyWeight: false,
      },
    ],
  };

  it('converts every lateral arm as a length', () => {
    const converted = convertProfile(withEquipment, {
      weightUnit: 'lb',
      lengthUnit: 'mm',
    });
    expect(converted.basicEmptyLateralArm).toBeCloseTo(0.2 * 25.4, 10);
    expect(converted.stations.map(({ lateralArm }) => lateralArm)).toEqual([
      13.5 * 25.4,
      -13.5 * 25.4,
    ]);
    expect(converted.fuelTanks[0]?.lateralArm).toBeCloseTo(-8.4 * 25.4, 10);
    expect(converted.optionalEquipment?.[0]?.lateralArm).toBe(-10 * 25.4);
  });

  it("converts a moment table tank's lateral arm", () => {
    const profile: AircraftProfile = {
      ...helicopter,
      fuelTanks: [
        {
          id: 'main',
          lateralArm: -8.4,
          capacity: 300,
          unusableFuel: 12,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 288, moment: 27648 },
          ],
        },
      ],
    };
    const [tank] = convertProfile(profile, kgMm).fuelTanks;
    expect(tank?.lateralArm).toBeCloseTo(-8.4 * 25.4, 10);
  });

  it('leaves lateral arms alone in a new weight unit', () => {
    const converted = convertProfile(withEquipment, {
      weightUnit: 'kg',
      lengthUnit: 'in',
    });
    expect(converted.basicEmptyLateralArm).toBe(0.2);
    expect(converted.fuelTanks[0]?.lateralArm).toBe(-8.4);
  });

  it('leaves lateral arms out when the profile has none', () => {
    const { basicEmptyLateralArm: _lateral, ...profile } = helicopter;
    const converted = convertProfile(
      {
        ...profile,
        stations: [{ type: 'seat', id: 'pilot', arm: 64 }],
        fuelTanks: [{ id: 'main', arm: 96, capacity: 300, unusableFuel: 12 }],
      },
      kgMm,
    );
    expect(converted).not.toHaveProperty('basicEmptyLateralArm');
    expect(converted.stations[0]).not.toHaveProperty('lateralArm');
    expect(converted.fuelTanks[0]).not.toHaveProperty('lateralArm');
  });

  it('gives the converted lateral moment and CG at every phase', () => {
    const phases = findLoadingPhases(helicopter, fig84);
    const converted = findLoadingPhases(
      convertProfile(helicopter, kgMm),
      convertLoading(helicopter, fig84, lbIn, kgMm),
    );
    for (const name of ['zeroFuel', 'ramp', 'takeoff', 'landing'] as const) {
      expect(converted[name].lateralMoment).toBeCloseTo(
        convertMoment(phases[name].lateralMoment ?? Number.NaN, lbIn, kgMm),
        8,
      );
      expect(converted[name].lateralArm).toBeCloseTo(
        convertLength(phases[name].lateralArm ?? Number.NaN, 'in', 'mm'),
        8,
      );
    }
  });
});

describe('convertProfile with lateral envelopes', () => {
  const withLateral: AircraftProfile = {
    ...helicopter,
    lateralEnvelopes: [
      {
        category: 'normal',
        leftLimits: [
          { weight: 1650, lateralArm: -1 },
          { weight: 2250, lateralArm: -0.8 },
        ],
        rightLimits: [
          { weight: 1650, lateralArm: 1 },
          { weight: 2250, lateralArm: 1.6 },
        ],
        interpolation: 'moment',
      },
      {
        category: 'normal',
        bands: [
          {
            maxWeight: 2200,
            leftLimits: [
              { arm: 94, lateralArm: -3 },
              { arm: 95, lateralArm: -1 },
            ],
            rightLimits: [{ arm: 94, lateralArm: 4 }],
          },
        ],
      },
    ],
  };

  it('converts weights, arms and lateral arms', () => {
    const [byWeight, inBands] =
      convertProfile(withLateral, kgMm).lateralEnvelopes ?? [];

    expect(byWeight).toEqual({
      category: 'normal',
      leftLimits: [
        { weight: 1650 * lb, lateralArm: -25.4 },
        { weight: 2250 * lb, lateralArm: -0.8 * 25.4 },
      ],
      rightLimits: [
        { weight: 1650 * lb, lateralArm: 25.4 },
        { weight: 2250 * lb, lateralArm: 1.6 * 25.4 },
      ],
      interpolation: 'moment',
    });
    expect(inBands).toEqual({
      category: 'normal',
      bands: [
        {
          maxWeight: 2200 * lb,
          leftLimits: [
            { arm: 94 * 25.4, lateralArm: -3 * 25.4 },
            { arm: 95 * 25.4, lateralArm: -25.4 },
          ],
          rightLimits: [{ arm: 94 * 25.4, lateralArm: 4 * 25.4 }],
        },
      ],
    });
    expect(
      aircraftProfileSchema.safeParse(convertProfile(withLateral, kgMm))
        .success,
    ).toBe(true);
  });

  it('gives the same lateral violations in kg and mm', () => {
    const loading: Loading = {
      ...fig84,
      loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
      fuelLoads: [{ tankId: 'main', weight: 132, basis: 'usable' }],
      fuelBurned: 0,
    };
    const codes = (profile: AircraftProfile, given: Loading) =>
      findViolations(profile, findLoadingPhases(profile, given), given.loads)
        .filter(({ code }) => code === 'leftOfLimit' || code === 'rightOfLimit')
        .map((violation) => [
          'phase' in violation ? violation.phase : undefined,
          violation.code,
        ]);

    const converted = convertProfile(withLateral, kgMm);
    expect(
      codes(converted, convertLoading(withLateral, loading, lbIn, kgMm)),
    ).toEqual(codes(withLateral, loading));
    expect(codes(withLateral, loading)).not.toEqual([]);
  });
});

// Ours: a variable-arm main tank (+20 to 100 lb, +30 to 200 lb, +40 for the
// last 100 lb) and a fixed-arm aux tank at +60, with fuel kept as ballast in
// both. Fuel comes out of both in proportion, 3 to 1.
const ballastTanks: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1000,
  basicEmptyArm: 50,
  maxRampWeight: 2000,
  maxTakeoffWeight: 2000,
  maxLandingWeight: 2000,
  stations: [],
  fuelTanks: [
    {
      id: 'main',
      capacity: 300,
      unusableFuel: 0,
      momentTable: [
        { weight: 0, moment: 0 },
        { weight: 100, moment: 2000 },
        { weight: 200, moment: 5000 },
        { weight: 300, moment: 9000 },
      ],
    },
    { id: 'aux', arm: 60, capacity: 100, unusableFuel: 0 },
  ],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 2000, arm: 30 }],
      aftLimits: [{ weight: 2000, arm: 70 }],
    },
  ],
};

const withBallastFuel: Loading = {
  installedEquipmentIds: [],
  loads: [],
  fuelLoads: [
    { tankId: 'main', weight: 150, basis: 'usable' },
    { tankId: 'aux', weight: 50, basis: 'usable' },
  ],
  startAndTaxiFuel: 10,
  fuelBurned: 100,
  ballastFuel: [
    { tankId: 'main', weight: 80 },
    { tankId: 'aux', weight: 20 },
  ],
};

describe('convertLoading with ballast fuel', () => {
  it('converts each ballast fuel weight', () => {
    const converted = convertLoading(ballastTanks, withBallastFuel, lbIn, {
      weightUnit: 'kg',
      lengthUnit: 'in',
    });
    expect(converted.ballastFuel).toEqual([
      { tankId: 'main', weight: 80 * 0.45359237 },
      { tankId: 'aux', weight: 20 * 0.45359237 },
    ]);
  });

  it('keeps fuel and ballast fuel that fill a tank within the converted tank', () => {
    // Ours: a 2,000 lb tank with 20 lb unusable, filled by fuel f and ballast
    // fuel 1,980 - f. Converted plainly, kilograms of the two can add up past
    // the converted capacity.
    const wingTank: AircraftProfile = {
      ...ballastTanks,
      maxRampWeight: 5000,
      maxTakeoffWeight: 5000,
      maxLandingWeight: 5000,
      fuelTanks: [{ id: 'wing', arm: 40, capacity: 2000, unusableFuel: 20 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 5000, arm: 30 }],
          aftLimits: [{ weight: 5000, arm: 70 }],
        },
      ],
    };
    const units = { weightUnit: 'kg', lengthUnit: 'mm' } as const;
    const kgProfile = convertProfile(wingTank, units);
    const usableCapacity =
      convertWeight(2000, 'lb', 'kg') - convertWeight(20, 'lb', 'kg');
    for (let step = 1; step < 500; step += 1) {
      const fuel = (step * 3.97) % 1980;
      const loading: Loading = {
        installedEquipmentIds: [],
        loads: [],
        fuelLoads: [{ tankId: 'wing', weight: fuel, basis: 'usable' }],
        startAndTaxiFuel: 0,
        fuelBurned: 0,
        ballastFuel: [{ tankId: 'wing', weight: 1980 - fuel }],
      };
      findLoadingPhases(wingTank, loading);
      const converted = convertLoading(wingTank, loading, lbIn, units);
      expect(() => findLoadingPhases(kgProfile, converted)).not.toThrow();
      const [fuelLoad] = converted.fuelLoads;
      const [ballast] = converted.ballastFuel ?? [];
      expect((fuelLoad?.weight ?? 0) + (ballast?.weight ?? 0)).toBeCloseTo(
        usableCapacity,
        9,
      );
    }
  });

  it('keeps ballast fuel that fills a moment table, or a tank on its own, within it', () => {
    const units = { weightUnit: 'kg', lengthUnit: 'in' } as const;
    const kgProfile = convertProfile(ballastTanks, units);
    const full: Loading = {
      ...withBallastFuel,
      fuelLoads: [{ tankId: 'main', weight: 150.3, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
      ballastFuel: [
        { tankId: 'main', weight: 300 - 150.3 },
        { tankId: 'aux', weight: 100 },
      ],
    };
    const converted = convertLoading(ballastTanks, full, lbIn, units);
    expect(() => findLoadingPhases(kgProfile, converted)).not.toThrow();
    expect(converted.ballastFuel?.[1]).toEqual({
      tankId: 'aux',
      weight: convertWeight(100, 'lb', 'kg'),
    });
  });
});

describe('convertProfile with a maximum landing weight line', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10): 3,210 lb at 141.4 in to 3,400 lb at 142.7 in. Ours: the rest,
  // with an envelope that reaches 3,400 lb.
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
    stations: [{ type: 'seatRow', id: 'front', arm: 143.5, seats: 2 }],
    fuelTanks: [{ id: 'main', arm: 154.9, capacity: 552, unusableFuel: 12 }],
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

  it('converts each point of the line', () => {
    expect(convertProfile(profile, kgMm).maxLandingWeightLine).toEqual([
      { arm: 141.4 * 25.4, weight: 3210 * lb },
      { arm: 142.7 * 25.4, weight: 3400 * lb },
    ]);
  });

  it('finds the same violations in either unit', () => {
    // Ours: a landing over the line, as 3,300 lb at 141.85 in.
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 215 },
        { stationId: 'front', kind: 'person', weight: 215 },
      ],
      fuelLoads: [{ tankId: 'main', weight: 536, basis: 'usable' }],
      startAndTaxiFuel: 6,
      fuelBurned: 60,
    };
    const metric = convertProfile(profile, kgMm);
    const metricLoading = convertLoading(profile, loading, lbIn, kgMm);
    const codes = (target: AircraftProfile, at: Loading) =>
      findViolations(target, findLoadingPhases(target, at), at.loads).map(
        ({ code }) => code,
      );

    expect(codes(profile, loading)).toEqual(['overMaxLandingWeightLine']);
    expect(codes(metric, metricLoading)).toEqual(['overMaxLandingWeightLine']);
    expect(findProfileProblems(metric)).toEqual([]);
  });
});

describe('convertArea', () => {
  // NIST Handbook 44 (2027), Appendix C, p. C-11.
  it.each([
    ['square inches to square centimeters', 1, 'in2', 'cm2', 6.4516],
    ['square feet to square centimeters', 1, 'ft2', 'cm2', 929.0304],
    ['square feet to square meters', 1, 'ft2', 'm2', 0.09290304],
    ['square feet to square inches', 12, 'ft2', 'in2', 1728],
    ['square meters to square millimeters', 1, 'm2', 'mm2', 1_000_000],
    ['an area to its own unit', 11.28, 'ft2', 'ft2', 11.28],
  ] as const)('converts %s', (_, area, from, to, expected) => {
    expect(convertArea(area, from, to)).toBeCloseTo(expected, 9);
  });

  it('gives the handbook pallets their square feet', () => {
    // FAA-H-8083-1B p. 9-9 and Fig. 9-28.
    expect(convertArea(36 * 48, 'in2', 'ft2')).toBe(12);
    expect(convertArea(48.5 * 33.5, 'in2', 'ft2')).toBe(11.28298611111111);
  });

  it('throws for an area that is not finite', () => {
    expect(() => convertArea(Number.NaN, 'ft2', 'm2')).toThrow(RangeError);
  });
});

describe('convertFloorLoad', () => {
  it.each([
    [100, 'kg', 'm2', 488.24276363830506],
    [115, 'kg', 'm2', 561.4791781840509],
    [169, 'kg', 'm2', 825.1302705487357],
    [100, 'lb', 'in2', 0.6944444444444445],
    [100, 'lb', 'ft2', 100],
  ] as const)(
    'converts %s lb per square foot to %s per %s',
    (floorLoad, weightUnit, areaUnit, expected) => {
      expect(
        convertFloorLoad(
          floorLoad,
          { weightUnit: 'lb', areaUnit: 'ft2' },
          { weightUnit, areaUnit },
        ),
      ).toBe(expected);
    },
  );

  it('throws for a floor load that is not finite', () => {
    expect(() =>
      convertFloorLoad(
        Number.POSITIVE_INFINITY,
        { weightUnit: 'lb', areaUnit: 'ft2' },
        { weightUnit: 'kg', areaUnit: 'm2' },
      ),
    ).toThrow(RangeError);
  });
});

describe('convertProfile and convertLoading with floor loads', () => {
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    areaUnit: 'ft2',
    basicEmptyWeight: 9005,
    basicEmptyArm: 288,
    maxRampWeight: 16600,
    maxTakeoffWeight: 16600,
    maxLandingWeight: 16000,
    stations: [
      {
        type: 'cargo',
        id: 'sectionA',
        arm: 225,
        maxWeight: 600,
        maxFloorLoad: 100,
        floorArea: 12,
      },
      { type: 'seat', id: 'pilot', arm: 130 },
    ],
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 16600, arm: 270 }],
        aftLimits: [{ weight: 16600, arm: 300 }],
      },
    ],
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'sectionA', kind: 'object', weight: 450, contactArea: 4.5 },
      { stationId: 'sectionA', kind: 'object', weight: 100 },
    ],
    fuelLoads: [],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };
  const metric: ProfileUnits = {
    weightUnit: 'kg',
    lengthUnit: 'm',
    areaUnit: 'm2',
  };

  it('converts the floor load and floor area to the target area unit', () => {
    const converted = convertProfile(profile, metric);
    expect(converted.areaUnit).toBe('m2');
    expect(converted.stations[0]).toEqual({
      type: 'cargo',
      id: 'sectionA',
      arm: 5.715,
      maxWeight: 272.155422,
      maxFloorLoad: 488.24276363830506,
      floorArea: 1.11483648,
    });
    expect(aircraftProfileSchema.parse(converted)).toEqual(converted);
  });

  it('converts each contact area and adds none', () => {
    expect(convertLoading(profile, loading, lbIn, metric).loads).toEqual([
      {
        stationId: 'sectionA',
        kind: 'object',
        weight: 204.1165665,
        contactArea: 0.41806368,
      },
      { stationId: 'sectionA', kind: 'object', weight: 45.359237 },
    ]);
  });

  it('keeps the area unit when the target has none, giving kilograms per square foot', () => {
    const converted = convertProfile(profile, {
      weightUnit: 'kg',
      lengthUnit: 'in',
    });
    expect(converted.areaUnit).toBe('ft2');
    expect(converted.stations[0]).toMatchObject({
      maxFloorLoad: 45.359237,
      floorArea: 12,
    });
    expect(
      convertLoading(profile, loading, lbIn, {
        weightUnit: 'kg',
        lengthUnit: 'in',
      }).loads[0]?.contactArea,
    ).toBe(4.5);
  });

  it('converts a floor load by weight alone on a profile with no area unit', () => {
    const { areaUnit: _, ...withoutUnit } = profile;
    const converted = convertProfile(withoutUnit, metric);
    expect(converted.areaUnit).toBeUndefined();
    expect('areaUnit' in converted).toBe(false);
    expect(converted.stations[0]).toMatchObject({
      maxFloorLoad: 45.359237,
      floorArea: 12,
    });
    expect(
      convertLoading(withoutUnit, loading, lbIn, metric).loads[0]?.contactArea,
    ).toBe(4.5);
  });

  it('can move a load on its floor limit over it by a unit in the last place', () => {
    // 25 lb on 0.25 square feet is exactly 100 lb per square foot. In kg and
    // square meters the floor load rounds one floating-point number above the
    // converted limit, as about a quarter of loadings on a limit do.
    const onLimit: Loading = {
      ...loading,
      loads: [
        {
          stationId: 'sectionA',
          kind: 'object',
          weight: 25,
          contactArea: 0.25,
        },
      ],
    };
    expect(checkFloorLoads(profile, onLimit.loads).loads[0]).toMatchObject({
      floorLoad: 100,
      isWithinMaxFloorLoad: true,
    });
    const converted = checkFloorLoads(
      convertProfile(profile, metric),
      convertLoading(profile, onLimit, lbIn, metric).loads,
    ).loads[0];
    expect(converted).toMatchObject({
      floorLoad: 488.2427636383051,
      maxFloorLoad: 488.24276363830506,
      isWithinMaxFloorLoad: false,
    });
  });
});

describe('convertProfile with minimum weights', () => {
  it('converts the minimum weight and a seat’s minimum', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1460,
      basicEmptyArm: 106.2,
      maxRampWeight: 2400,
      maxTakeoffWeight: 2400,
      maxLandingWeight: 2400,
      // R44 POH p. 2-3: "Minimum gross weight 1550 lb (703 kg)".
      minWeight: 1550,
      stations: [
        // Ours: 55 kg, the PIK-20 E's cockpit minimum, in pounds.
        {
          type: 'seat',
          id: 'pilot',
          arm: 49.5,
          minWeight: 121.25424420168267,
        },
        { type: 'seat', id: 'passenger', arm: 49.5 },
      ],
      fuelTanks: [{ id: 'main', arm: 106.0, capacity: 177, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1550, arm: 92.0 },
            { weight: 2400, arm: 93.0 },
          ],
          aftLimits: [
            { weight: 1550, arm: 102.5 },
            { weight: 2400, arm: 98.0 },
          ],
        },
      ],
    };

    const converted = convertProfile(profile, {
      weightUnit: 'kg',
      lengthUnit: 'in',
    });
    expect(converted.minWeight).toBe(703.0681735000001);
    expect(converted.stations[0]).toEqual({
      type: 'seat',
      id: 'pilot',
      arm: 49.5,
      minWeight: 55,
    });
    expect('minWeight' in (converted.stations[1] ?? {})).toBe(false);

    const { minWeight: _minWeight, ...withoutMinimum } = profile;
    expect(
      'minWeight' in
        convertProfile(withoutMinimum, { weightUnit: 'kg', lengthUnit: 'in' }),
    ).toBe(false);
  });
});

describe('convertProfile with no CG range', () => {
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

  it('converts the weights and keeps no envelope', () => {
    const converted = convertProfile(trike, {
      weightUnit: 'lb',
      lengthUnit: 'in',
    });
    expect(converted.basicEmptyWeight).toBe(551.155655462194);
    expect(converted.maxTakeoffWeight).toBe(992.0801798319491);
    expect(converted.combinedLimits?.[0]?.maxWeight).toBe(529.1094292437061);
    expect(converted.cgEnvelopes).toEqual([]);
    expect(converted.aircraftCategory).toBe('weightShiftControl');
  });
});

describe('convertLoading and the profile the loading was made for', () => {
  it('throws for the converted profile, whose units are not the loading’s', () => {
    expect(() =>
      convertLoading(convertProfile(twin, kgMm), fig66, lbIn, kgMm),
    ).toThrow(
      "Loading units lb, in, no area unit are not its profile's kg, mm, no area unit",
    );
  });

  it('throws for an area unit that is not the profile’s', () => {
    const withArea: AircraftProfile = { ...twin, areaUnit: 'ft2' };
    expect(() =>
      convertLoading(withArea, fig66, { ...lbIn, areaUnit: 'in2' }, kgMm),
    ).toThrow(RangeError);
    expect(() =>
      convertLoading(withArea, fig66, { ...lbIn, areaUnit: 'ft2' }, kgMm),
    ).not.toThrow();
  });

  it('ignores an area unit on a profile with none, as convertProfile does', () => {
    const from: ProfileUnits = { ...lbIn, areaUnit: 'in2' };
    expect(convertLoading(twin, fig66, from, kgMm)).toEqual(
      convertLoading(twin, fig66, lbIn, kgMm),
    );
    expect(convertProfile(twin, { ...kgMm, areaUnit: 'm2' })).toEqual(
      convertProfile(twin, kgMm),
    );
  });

  it('gives a converted loading back unchanged with its converted profile in the same units', () => {
    const converted = convertLoading(twin, fig66, lbIn, kgMm);
    expect(
      convertLoading(convertProfile(twin, kgMm), converted, kgMm, kgMm),
    ).toEqual(converted);
  });
});

describe('converted full tanks', () => {
  // Ours: a 288 lb tank with 6 lb unusable and its moment table up to the
  // 282 lb of usable fuel. Converted one by one, 288 lb less 6 lb in kg is a
  // unit in the last place above 282 lb in kg.
  const tableProfile: AircraftProfile = {
    ...twin,
    fuelTanks: [
      {
        id: 'main',
        capacity: 288,
        unusableFuel: 6,
        momentTable: [
          { weight: 0, moment: 0 },
          { weight: 282, moment: 13536 },
        ],
      },
    ],
  };

  it('keeps the moment table up to the converted usable capacity', () => {
    const converted = convertProfile(tableProfile, kgMm);
    expect(converted.fuelTanks).toEqual([
      {
        id: 'main',
        capacity: 130.63460256000002,
        unusableFuel: 2.7215542200000002,
        momentTable: [
          { weight: 0, moment: 0 },
          { weight: 127.91304834000002, moment: 155951.588536128 },
        ],
      },
    ]);
    expect(convertWeight(282, 'lb', 'kg')).toBe(127.91304834);
    const codes = (profile: AircraftProfile): string[] =>
      findProfileProblems(profile).map(({ code }) => code);
    expect(codes(converted)).toEqual(codes(tableProfile));
  });

  it.each(['usable', 'total'] as const)(
    'fills the converted table with a full tank of %s fuel',
    (basis) => {
      const full: Loading = {
        ...fig66,
        fuelLoads: [
          { tankId: 'main', weight: basis === 'usable' ? 282 : 288, basis },
        ],
      };
      expect(() =>
        findLoadingPhases(
          convertProfile(tableProfile, kgMm),
          convertLoading(tableProfile, full, lbIn, kgMm),
        ),
      ).not.toThrow();
    },
  );

  it('keeps whether the CG is limited at zero fuel', () => {
    expect(
      convertProfile({ ...tableProfile, isCgLimitedAtZeroFuel: true }, kgMm)
        .isCgLimitedAtZeroFuel,
    ).toBe(true);
  });

  it('reads a fuel load with no basis as usable fuel, as the engine does', () => {
    const noBasis: Loading = {
      ...fig66,
      fuelLoads: [{ tankId: 'main', weight: 282 } as FuelLoad],
    };
    const converted = convertLoading(tableProfile, noBasis, lbIn, kgMm);
    const [tank] = convertProfile(tableProfile, kgMm).fuelTanks;
    expect(converted.fuelLoads).toEqual([
      {
        tankId: 'main',
        weight: (tank?.capacity ?? 0) - (tank?.unusableFuel ?? 0),
      },
    ]);
    expect(() =>
      findLoadingPhases(convertProfile(tableProfile, kgMm), converted),
    ).not.toThrow();
  });

  it('converts ballast fuel and fuel burned beside a load with no basis as beside usable fuel', () => {
    // Ballast fuel fills the tank beside 200 lb, and the flight burns all 200.
    const convert = (fuelLoad: FuelLoad) =>
      convertLoading(
        tableProfile,
        {
          ...fig66,
          fuelLoads: [fuelLoad],
          ballastFuel: [{ tankId: 'main', weight: 82 }],
          startAndTaxiFuel: 7,
          fuelBurned: 193,
        },
        lbIn,
        kgMm,
      );
    const usable = convert({ tankId: 'main', weight: 200, basis: 'usable' });
    const noBasis = convert({ tankId: 'main', weight: 200 } as FuelLoad);
    expect(noBasis).toEqual({
      ...usable,
      fuelLoads: [{ tankId: 'main', weight: 200 * lb }],
    });
    expect(noBasis.startAndTaxiFuel + noBasis.fuelBurned).toBe(200 * lb);
    expect(noBasis.ballastFuel?.[0]?.weight).not.toBe(82 * lb);
  });

  it('keeps total fuel up to the top of a shorter moment table within it', () => {
    const failures: string[] = [];
    for (let tenths = 1; tenths <= 40; tenths += 1) {
      const unusableFuel = tenths * 0.3;
      for (let top = 100.1; top < 290; top += 7.3) {
        const profile: AircraftProfile = {
          ...twin,
          fuelTanks: [
            {
              id: 'main',
              capacity: 300,
              unusableFuel,
              momentTable: [
                { weight: 0, moment: 0 },
                { weight: top, moment: top * 48 },
              ],
            },
          ],
        };
        const loading: Loading = {
          ...fig66,
          fuelLoads: [
            { tankId: 'main', weight: top + unusableFuel, basis: 'total' },
          ],
          startAndTaxiFuel: 0,
          fuelBurned: 0,
        };
        if (findFuelProblems(profile, loading.fuelLoads).length > 0) {
          continue;
        }
        const converted = convertLoading(profile, loading, lbIn, kgMm);
        if (
          findFuelProblems(convertProfile(profile, kgMm), converted.fuelLoads)
            .length > 0
        ) {
          failures.push(`${unusableFuel}/${top}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('keeps fuel that fits its tank within the converted tank, and ballast fuel at zero or more', () => {
    // Ours: usable fuel one unit in the last place below the usable capacity,
    // and ballast fuel filling the rest. Converted plainly, the fuel load is
    // past the converted usable capacity, which left negative ballast fuel.
    const capacity = 73.58523275012281;
    const unusableFuel = 9.9185082109236;
    const fuel = 63.66672453919921;
    const profile: AircraftProfile = {
      ...twin,
      fuelTanks: [{ id: 'main', arm: 48, capacity, unusableFuel }],
    };
    const loading: Loading = {
      ...fig66,
      fuelLoads: [{ tankId: 'main', weight: fuel, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
      ballastFuel: [{ tankId: 'main', weight: 7.105427357601002e-15 }],
    };
    expect(convertWeight(fuel, 'lb', 'kg')).toBeGreaterThan(
      convertWeight(capacity, 'lb', 'kg') -
        convertWeight(unusableFuel, 'lb', 'kg'),
    );

    const kgProfile = convertProfile(profile, kgMm);
    const converted = convertLoading(profile, loading, lbIn, kgMm);
    const [tank] = kgProfile.fuelTanks;
    expect(converted.fuelLoads[0]?.weight).toBe(
      (tank?.capacity ?? 0) - (tank?.unusableFuel ?? 0),
    );
    expect(converted.ballastFuel).toEqual([{ tankId: 'main', weight: 0 }]);
    expect(() => findLoadingPhases(kgProfile, converted)).not.toThrow();
  });

  it('burns a tank in a step of its usable capacity after converting', () => {
    // Ours: 105 lb tanks with 3 lb unusable, the left burned first in a step
    // of its 102 lb of usable fuel.
    const twoTanks: AircraftProfile = {
      ...twin,
      fuelTanks: [
        { id: 'left', arm: 48, capacity: 105, unusableFuel: 3 },
        { id: 'right', arm: 48, capacity: 105, unusableFuel: 3 },
      ],
      burnSequence: [
        { tankIds: ['left'], weight: 102 },
        { tankIds: ['right'] },
      ],
    };
    const loading: Loading = {
      ...fig66,
      fuelLoads: [
        { tankId: 'left', weight: 105, basis: 'total' },
        { tankId: 'right', weight: 105, basis: 'total' },
      ],
      startAndTaxiFuel: 5,
      fuelBurned: 105,
    };
    const profile = convertProfile(twoTanks, kgMm);
    expect(profile.burnSequence?.[0]?.weight).toBe(105 * lb - 3 * lb);
    expect(() =>
      findLoadingPhases(profile, convertLoading(twoTanks, loading, lbIn, kgMm)),
    ).not.toThrow();
  });

  it('converts a loading’s own step of its tanks’ fuel to their converted fuel', () => {
    const twoTanks: AircraftProfile = {
      ...twin,
      fuelTanks: [
        { id: 'left', arm: 48, capacity: 105, unusableFuel: 3 },
        { id: 'right', arm: 48, capacity: 105, unusableFuel: 3 },
      ],
    };
    const loading: Loading = {
      ...fig66,
      fuelLoads: [
        { tankId: 'left', weight: 105, basis: 'total' },
        { tankId: 'right', weight: 80.3, basis: 'usable' },
      ],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
      burnSequence: [
        { tankIds: ['left', 'right'], weight: 102 + 80.3 },
        { tankIds: ['right'], weight: 7 },
      ],
    };
    expect(convertLoading(twoTanks, loading, lbIn, kgMm).burnSequence).toEqual([
      { tankIds: ['left', 'right'], weight: 105 * lb - 3 * lb + 80.3 * lb },
      { tankIds: ['right'], weight: 7 * lb },
    ]);
  });

  it('uses up the converted usable fuel when the loading burns it all', () => {
    // Ours: two 100 lb tanks with 3 lb unusable, 194 lb of usable fuel, 5 lb
    // of it at start and taxi and the rest en route.
    const twoTanks: AircraftProfile = {
      ...twin,
      fuelTanks: [
        { id: 'left', arm: 48, capacity: 100, unusableFuel: 3 },
        { id: 'right', arm: 48, capacity: 100, unusableFuel: 3 },
      ],
    };
    const loading: Loading = {
      ...fig66,
      fuelLoads: [
        { tankId: 'left', weight: 100, basis: 'total' },
        { tankId: 'right', weight: 100, basis: 'total' },
      ],
      startAndTaxiFuel: 5,
      fuelBurned: 189,
    };
    const converted = convertLoading(twoTanks, loading, lbIn, kgMm);
    const usable = (100 * lb - 3 * lb) * 2;
    expect(converted.startAndTaxiFuel).toBe(5 * lb);
    expect(converted.fuelBurned).toBeLessThanOrEqual(
      usable - converted.startAndTaxiFuel,
    );
    expect(converted.startAndTaxiFuel + converted.fuelBurned).toBe(usable);
    expect(() =>
      findLoadingPhases(convertProfile(twoTanks, kgMm), converted),
    ).not.toThrow();
  });

  it.each([
    ['lb', 'kg'],
    ['kg', 'lb'],
  ] as const)(
    'keeps full tanks full and burns them empty from %s to %s and back',
    (fromUnit, toUnit) => {
      const from: ProfileUnits = { weightUnit: fromUnit, lengthUnit: 'in' };
      const to: ProfileUnits = { weightUnit: toUnit, lengthUnit: 'mm' };
      const failures: string[] = [];

      for (let capacity = 100; capacity <= 400; capacity += 1) {
        for (const unusableFuel of [0, 3, 6, 18]) {
          for (const alternateFuel of [0, 30]) {
            const usable = capacity - unusableFuel;
            const profile: AircraftProfile = {
              ...twin,
              weightUnit: fromUnit,
              fuelTanks: [
                {
                  id: 'left',
                  capacity,
                  unusableFuel,
                  momentTable: [
                    { weight: 0, moment: 0 },
                    { weight: usable, moment: usable * 48 },
                  ],
                },
                { id: 'right', arm: 48, capacity, unusableFuel },
              ],
              burnSequence: [
                { tankIds: ['left'], weight: usable },
                { tankIds: ['right'] },
              ],
            };
            const loading: Loading = {
              ...fig66,
              fuelLoads: [
                { tankId: 'left', weight: usable, basis: 'usable' },
                { tankId: 'right', weight: capacity, basis: 'total' },
              ],
              startAndTaxiFuel: 8,
              fuelBurned: 2 * usable - 8 - alternateFuel,
              ...(alternateFuel > 0 && { alternates: [{ alternateFuel }] }),
            };
            findLoadingPhases(profile, loading);

            const convertedProfile = convertProfile(profile, to);
            const converted = convertLoading(profile, loading, from, to);
            const checks: [string, AircraftProfile, Loading][] = [
              [toUnit, convertedProfile, converted],
              [
                `${toUnit} and back`,
                convertProfile(convertedProfile, from),
                convertLoading(convertedProfile, converted, to, from),
              ],
            ];
            for (const [name, target, at] of checks) {
              const where = `${name} at ${capacity}/${unusableFuel}/${alternateFuel}`;
              const [left, right] = target.fuelTanks;
              if (
                at.fuelLoads[0]?.weight !==
                  (left?.capacity ?? 0) - (left?.unusableFuel ?? 0) ||
                at.fuelLoads[1]?.weight !== right?.capacity
              ) {
                failures.push(`${where}: not full`);
              }
              try {
                findLoadingPhases(target, at);
              } catch (error) {
                failures.push(`${where}: ${String(error)}`);
              }
              if (
                findProfileProblems(target).some(
                  ({ code }) => code === 'momentTableBelowCapacity',
                )
              ) {
                failures.push(`${where}: momentTableBelowCapacity`);
              }
            }
          }
        }
      }

      expect(failures).toEqual([]);
    },
  );
});

describe('converting what a caller passes with a profile', () => {
  const lbInFt2: ProfileUnits = { ...lbIn, areaUnit: 'ft2' };
  const kgMmM2: ProfileUnits = { ...kgMm, areaUnit: 'm2' };

  it('converts caution thresholds', () => {
    expect(
      convertCautionThresholds(
        {
          cgArm: 0.5,
          lateralArm: 1,
          phaseWeight: 50,
          stationWeight: 10,
          floorLoad: 100,
        },
        lbInFt2,
        { weightUnit: 'kg', lengthUnit: 'm', areaUnit: 'm2' },
      ),
    ).toEqual({
      cgArm: 0.0127,
      lateralArm: 0.0254,
      phaseWeight: 50 * lb,
      stationWeight: 10 * lb,
      floorLoad: 488.24276363830506,
    });
  });

  it('converts a floor load threshold by weight alone with no area unit, and adds no threshold', () => {
    expect(convertCautionThresholds({ floorLoad: 100 }, lbIn, kgMm)).toEqual({
      floorLoad: 100 * lb,
    });
    expect(convertCautionThresholds({}, lbIn, kgMm)).toEqual({});
  });

  it('converts adverse-loading and permanent ballast options', () => {
    expect(
      convertPermanentBallastOptions(
        {
          installedEquipmentIds: ['radio'],
          arm: 100,
          lateralArm: -2,
          category: 'normal',
          adverseLoading: {
            pilotStationId: 'front',
            occupantWeight: 170,
            minimumFuel: 30,
            rule: 'everyCombination',
          },
        },
        lbIn,
        kgMm,
      ),
    ).toEqual({
      installedEquipmentIds: ['radio'],
      arm: 2540,
      lateralArm: -50.8,
      category: 'normal',
      adverseLoading: {
        pilotStationId: 'front',
        occupantWeight: 170 * lb,
        minimumFuel: 30 * lb,
        rule: 'everyCombination',
      },
    });
    expect(
      convertAdverseLoadingOptions(
        { pilotStationId: 'front', metoHorsepower: 230 },
        lbIn,
        kgMm,
      ),
    ).toEqual({ pilotStationId: 'front', metoHorsepower: 230 });
  });

  it('converts every amount of each kind of fuel plan', () => {
    const plans: FuelPlan[] = [
      { startAndTaxiFuel: 8, takeoffFuel: 300, tripFuel: 200 },
      { startAndTaxiFuel: 8, takeoffFuel: 300, reserveFuel: 100 },
      { startAndTaxiFuel: 8, tripFuel: 200, reserveFuel: 100 },
    ];
    expect(plans.map((plan) => convertFuelPlan(plan, lbIn, kgMm))).toEqual([
      { startAndTaxiFuel: 8 * lb, takeoffFuel: 300 * lb, tripFuel: 200 * lb },
      {
        startAndTaxiFuel: 8 * lb,
        takeoffFuel: 300 * lb,
        reserveFuel: 100 * lb,
      },
      { startAndTaxiFuel: 8 * lb, tripFuel: 200 * lb, reserveFuel: 100 * lb },
    ]);
  });

  it("converts a loading's fuel plan with its ballast fuel", () => {
    const plan = findLoadingFuelPlan(twin, {
      ...fig66,
      ballastFuel: [{ tankId: 'main', weight: 40 }],
    });
    expect(convertFuelPlan(plan, lbIn, kgMm)).toEqual({
      rampFuel: 480 * lb,
      startAndTaxiFuel: 24 * lb,
      takeoffFuel: 456 * lb,
      tripFuel: 210 * lb,
      reserveFuel: 246 * lb,
      ballastFuel: 40 * lb,
    });
  });

  it('converts maximum payload options', () => {
    expect(
      convertMaximumPayloadOptions(
        {
          installedEquipmentIds: ['radio'],
          fuelPlan: { startAndTaxiFuel: 8, takeoffFuel: 300, tripFuel: 200 },
          category: 'normal',
          aircraftItemLoads: [
            { stationId: 'oil', kind: 'object', weight: 15, contactArea: 2 },
          ],
          aerodromeMaxTakeoffWeight: 2400,
          aerodromeMaxLandingWeight: 2300,
          alternates: [{ alternateFuel: 60, aerodromeMaxLandingWeight: 2250 }],
        },
        lbInFt2,
        kgMmM2,
      ),
    ).toEqual({
      installedEquipmentIds: ['radio'],
      fuelPlan: {
        startAndTaxiFuel: 8 * lb,
        takeoffFuel: 300 * lb,
        tripFuel: 200 * lb,
      },
      category: 'normal',
      aircraftItemLoads: [
        {
          stationId: 'oil',
          kind: 'object',
          weight: 15 * lb,
          contactArea: 0.18580607999999998,
        },
      ],
      aerodromeMaxTakeoffWeight: 2400 * lb,
      aerodromeMaxLandingWeight: 2300 * lb,
      alternates: [
        { alternateFuel: 60 * lb, aerodromeMaxLandingWeight: 2250 * lb },
      ],
    });
  });

  // Ours: odd amounts of fuel, in pounds on the twin and in kilograms on the
  // twin converted, whose plans convert to amounts that still agree exactly.
  it.each<[string, AircraftProfile, ProfileUnits, Loading, ProfileUnits]>([
    [
      'pounds to kilograms',
      twin,
      lbIn,
      {
        ...fig66,
        fuelLoads: [{ tankId: 'main', weight: 437.77, basis: 'usable' }],
        startAndTaxiFuel: 13.3,
        fuelBurned: 201.9,
      },
      kgMm,
    ],
    [
      'kilograms to pounds',
      convertProfile(twin, kgMm),
      kgMm,
      {
        ...fig66,
        fuelLoads: [{ tankId: 'main', weight: 198.57, basis: 'usable' }],
        startAndTaxiFuel: 6.03,
        fuelBurned: 91.7,
      },
      lbIn,
    ],
  ])(
    "converts a loading's fuel plan whose amounts still agree, %s",
    (_, profile, from, loading, to) => {
      const plan = findLoadingFuelPlan(profile, loading);
      const converted = convertFuelPlan(plan, from, to);
      expect(findFuelPlanProblems(profile, plan)).toEqual([]);
      expect(converted.takeoffFuel).toBe(
        converted.rampFuel - converted.startAndTaxiFuel,
      );
      expect(converted.reserveFuel).toBe(
        converted.takeoffFuel - converted.tripFuel,
      );
      expect(
        findFuelPlanProblems(convertProfile(profile, to), converted),
      ).toEqual([]);
    },
  );

  it('keeps a plan with every amount that has a problem one after converting', () => {
    const plans = [
      // Trip fuel 0.1 lb over the takeoff fuel.
      {
        rampFuel: 300,
        startAndTaxiFuel: 10,
        takeoffFuel: 290,
        tripFuel: 290.1,
        reserveFuel: -0.1,
      },
      // 20 lb of ramp fuel less 10 lb is not the 190 lb of takeoff fuel.
      {
        rampFuel: 20,
        startAndTaxiFuel: 10,
        takeoffFuel: 190,
        tripFuel: 100,
        reserveFuel: 90,
      },
    ];
    expect(
      plans.map(
        (plan) =>
          findFuelPlanProblems(
            convertProfile(twin, kgMm),
            convertFuelPlan(plan, lbIn, kgMm),
          ).length,
      ),
    ).toEqual([1, 1]);
  });

  it("converts maximum payload options with a loading's fuel plan", () => {
    const options: MaximumPayloadOptions = {
      installedEquipmentIds: [],
      fuelPlan: findLoadingFuelPlan(twin, {
        ...fig66,
        ballastFuel: [{ tankId: 'main', weight: 40 }],
      }),
      category: 'normal',
    };
    const converted = convertMaximumPayloadOptions(options, lbIn, kgMm);

    expect(converted.fuelPlan).toEqual({
      rampFuel: 480 * lb,
      startAndTaxiFuel: 24 * lb,
      takeoffFuel: 456 * lb,
      tripFuel: 210 * lb,
      reserveFuel: 246 * lb,
      ballastFuel: 40 * lb,
    });
    expect(maximumPayloadOptionsSchema.parse(converted)).toEqual(converted);
    expect(findMaximumPayload(twin, options).payload).toBe(755);
    expect(
      findMaximumPayload(convertProfile(twin, kgMm), converted).payload,
    ).toBeCloseTo(755 * lb, 9);
  });

  it('finds the converted maximum payload on the converted profile', () => {
    const options = {
      installedEquipmentIds: [],
      fuelPlan: { startAndTaxiFuel: 24, takeoffFuel: 456, tripFuel: 210 },
      category: 'normal',
    };
    expect(findMaximumPayload(twin, options).payload).toBe(795);
    expect(
      findMaximumPayload(
        convertProfile(twin, kgMm),
        convertMaximumPayloadOptions(options, lbIn, kgMm),
      ).payload,
    ).toBeCloseTo(795 * lb, 9);
  });
});
