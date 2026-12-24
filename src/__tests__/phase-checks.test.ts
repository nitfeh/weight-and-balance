import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
  type LoadingPhase,
  type LoadingPhases,
  type MaxLandingWeightLine,
  checkLoadingPhases,
  findLoadingPhases,
  findMaxLandingWeightOnLine,
  isMaxWeightChecked,
} from '@/weight-and-balance.js';

describe('checkLoadingPhases', () => {
  // FAA-H-8083-1B, Fig. 5-1 (p. 5-2): two 46 gal tanks at +46.6 with 88 gal
  // usable, so 276 lb each with 12 lb unusable at 6 lb/gal. Maximum weight is
  // 3,100 lb for takeoff and 2,950 lb for landing; the ramp limit is ours.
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

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3). The text finds it "properly loaded for
  // takeoff, but 77 pounds overweight for landing" (p. 5-2), so no fuel is
  // used here.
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
    fuelBurned: 0,
  };

  describe('FAA Fig. 5-3', () => {
    const phases = findLoadingPhases(fig51, fig53);
    const checks = checkLoadingPhases(fig51, phases);

    it('finds the loading of the figure', () => {
      expect(phases.takeoff.weight).toBe(3027);
      expect(phases.takeoff.moment).toBeCloseTo(131806.2, 8);
    });

    it('is within limits for takeoff', () => {
      expect(checks.takeoff).toMatchObject({
        maxWeight: 3100,
        weightMargin: 73,
        isWithinMaxWeight: true,
        envelopes: [{ category: 'normal', status: 'within', weightMargin: 73 }],
      });
    });

    it('is 77 lb over the maximum landing weight', () => {
      expect(checks.landing.isWithinMaxWeight).toBe(false);
      expect(checks.landing.maxWeight).toBe(2950);
      expect(phases.landing.weight - checks.landing.maxWeight).toBe(77);
      expect(checks.landing.weightMargin).toBe(-77);
    });

    // Worked from the figure: the forward limit at 3,027 lb is
    // 33.0 + 7.9 × 777 / 850 = +40.22, and the aft limit is +46.0.
    it('gives the takeoff CG margins to each limit', () => {
      const margins = checks.takeoff.envelopes[0]?.cgMargins;
      expect(margins?.forward).toBeCloseTo(3.32, 2);
      expect(margins?.aft).toBeCloseTo(2.46, 2);
    });

    it('checks zero fuel against maximum takeoff weight when there is no zero-fuel limit', () => {
      expect(checks.zeroFuel.maxWeight).toBe(3100);
      expect(checks.zeroFuel.isWithinMaxWeight).toBe(true);
      expect(checks.zeroFuel.envelopes).toMatchObject([
        { category: 'normal', status: 'within' },
      ]);
    });
  });

  // Hand-worked: 2,000 lb at +41, with 100 lb of fuel in a tank at +10. The
  // ramp CG is 83,000 / 2,100 = +39.52, forward of the +40 limit. Start and
  // taxi takes 60 lb, so takeoff is 82,400 / 2,040 = +40.39.
  describe('ramp CG out of limits while takeoff CG is within', () => {
    const noseTank: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2000,
      basicEmptyArm: 41,
      maxRampWeight: 2500,
      maxTakeoffWeight: 2500,
      maxLandingWeight: 2500,
      stations: [],
      fuelTanks: [{ id: 'nose', arm: 10, capacity: 100, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1500, arm: 40 },
            { weight: 2500, arm: 40 },
          ],
          aftLimits: [
            { weight: 1500, arm: 46 },
            { weight: 2500, arm: 46 },
          ],
        },
      ],
    };
    const checks = checkLoadingPhases(
      noseTank,
      findLoadingPhases(noseTank, {
        installedEquipmentIds: [],
        loads: [],
        fuelLoads: [{ tankId: 'nose', weight: 100, basis: 'usable' }],
        startAndTaxiFuel: 60,
        fuelBurned: 40,
      }),
    );

    it('finds the ramp CG forward of the limit', () => {
      expect(checks.ramp.envelopes).toMatchObject([
        { category: 'normal', status: 'forwardOfLimit' },
      ]);
      expect(checks.ramp.envelopes[0]?.cgMargins?.forward).toBeCloseTo(
        83000 / 2100 - 40,
        10,
      );
      expect(checks.takeoff.envelopes[0]?.cgMargins?.forward).toBeCloseTo(
        82400 / 2040 - 40,
        10,
      );
    });

    it('finds every other phase within', () => {
      for (const phase of [checks.zeroFuel, checks.takeoff, checks.landing]) {
        expect(phase.envelopes).toMatchObject([
          { category: 'normal', status: 'within' },
        ]);
      }
    });
  });

  // Hand-worked: everything at +45, an envelope topping out at 2,550 lb, a
  // 2,558 lb ramp limit, and a utility envelope topping out at 2,200 lb.
  describe('ramp above the envelope', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2450,
      basicEmptyArm: 45,
      maxRampWeight: 2558,
      maxTakeoffWeight: 2550,
      maxLandingWeight: 2550,
      maxZeroFuelWeight: 2450,
      stations: [],
      fuelTanks: [{ id: 'main', arm: 45, capacity: 200, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1950, arm: 35 },
            { weight: 2550, arm: 41 },
          ],
          aftLimits: [
            { weight: 1950, arm: 47.3 },
            { weight: 2550, arm: 47.3 },
          ],
        },
        {
          category: 'utility',
          forwardLimits: [
            { weight: 1950, arm: 35 },
            { weight: 2200, arm: 37.5 },
          ],
          aftLimits: [
            { weight: 1950, arm: 46 },
            { weight: 2200, arm: 46 },
          ],
        },
      ],
    };
    const loading = (fuel: number): Loading => ({
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [{ tankId: 'main', weight: fuel, basis: 'usable' }],
      startAndTaxiFuel: 8,
      fuelBurned: 50,
    });
    const check = (fuel: number) =>
      checkLoadingPhases(profile, findLoadingPhases(profile, loading(fuel)));

    it('checks the ramp CG against the limits at the top weight', () => {
      const checks = check(108);
      expect(checks.ramp).toMatchObject({
        maxWeight: 2558,
        weightMargin: 0,
        isWithinMaxWeight: true,
        envelopes: [
          { category: 'normal', status: 'within' },
          { category: 'utility', status: 'within' },
        ],
      });
    });

    it('gives the ramp CG margins at the top weight and no weight margin to an envelope', () => {
      const [normal, utility] = check(108).ramp.envelopes;
      expect(normal?.cgMargins?.forward).toBe(4);
      expect(normal?.cgMargins?.aft).toBeCloseTo(2.3, 10);
      expect(utility).toEqual({
        category: 'utility',
        status: 'within',
        cgMargins: { forward: 7.5, aft: 1 },
      });
      expect(normal).not.toHaveProperty('weightMargin');
    });

    it('finds a weight equal to each maximum within it', () => {
      const checks = check(108);
      expect(checks.zeroFuel.isWithinMaxWeight).toBe(true);
      expect(checks.ramp.isWithinMaxWeight).toBe(true);
      expect(checks.takeoff.isWithinMaxWeight).toBe(true);
      expect(checks.landing.isWithinMaxWeight).toBe(true);
      expect(checks.takeoff.envelopes[0]).toMatchObject({
        category: 'normal',
        status: 'within',
        weightMargin: 0,
      });
      expect(checks.zeroFuel.weightMargin).toBe(0);
      expect(checks.takeoff.weightMargin).toBe(0);
    });

    it('leaves the weight above the top to the weight limits', () => {
      const checks = check(109);
      expect(checks.ramp.isWithinMaxWeight).toBe(false);
      expect(checks.ramp.envelopes[0]?.status).toBe('within');
      expect(checks.takeoff.isWithinMaxWeight).toBe(false);
      expect(checks.takeoff.weightMargin).toBe(-1);
      expect(checks.takeoff.envelopes[0]).toEqual({
        category: 'normal',
        status: 'aboveEnvelope',
        weightMargin: -1,
      });
      expect(checks.ramp.weightMargin).toBe(-1);
    });

    it('finds takeoff above a lower utility envelope', () => {
      const checks = check(108);
      expect(checks.takeoff.envelopes).toMatchObject([
        { category: 'normal', status: 'within' },
        { category: 'utility', status: 'aboveEnvelope' },
      ]);
      expect(checks.takeoff.envelopes[1]).toEqual({
        category: 'utility',
        status: 'aboveEnvelope',
        weightMargin: -350,
      });
    });

    it('still finds a ramp CG outside the limits at the top weight', () => {
      const checks = checkLoadingPhases(
        { ...profile, basicEmptyArm: 40.5 },
        findLoadingPhases({ ...profile, basicEmptyArm: 40.5 }, loading(108)),
      );
      expect(checks.ramp.envelopes[0]?.status).toBe('forwardOfLimit');
    });

    it('checks zero fuel against the zero-fuel limit', () => {
      const checks = checkLoadingPhases(
        { ...profile, maxZeroFuelWeight: 2449 },
        findLoadingPhases(profile, loading(108)),
      );
      expect(checks.zeroFuel).toMatchObject({
        maxWeight: 2449,
        isWithinMaxWeight: false,
      });
    });
  });
});

// MD 500 RFM CSP-HE/HS-1, Table 6-1 (p. 6-1) and Fig. 6-1 (p. 6-2). The CG
// envelope is ours, at the table's widest, 97 to 106 in, so only lateral
// limits break.
const md500: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1138,
  basicEmptyArm: 125965 / 1138,
  basicEmptyLateralArm: -0.5,
  maxRampWeight: 2550,
  maxTakeoffWeight: 2550,
  maxLandingWeight: 2550,
  stations: [],
  fuelTanks: [],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 1000, arm: 97 },
        { weight: 2550, arm: 97 },
      ],
      aftLimits: [
        { weight: 1000, arm: 106 },
        { weight: 2550, arm: 106 },
      ],
    },
  ],
  lateralEnvelopes: [
    {
      category: 'normal',
      bands: [
        {
          maxWeight: 2000,
          leftLimits: [
            { arm: 104, lateralArm: -3 },
            { arm: 106, lateralArm: -1 },
          ],
          rightLimits: [
            { arm: 104, lateralArm: 5 },
            { arm: 106, lateralArm: 3 },
          ],
        },
        {
          maxWeight: 2200,
          leftLimits: [
            { arm: 104, lateralArm: -3 },
            { arm: 105, lateralArm: -1 },
          ],
          rightLimits: [
            { arm: 104, lateralArm: 4 },
            { arm: 105, lateralArm: 3 },
          ],
        },
        {
          maxWeight: 2400,
          leftLimits: [{ arm: 104, lateralArm: -3 }],
          rightLimits: [{ arm: 104, lateralArm: 3 }],
        },
        {
          maxWeight: 2550,
          leftLimits: [{ arm: 104, lateralArm: -3 }],
          rightLimits: [{ arm: 104, lateralArm: 3 }],
        },
      ],
    },
  ],
};

const lateralPhase = (
  weight: number,
  arm: number,
  lateralArm: number,
): LoadingPhase => ({
  weight,
  moment: weight * arm,
  arm,
  lateralMoment: weight * lateralArm,
  lateralArm,
});

const everyPhaseAt = (
  weight: number,
  arm: number,
  lateralArm: number,
): LoadingPhases => {
  const at = lateralPhase(weight, arm, lateralArm);
  return { zeroFuel: at, ramp: at, takeoff: at, landing: at };
};

describe('checkLoadingPhases: lateral envelopes', () => {
  it('checks each phase against every lateral envelope', () => {
    const { takeoff } = checkLoadingPhases(
      md500,
      everyPhaseAt(2100, 104.5, -2.5),
    );
    expect(takeoff.lateralEnvelopes).toEqual([
      {
        category: 'normal',
        status: 'leftOfLimit',
        weightMargin: 450,
        lateralMargins: { left: -0.5, right: 6 },
      },
    ]);
  });

  it('checks a ramp above a lateral envelope at its top, with no weight margin', () => {
    const lowTop: AircraftProfile = {
      ...md500,
      lateralEnvelopes: md500.lateralEnvelopes?.map((envelope) =>
        'bands' in envelope
          ? { ...envelope, bands: envelope.bands.slice(0, 2) }
          : envelope,
      ),
    };
    const { ramp, takeoff } = checkLoadingPhases(
      lowTop,
      everyPhaseAt(2300, 104.5, -2.5),
    );
    expect(ramp.lateralEnvelopes).toEqual([
      {
        category: 'normal',
        status: 'leftOfLimit',
        lateralMargins: { left: -0.5, right: 6 },
      },
    ]);
    expect(takeoff.lateralEnvelopes?.[0]?.status).toBe('aboveEnvelope');
  });

  it('has no lateral checks without lateral envelopes', () => {
    const { lateralEnvelopes: _, ...withoutLateral } = md500;
    const { takeoff } = checkLoadingPhases(
      withoutLateral,
      everyPhaseAt(2100, 104.5, -2.5),
    );
    expect(takeoff).not.toHaveProperty('lateralEnvelopes');
  });

  it('treats an empty list of lateral envelopes as none', () => {
    const { lateralEnvelopes: _, ...withoutLateral } = md500;
    const at: LoadingPhase = { weight: 2100, moment: 2100 * 104, arm: 104 };
    const phases: LoadingPhases = {
      zeroFuel: at,
      ramp: at,
      takeoff: at,
      landing: at,
    };
    const checks = checkLoadingPhases(
      { ...withoutLateral, lateralEnvelopes: [] },
      phases,
    );
    expect(checks).toEqual(checkLoadingPhases(withoutLateral, phases));
    expect(checks.takeoff).not.toHaveProperty('lateralEnvelopes');
  });

  it('throws for a phase with no lateral CG', () => {
    const at: LoadingPhase = { weight: 2100, moment: 2100 * 104, arm: 104 };
    expect(() =>
      checkLoadingPhases(md500, {
        zeroFuel: at,
        ramp: at,
        takeoff: at,
        landing: at,
      }),
    ).toThrow(RangeError);
  });
});

describe('checkLoadingPhases: phases that are not numbers', () => {
  // A caller's own phases, each of which an envelope would otherwise find
  // within, since every comparison with NaN is false.
  const phases = everyPhaseAt(2100, 104, 0);
  const at = lateralPhase(2100, 104, 0);
  it.each<[string, LoadingPhases]>([
    [
      'a NaN takeoff CG arm',
      { ...phases, takeoff: { ...at, arm: Number.NaN } },
    ],
    [
      'an infinite landing CG arm',
      { ...phases, landing: { ...at, arm: Number.POSITIVE_INFINITY } },
    ],
    ['a NaN ramp weight', { ...phases, ramp: { ...at, weight: Number.NaN } }],
    [
      'a negative zero fuel weight',
      { ...phases, zeroFuel: { ...at, weight: -100 } },
    ],
    [
      'a NaN takeoff lateral CG arm',
      { ...phases, takeoff: { ...at, lateralArm: Number.NaN } },
    ],
    [
      'a NaN alternate landing CG arm',
      { ...phases, alternateLandings: [{ ...at, arm: Number.NaN }] },
    ],
  ])('throws a RangeError for %s', (_, bad) => {
    expect(() => checkLoadingPhases(md500, bad)).toThrow(RangeError);
  });

  it('checks the same phases when they are numbers', () => {
    expect(() => checkLoadingPhases(md500, phases)).not.toThrow();
  });
});

describe('checkLoadingPhases: external loads', () => {
  // The cargo hook kit (MD 500 RFM, sec. 9-5, p. 9-6): 3,000 lb in all, and
  // the limits for 2,550 lb above it.
  const md500WithHook: AircraftProfile = {
    ...md500,
    maxExternalLoadGrossWeight: 3000,
    stations: [
      {
        type: 'cargoHook',
        id: 'hook',
        arm: 99.3,
        lateralArm: 0,
        maxWeight: 1800,
      },
    ],
  };
  const withHookLoad = (
    phase: LoadingPhase,
    externalLoadWeight: number,
  ): LoadingPhase => ({ ...phase, externalLoadWeight });
  const everyPhaseWithHookLoad = (
    externalLoadWeight: number,
  ): LoadingPhases => {
    const at = withHookLoad(lateralPhase(2700, 104.5, 3.2), externalLoadWeight);
    return { zeroFuel: at, ramp: at, takeoff: at, landing: at };
  };

  it('checks every phase above the envelope top against the limits there', () => {
    const { zeroFuel } = checkLoadingPhases(
      md500WithHook,
      everyPhaseWithHookLoad(300),
    );

    expect(zeroFuel.maxWeight).toBe(2550);
    expect(zeroFuel.weightMargin).toBe(150);
    expect(zeroFuel).not.toHaveProperty('externalLoad');
    expect(zeroFuel.envelopes).toEqual([
      {
        category: 'normal',
        status: 'within',
        cgMargins: { forward: 7.5, aft: 1.5 },
      },
    ]);
    const [lateral] = zeroFuel.lateralEnvelopes ?? [];
    expect(lateral?.status).toBe('rightOfLimit');
    expect(lateral).not.toHaveProperty('weightMargin');
    expect(lateral?.lateralMargins?.right).toBeCloseTo(-0.2, 10);
  });

  it('checks takeoff and landing against the external-load gross weight', () => {
    const { ramp, takeoff, landing } = checkLoadingPhases(
      md500WithHook,
      everyPhaseWithHookLoad(300),
    );

    const externalLoad = {
      weight: 300,
      maxGrossWeight: 3000,
      grossWeightMargin: 300,
      isWithinMaxGrossWeight: true,
    };
    expect(takeoff.externalLoad).toEqual(externalLoad);
    expect(landing.externalLoad).toEqual(externalLoad);
    expect(ramp).not.toHaveProperty('externalLoad');
  });

  it('checks a phase with no external load above the top as before', () => {
    const { zeroFuel, takeoff } = checkLoadingPhases(
      md500WithHook,
      everyPhaseWithHookLoad(0),
    );

    expect(zeroFuel.weightMargin).toBe(-150);
    expect(zeroFuel.envelopes[0]?.status).toBe('aboveEnvelope');
    expect(takeoff.lateralEnvelopes?.[0]?.status).toBe('aboveEnvelope');
    expect(takeoff).not.toHaveProperty('externalLoad');
  });
});

describe('isMaxWeightChecked', () => {
  it('checks zero fuel only with a maximum zero-fuel weight', () => {
    const phases = ['zeroFuel', 'ramp', 'takeoff', 'landing'] as const;
    const { maxZeroFuelWeight: _, ...withoutZeroFuel } = md500;

    expect(
      phases.map((phase) =>
        isMaxWeightChecked({ ...md500, maxZeroFuelWeight: 2400 }, phase),
      ),
    ).toEqual([true, true, true, true]);
    expect(
      phases.map((phase) => isMaxWeightChecked(withoutZeroFuel, phase)),
    ).toEqual([false, true, true, true]);
  });
});

describe('checkLoadingPhases: aerodromes and destination alternates', () => {
  // Ours: one envelope from +40 to +43.2 between 1,500 and 2,600 lb, the
  // maximum weight at every phase. Phases as a 2,300 lb ramp that lands at
  // 2,210 lb, then at an alternate 50 lb of fuel on at +20, and another 15 lb.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1800,
    basicEmptyArm: 43,
    maxRampWeight: 2600,
    maxTakeoffWeight: 2600,
    maxLandingWeight: 2600,
    stations: [],
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1500, arm: 40 },
          { weight: 2600, arm: 40 },
        ],
        aftLimits: [
          { weight: 1500, arm: 43.2 },
          { weight: 2600, arm: 43.2 },
        ],
      },
    ],
  };
  const at = (weight: number, moment: number): LoadingPhase => ({
    weight,
    moment,
    arm: moment / weight,
  });
  const phases: LoadingPhases = {
    zeroFuel: at(2000, 84800),
    ramp: at(2300, 96800),
    takeoff: at(2290, 96600),
    landing: at(2210, 95000),
    alternateLandings: [at(2160, 94000), at(2195, 94700)],
  };

  it("checks takeoff and landing against the aerodrome's maximum weight", () => {
    const checks = checkLoadingPhases(profile, {
      ...phases,
      aerodromeMaxWeights: { takeoff: 2280, landing: 2200 },
    });
    expect(checks.takeoff.aerodrome).toEqual({
      maxWeight: 2280,
      weightMargin: -10,
      isWithinMaxWeight: false,
    });
    expect(checks.landing.aerodrome).toEqual({
      maxWeight: 2200,
      weightMargin: -10,
      isWithinMaxWeight: false,
    });
    expect(checks.takeoff.maxWeight).toBe(2600);
    expect(checks.zeroFuel).not.toHaveProperty('aerodrome');
    expect(checks.ramp).not.toHaveProperty('aerodrome');
  });

  it('counts a weight equal to the maximum as within', () => {
    expect(
      checkLoadingPhases(profile, {
        ...phases,
        aerodromeMaxWeights: { landing: 2210 },
      }).landing.aerodrome,
    ).toEqual({ maxWeight: 2210, weightMargin: 0, isWithinMaxWeight: true });
  });

  it("checks each alternate's CG and its aerodrome's maximum weight, with no other weight limit", () => {
    const { alternateLandings } = checkLoadingPhases(profile, {
      ...phases,
      aerodromeMaxWeights: { alternateLandings: [undefined, 2150] },
    });
    expect(alternateLandings).toEqual([
      {
        envelopes: [
          {
            category: 'normal',
            status: 'aftOfLimit',
            cgMargins: { forward: 94000 / 2160 - 40, aft: 43.2 - 94000 / 2160 },
          },
        ],
      },
      {
        aerodrome: {
          maxWeight: 2150,
          weightMargin: -45,
          isWithinMaxWeight: false,
        },
        envelopes: [
          {
            category: 'normal',
            status: 'within',
            cgMargins: { forward: 94700 / 2195 - 40, aft: 43.2 - 94700 / 2195 },
          },
        ],
      },
    ]);
  });

  it('leaves the checks as they are with no alternates or maximum weights', () => {
    const { alternateLandings: _, ...withoutAlternates } = phases;
    const checks = checkLoadingPhases(profile, withoutAlternates);
    expect(checks).not.toHaveProperty('alternateLandings');
    expect(checks.landing).not.toHaveProperty('aerodrome');
  });

  it('checks the whole weight with an external load', () => {
    // 2,700 lb in all with 300 lb on the hook: 2,400 lb on the landing gear.
    const hooked = { ...lateralPhase(2700, 104.5, 0), externalLoadWeight: 300 };
    const { landing } = checkLoadingPhases(
      { ...md500, maxExternalLoadGrossWeight: 3000 },
      {
        zeroFuel: hooked,
        ramp: hooked,
        takeoff: hooked,
        landing: hooked,
        aerodromeMaxWeights: { landing: 2650 },
      },
    );
    expect(landing.weightMargin).toBe(150);
    expect(landing.aerodrome).toEqual({
      maxWeight: 2650,
      weightMargin: -50,
      isWithinMaxWeight: false,
    });
  });

  it('checks lateral envelopes at an alternate', () => {
    const { alternateLandings } = checkLoadingPhases(md500, {
      ...everyPhaseAt(2300, 104, 0),
      alternateLandings: [lateralPhase(2300, 104, 3.5)],
    });
    expect(alternateLandings?.[0]?.lateralEnvelopes).toEqual([
      {
        category: 'normal',
        status: 'rightOfLimit',
        lateralMargins: { left: 6.5, right: -0.5 },
      },
    ]);
  });
});

describe('checkLoadingPhases: maximum landing weight line', () => {
  // Note 6 of TCDS A00009CH, excerpted in FAA-H-8083-1B, Fig. 2-15
  // (p. 2-10): the maximum landing weight runs from 3,210 lb at 141.4 in to
  // 3,400 lb at 142.7 in. From the SR20 excerpt (p. 2-9): seats at 143.5 and
  // 180 in, 130 lb of baggage at 208 in, fuel at 154.9 in. Ours: the empty
  // weight, the other maximums, the tank capacities, an aft tank at 175 in,
  // and an envelope that reaches 3,400 lb.
  const line: MaxLandingWeightLine = [
    { arm: 141.4, weight: 3210 },
    { arm: 142.7, weight: 3400 },
  ];
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 2400,
    basicEmptyArm: 139,
    maxRampWeight: 3400,
    maxTakeoffWeight: 3400,
    maxLandingWeight: 3400,
    maxLandingWeightLine: line,
    stations: [
      { type: 'seatRow', id: 'front', arm: 143.5, seats: 2 },
      { type: 'seatRow', id: 'rear', arm: 180, seats: 2 },
      { type: 'cargo', id: 'baggage', arm: 208, maxWeight: 130 },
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
  // taxi and 60 lb en route. It lands at 3,300 lb at 141.85 in, under the
  // 3,400 lb maximum but over the line's 3,275.9 lb there.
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
  const phase = (weight: number, arm: number): LoadingPhase => ({
    weight,
    moment: weight * arm,
    arm,
  });
  const landingAt = (landing: LoadingPhase): LoadingPhases => ({
    zeroFuel: phase(2830, 139.7),
    ramp: phase(3100, 142),
    takeoff: phase(3100, 142),
    landing,
  });

  it('checks the landing against the line at its CG', () => {
    const phases = findLoadingPhases(profile, loading);
    const { landing } = checkLoadingPhases(profile, phases);
    const maxWeight = findMaxLandingWeightOnLine(line, phases.landing.arm);

    expect(phases.landing.weight).toBe(3300);
    expect(maxWeight).toBeCloseTo(3275.902, 3);
    expect(landing.maxLandingWeightLines).toEqual([
      {
        envelopeIndex: 0,
        category: 'normal',
        maxWeight,
        weightMargin: maxWeight - 3300,
        isWithinMaxWeight: false,
      },
    ]);
    expect(landing.weightMargin).toBe(100);
  });

  it('checks only the landing', () => {
    const checks = checkLoadingPhases(
      profile,
      findLoadingPhases(profile, loading),
    );

    expect(checks.zeroFuel).not.toHaveProperty('maxLandingWeightLines');
    expect(checks.ramp).not.toHaveProperty('maxLandingWeightLines');
    expect(checks.takeoff).not.toHaveProperty('maxLandingWeightLines');
  });

  it('has no line checks on a profile without a line', () => {
    const { maxLandingWeightLine: _, ...withoutLine } = profile;
    const { landing } = checkLoadingPhases(
      withoutLine,
      findLoadingPhases(withoutLine, loading),
    );

    expect(landing).not.toHaveProperty('maxLandingWeightLines');
  });

  it('holds the line flat forward of its first point and aft of its last', () => {
    expect(
      checkLoadingPhases(profile, landingAt(phase(3200, 141))).landing
        .maxLandingWeightLines?.[0]?.maxWeight,
    ).toBe(3210);
    expect(
      checkLoadingPhases(profile, landingAt(phase(3200, 143))).landing
        .maxLandingWeightLines?.[0]?.maxWeight,
    ).toBe(3400);
  });

  it('takes the least of the line over the CG range a curtailment leaves', () => {
    // Ours: a forward moment of 3,300 in-lb takes 1 in off forward at
    // 3,300 lb, so a CG at 142.7 in could be at 141.7 in, where the line
    // allows 3,253.8 lb.
    const curtailed: AircraftProfile = {
      ...profile,
      cgEnvelopes: profile.cgEnvelopes.map((envelope) => ({
        ...envelope,
        curtailment: { forwardMoment: 3300, aftMoment: 0 },
      })),
    };
    const { landing } = checkLoadingPhases(
      curtailed,
      landingAt({ weight: 3300, moment: 470910, arm: 470910 / 3300 }),
    );
    const maxWeight = findMaxLandingWeightOnLine(line, 470910 / 3300 - 1);

    expect(maxWeight).toBeCloseTo(3253.846, 3);
    expect(landing.maxLandingWeightLines).toEqual([
      {
        envelopeIndex: 0,
        category: 'normal',
        maxWeight,
        uncurtailedMaxWeight: 3400,
        weightMargin: maxWeight - 3300,
        isWithinMaxWeight: false,
      },
    ]);
    expect(landing.envelopes[0]?.status).toBe('within');
  });

  it('checks each envelope with its own curtailment', () => {
    const twoEnvelopes: AircraftProfile = {
      ...profile,
      cgEnvelopes: [
        ...profile.cgEnvelopes,
        ...profile.cgEnvelopes.map((envelope) => ({
          ...envelope,
          category: 'utility',
          curtailment: { forwardMoment: 0, aftMoment: 3300 },
        })),
      ],
    };
    const { landing } = checkLoadingPhases(
      twoEnvelopes,
      landingAt(phase(3300, 142)),
    );
    const atCg = findMaxLandingWeightOnLine(line, 142);

    expect(landing.maxLandingWeightLines).toEqual([
      {
        envelopeIndex: 0,
        category: 'normal',
        maxWeight: atCg,
        weightMargin: atCg - 3300,
        isWithinMaxWeight: false,
      },
      {
        envelopeIndex: 1,
        category: 'utility',
        maxWeight: atCg,
        uncurtailedMaxWeight: atCg,
        weightMargin: atCg - 3300,
        isWithinMaxWeight: false,
      },
    ]);
  });

  it('is within on the line itself', () => {
    const { landing } = checkLoadingPhases(
      profile,
      landingAt(phase(3210, 141.4)),
    );

    expect(landing.maxLandingWeightLines?.[0]).toMatchObject({
      maxWeight: 3210,
      weightMargin: 0,
      isWithinMaxWeight: true,
    });
  });

  it('checks the whole weight with an external load', () => {
    // Ours: a cargo hook at 142 in and a 3,600 lb maximum with a hook load.
    const withHook: AircraftProfile = {
      ...profile,
      maxExternalLoadGrossWeight: 3600,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 142, maxWeight: 300 },
      ],
    };
    const { landing } = checkLoadingPhases(
      withHook,
      landingAt({ ...phase(3350, 142), externalLoadWeight: 100 }),
    );
    const maxWeight = findMaxLandingWeightOnLine(line, 142);

    expect(landing.weightMargin).toBe(150);
    expect(landing.maxLandingWeightLines?.[0]?.weightMargin).toBe(
      maxWeight - 3350,
    );
  });

  it('checks the landing gear down', () => {
    const withGear: AircraftProfile = {
      ...profile,
      gearRetractionMomentChange: -330,
    };
    const phases = findLoadingPhases(withGear, loading);
    const { landing } = checkLoadingPhases(withGear, phases);

    expect(landing.maxLandingWeightLines?.[0]?.maxWeight).toBe(
      findMaxLandingWeightOnLine(line, phases.landing.arm),
    );
  });

  it('checks each destination alternate against the line', () => {
    // Ours: the trip and taxi fuel from the main tank, then the aft tank's
    // 40 lb to the alternate. The destination lands at 3,294 lb at 142.04 in,
    // within the line; the alternate at 3,254 lb at 141.63 in, over it.
    const toAlternate: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 220 },
        { stationId: 'front', kind: 'person', weight: 220 },
      ],
      fuelLoads: [
        { tankId: 'main', weight: 480, basis: 'usable' },
        { tankId: 'aft', weight: 40, basis: 'usable' },
      ],
      startAndTaxiFuel: 6,
      fuelBurned: 60,
      burnSequence: [
        { tankIds: ['main'], weight: 66 },
        { tankIds: ['aft'] },
        { tankIds: ['main'] },
      ],
      alternates: [{ alternateFuel: 40 }],
    };
    const phases = findLoadingPhases(profile, toAlternate);
    const checks = checkLoadingPhases(profile, phases);
    const alternate = phases.alternateLandings?.[0];
    const maxWeight =
      alternate && findMaxLandingWeightOnLine(line, alternate.arm);

    expect(checks.landing.maxLandingWeightLines?.[0]?.isWithinMaxWeight).toBe(
      true,
    );
    expect(alternate?.weight).toBe(3254);
    expect(checks.alternateLandings?.[0]?.maxLandingWeightLines).toEqual([
      {
        envelopeIndex: 0,
        category: 'normal',
        maxWeight,
        weightMargin: (maxWeight ?? 0) - 3254,
        isWithinMaxWeight: false,
      },
    ]);
  });
});

describe('checkLoadingPhases with a minimum weight', () => {
  // Robinson R22 Beta II POH: weight limits p. 2-3 (minimum gross weight
  // 920 lb), CG limits read from the chart on p. 2-5, arms p. 6-4 and the
  // sample loading p. 6-6. Tank capacities are usable fuel, with unusable
  // fuel in basic empty weight (ours); lateral data left out.
  const r22: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 880,
    basicEmptyArm: 104.0,
    maxRampWeight: 1370,
    maxTakeoffWeight: 1370,
    maxLandingWeight: 1370,
    minWeight: 920,
    stations: [
      { type: 'seat', id: 'right-seat', arm: 78.0, maxWeight: 240 },
      { type: 'seat', id: 'left-seat', arm: 78.0, maxWeight: 240 },
      { type: 'cargo', id: 'accessory-mount', arm: 53.0 },
    ],
    fuelTanks: [
      { id: 'main', arm: 108.6, capacity: 101.4, unusableFuel: 0 },
      { id: 'aux', arm: 103.8, capacity: 56.4, unusableFuel: 0 },
    ],
    optionalEquipment: [
      { id: 'right-door', weight: 5.2, arm: 77.5, inBasicEmptyWeight: true },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 920, arm: 95.5 },
          { weight: 1275, arm: 95.5 },
          { weight: 1370, arm: 96.5 },
        ],
        aftLimits: [
          { weight: 920, arm: 102.0 },
          { weight: 1175, arm: 102.0 },
          { weight: 1370, arm: 100.0 },
        ],
      },
    ],
  };
  // p. 6-6: right door removed, pilot 170, passenger 160, accessory mount 5,
  // main fuel 101.4 and aux fuel 56.4.
  const r22Sample: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'right-seat', kind: 'person', weight: 170 },
      { stationId: 'left-seat', kind: 'person', weight: 160 },
      { stationId: 'accessory-mount', kind: 'object', weight: 5 },
    ],
    fuelLoads: [
      { tankId: 'main', weight: 101.4, basis: 'usable' },
      { tankId: 'aux', weight: 56.4, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  };
  it('checks the R22 sample’s zero fuel weight against the 920 lb minimum (POH pp. 2-3, 6-6)', () => {
    const phases = findLoadingPhases(r22, r22Sample);
    const checks = checkLoadingPhases(r22, phases);

    expect(phases.zeroFuel.weight).toBe(1209.8);
    expect(phases.zeroFuel.moment).toBe(117122);
    expect(phases.takeoff.weight).toBe(1367.6);
    expect(phases.takeoff.moment).toBe(133988.36);
    expect(checks.zeroFuel.minWeight).toEqual({
      minWeight: 920,
      weight: 1209.8,
      weightMargin: 289.79999999999995,
      isWithinMinWeight: true,
    });
    expect(checks.ramp.minWeight).toBeUndefined();
    expect(checks.takeoff.minWeight).toBeUndefined();
    expect(checks.landing.minWeight).toBeUndefined();
  });

  it('gives no minimum weight check on a profile without one', () => {
    const { minWeight: _minWeight, ...withoutMinimum } = r22;
    const checks = checkLoadingPhases(
      withoutMinimum,
      findLoadingPhases(withoutMinimum, r22Sample),
    );

    expect('minWeight' in checks.zeroFuel).toBe(false);
  });

  // Ours: a released external load leaves the aircraft at its weight less
  // the hook loads, so that is what the minimum is checked against.
  it('leaves the hook loads out of the weight checked against the minimum', () => {
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1000,
      basicEmptyArm: 100,
      maxRampWeight: 2000,
      maxTakeoffWeight: 2000,
      maxLandingWeight: 2000,
      minWeight: 1200,
      stations: [
        { type: 'seat', id: 'pilot', arm: 100 },
        { type: 'cargo', id: 'hold', arm: 100, maxWeight: 500 },
        { type: 'cargoHook', id: 'hook', arm: 100, maxWeight: 500 },
      ],
      fuelTanks: [{ id: 'main', arm: 100, capacity: 200, unusableFuel: 0 }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 1000, arm: 90 },
            { weight: 2000, arm: 90 },
          ],
          aftLimits: [
            { weight: 1000, arm: 105 },
            { weight: 2000, arm: 105 },
          ],
        },
      ],
    };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'pilot', kind: 'person', weight: 150 },
        { stationId: 'hook', kind: 'object', weight: 100 },
      ],
      fuelLoads: [{ tankId: 'main', weight: 100, basis: 'usable' }],
      startAndTaxiFuel: 0,
      fuelBurned: 50,
    };
    const phases = findLoadingPhases(profile, loading);

    expect(phases.zeroFuel.weight).toBe(1250);
    expect(checkLoadingPhases(profile, phases).zeroFuel.minWeight).toEqual({
      minWeight: 1200,
      weight: 1150,
      weightMargin: -50,
      isWithinMinWeight: false,
    });

    const withHold: Loading = {
      ...loading,
      loads: [
        ...loading.loads,
        { stationId: 'hold', kind: 'object', weight: 50 },
      ],
    };
    expect(
      checkLoadingPhases(profile, findLoadingPhases(profile, withHold)).zeroFuel
        .minWeight,
    ).toEqual({
      minWeight: 1200,
      weight: 1200,
      weightMargin: 0,
      isWithinMinWeight: true,
    });
  });
});

describe('checkLoadingPhases with no CG range', () => {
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

  it('checks weights and no envelope', () => {
    const checks = checkLoadingPhases(
      trike,
      findLoadingPhases(trike, crewAndHourOfFuel),
    );
    expect(checks.ramp).toEqual({
      maxWeight: 450,
      weightMargin: 12,
      isWithinMaxWeight: true,
      envelopes: [],
    });
    expect(checks.landing.envelopes).toEqual([]);
  });

  it('throws on an aircraft that has a CG range', () => {
    expect(() =>
      checkLoadingPhases(
        airplane,
        findLoadingPhases(airplane, crewAndHourOfFuel),
      ),
    ).toThrow(noRange);
  });
});
