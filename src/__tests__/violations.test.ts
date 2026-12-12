import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
  type LoadingPhase,
  type LoadingPhases,
  findLoadingPhases,
  findViolations,
} from '@/weight-and-balance.js';

const findLoadingViolations = (profile: AircraftProfile, loading: Loading) =>
  findViolations(profile, findLoadingPhases(profile, loading), loading.loads);

describe('findViolations', () => {
  // FAA-H-8083-1B, Fig. 5-1 (p. 5-2): two 46 gal tanks at +46.6 with 88 gal
  // usable, so 276 lb each with 12 lb unusable at 6 lb/gal. Maximum weight is
  // 3,100 lb for takeoff and 2,950 lb for landing, and 160 lb of baggage
  // across areas A and B; the ramp limit is ours.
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
    combinedLimits: [
      { id: 'baggage', stationIds: ['baggage-a', 'baggage-b'], maxWeight: 160 },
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

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3), with no fuel used.
  const fig53 = (baggageA: number, baggageB: number): Loading => ({
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 120 },
      { stationId: 'front', kind: 'person', weight: 180 },
      { stationId: 'rear', kind: 'person', weight: 175 },
      { stationId: 'baggage-a', kind: 'object', weight: baggageA },
      { stationId: 'baggage-b', kind: 'object', weight: baggageB },
    ],
    fuelLoads: [
      { tankId: 'left', weight: 264, basis: 'usable' },
      { tankId: 'right', weight: 264, basis: 'usable' },
    ],
    startAndTaxiFuel: 0,
    fuelBurned: 0,
  });

  // The text finds Fig. 5-3 "properly loaded for takeoff, but 77 pounds
  // overweight for landing" (p. 5-2). Baggage A at its 100 lb maximum is
  // within it.
  it('finds FAA Fig. 5-3 77 lb over the maximum landing weight and nothing else', () => {
    expect(findLoadingViolations(fig51, fig53(100, 50))).toEqual([
      {
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'landing',
        limit: 2950,
        actual: 3027,
        excess: 77,
      },
    ]);
  });

  // Hand-worked: 10 lb more in each baggage area makes 3,047 lb.
  it('finds a station and a combined limit over their maximums, with no phase', () => {
    expect(findLoadingViolations(fig51, fig53(110, 60))).toEqual([
      {
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'landing',
        limit: 2950,
        actual: 3047,
        excess: 97,
      },
      {
        code: 'overStationMaxWeight',
        severity: 'error',
        stationId: 'baggage-a',
        limit: 100,
        actual: 110,
        excess: 10,
      },
      {
        code: 'overCombinedMaxWeight',
        severity: 'error',
        combinedLimitId: 'baggage',
        limit: 160,
        actual: 170,
        excess: 10,
      },
    ]);
  });

  it('finds a fixed weight above its station maximum', () => {
    const profile: AircraftProfile = {
      ...fig51,
      stations: [
        ...fig51.stations,
        {
          type: 'aircraftItem',
          id: 'kit',
          arm: 40,
          maxWeight: 20,
          fixedWeight: 25,
        },
      ],
    };
    expect(findLoadingViolations(profile, fig53(100, 50))).toContainEqual({
      code: 'overStationMaxWeight',
      severity: 'error',
      stationId: 'kit',
      limit: 20,
      actual: 25,
      excess: 5,
    });
  });

  // FAA-H-8083-1B, p. 7-8: at 1,876 lb "the CG is at +32.2, a distance of 0.8
  // inch out of limit" against +33. With no fuel every phase is the same, so
  // zero fuel and ramp warn and takeoff and landing are errors.
  it('finds FAA p. 7-8’s CG 0.8 in forward of the limit in every phase', () => {
    const profile: AircraftProfile = {
      ...fig51,
      basicEmptyWeight: 1876,
      basicEmptyArm: 32.2,
    };
    const violations = findLoadingViolations(profile, {
      installedEquipmentIds: [],
      loads: [],
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    expect(violations).toMatchObject([
      {
        code: 'forwardOfLimit',
        severity: 'warning',
        phase: 'zeroFuel',
        category: 'normal',
        limit: 33,
      },
      {
        code: 'forwardOfLimit',
        severity: 'warning',
        phase: 'ramp',
        category: 'normal',
        limit: 33,
      },
      {
        code: 'forwardOfLimit',
        severity: 'error',
        phase: 'takeoff',
        category: 'normal',
        limit: 33,
      },
      {
        code: 'forwardOfLimit',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        limit: 33,
      },
    ]);
    for (const violation of violations) {
      expect(violation.actual).toBeCloseTo(32.2, 10);
      expect(violation.excess).toBeCloseTo(0.8, 10);
    }
  });

  // Hand-worked: 2,000 lb at +41, with 100 lb of fuel in a tank at +10. The
  // ramp CG is 83,000 / 2,100 = +39.52, forward of the +40 limit. Start and
  // taxi takes 60 lb, so takeoff is 82,400 / 2,040 = +40.39.
  describe('CG by phase', () => {
    const noseTank: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 2000,
      basicEmptyArm: 41,
      maxRampWeight: 2500,
      maxTakeoffWeight: 2500,
      maxLandingWeight: 2500,
      stations: [{ type: 'cargo', id: 'tail', arm: 100 }],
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
    const loading = (fuel: number, tail: number): Loading => ({
      installedEquipmentIds: [],
      loads: [{ stationId: 'tail', kind: 'object', weight: tail }],
      fuelLoads: [{ tankId: 'nose', weight: fuel, basis: 'usable' }],
      startAndTaxiFuel: 60,
      fuelBurned: 40,
    });

    it('warns of a ramp CG out of limits while takeoff is within', () => {
      expect(findLoadingViolations(noseTank, loading(100, 0))).toEqual([
        {
          code: 'forwardOfLimit',
          severity: 'warning',
          phase: 'ramp',
          category: 'normal',
          limit: 40,
          actual: 83000 / 2100,
          excess: 40 - 83000 / 2100,
        },
      ]);
    });

    // Hand-worked: 100 lb at +100 puts zero fuel at 92,000 / 2,100 = +43.81.
    // The fuel brings ramp to 93,000 / 2,200 = +42.27 and takeoff to
    // 92,400 / 2,140 = +43.18; with all 100 lb used, landing is back at
    // +43.81. An aft limit of +43.5 leaves zero fuel and landing aft of it.
    it('warns at zero fuel and errs at landing for an aft CG', () => {
      const profile: AircraftProfile = {
        ...noseTank,
        cgEnvelopes: [
          {
            category: 'normal',
            forwardLimits: [{ weight: 2500, arm: 40 }],
            aftLimits: [{ weight: 2500, arm: 43.5 }],
          },
        ],
      };
      const zeroFuelArm = 92000 / 2100;
      const violations = findLoadingViolations(profile, loading(100, 100));

      expect(violations).toMatchObject([
        {
          code: 'aftOfLimit',
          severity: 'warning',
          phase: 'zeroFuel',
          limit: 43.5,
        },
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'landing',
          limit: 43.5,
        },
      ]);
      expect(violations[0]?.actual).toBe(zeroFuelArm);
      expect(violations[0]?.excess).toBe(zeroFuelArm - 43.5);
      expect(violations[1]?.actual).toBeCloseTo(zeroFuelArm, 10);
      expect(violations[1]?.excess).toBeCloseTo(zeroFuelArm - 43.5, 10);
    });
  });

  // Hand-worked: everything at +45, a normal envelope topping out at
  // 2,550 lb, a utility envelope topping out at 2,200 lb, a 2,558 lb ramp
  // limit and a 2,450 lb zero-fuel limit.
  describe('normal and utility envelopes', () => {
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

    // Zero fuel 2,450, ramp 2,559, takeoff 2,551, landing 2,501. The ramp CG
    // is checked at each envelope's top and is within both.
    it('lists every broken limit, in order, one pound over', () => {
      expect(findLoadingViolations(profile, loading(109))).toEqual([
        {
          code: 'aboveEnvelope',
          severity: 'warning',
          phase: 'zeroFuel',
          category: 'utility',
          limit: 2200,
          actual: 2450,
          excess: 250,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'ramp',
          limit: 2558,
          actual: 2559,
          excess: 1,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'takeoff',
          limit: 2550,
          actual: 2551,
          excess: 1,
        },
        {
          code: 'aboveEnvelope',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 2550,
          actual: 2551,
          excess: 1,
        },
        {
          code: 'aboveEnvelope',
          severity: 'error',
          phase: 'takeoff',
          category: 'utility',
          limit: 2200,
          actual: 2551,
          excess: 351,
        },
        {
          code: 'aboveEnvelope',
          severity: 'error',
          phase: 'landing',
          category: 'utility',
          limit: 2200,
          actual: 2501,
          excess: 301,
        },
      ]);
    });

    it('finds the zero-fuel weight over its maximum', () => {
      expect(
        findLoadingViolations(
          { ...profile, maxZeroFuelWeight: 2449 },
          loading(108),
        ),
      ).toContainEqual({
        code: 'overMaxWeight',
        severity: 'error',
        phase: 'zeroFuel',
        limit: 2449,
        actual: 2450,
        excess: 1,
      });
    });

    // Hand-worked: a 2,551 lb empty weight with no zero-fuel limit. Zero fuel
    // is checked against maximum takeoff weight and is over it, but takeoff,
    // always at least zero-fuel weight, reports the excess.
    it('leaves a zero-fuel weight with no zero-fuel limit to the other phases', () => {
      const { maxZeroFuelWeight: _, ...noZeroFuelLimit } = profile;
      const heavy: AircraftProfile = {
        ...noZeroFuelLimit,
        basicEmptyWeight: 2551,
      };
      const weightViolations = findLoadingViolations(
        heavy,
        loading(108),
      ).filter(({ code }) => code === 'overMaxWeight');

      expect(weightViolations).toEqual([
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'ramp',
          limit: 2558,
          actual: 2659,
          excess: 101,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'takeoff',
          limit: 2550,
          actual: 2651,
          excess: 101,
        },
        {
          code: 'overMaxWeight',
          severity: 'error',
          phase: 'landing',
          limit: 2550,
          actual: 2601,
          excess: 51,
        },
      ]);
    });

    it('finds nothing in a legal normal-category loading', () => {
      expect(
        findLoadingViolations(
          { ...profile, cgEnvelopes: profile.cgEnvelopes.slice(0, 1) },
          loading(108),
        ),
      ).toEqual([]);
    });
  });

  describe('gear up', () => {
    const phase = (weight: number, moment: number): LoadingPhase => ({
      weight,
      moment,
      arm: moment / weight,
    });

    // Cessna 1978 Model R182 POH, p. 2-7: maximum takeoff and landing weight
    // 3,100 lb; CG range forward 33.0 at 2,250 lb or less, 35.5 at 2,700 lb
    // and 40.9 at 3,100 lb, aft 47.0 at all weights; "Moment Change Due To
    // Retracting Landing Gear: +3052 lb.-ins." Fig. 6-5 (p. 6-10): empty
    // weight 1,808 lb at 62.0 moment/1000, ramp 3,112 lb at 139.5.
    const r182: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1808,
      basicEmptyArm: 62000 / 1808,
      maxRampWeight: 3112,
      maxTakeoffWeight: 3100,
      maxLandingWeight: 3100,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [
            { weight: 2250, arm: 33.0 },
            { weight: 2700, arm: 35.5 },
            { weight: 3100, arm: 40.9 },
          ],
          aftLimits: [
            { weight: 2250, arm: 47.0 },
            { weight: 3100, arm: 47.0 },
          ],
        },
      ],
      gearRetractionMomentChange: 3052,
    };

    // Fig. 6-5: zero fuel is the ramp less 450 lb of fuel at 21.6
    // moment/1000, and takeoff is 3,100 lb at 138.9. The landing, 300 lb of
    // that fuel burned at its 48.0 in, is ours.
    const fig65: LoadingPhases = {
      zeroFuel: phase(2662, 117900),
      ramp: phase(3112, 139500),
      takeoff: phase(3100, 138900),
      landing: phase(2800, 124500),
    };

    it('finds nothing in the Cessna R182 sample loading', () => {
      expect(findViolations(r182, fig65, [])).toEqual([]);
    });

    // Ours from here: R182 limits, loadings near them.
    it('finds a takeoff CG within gear down and aft of the limit gear up', () => {
      const phases = { ...fig65, takeoff: phase(2800, 128800) };

      expect(findViolations(r182, phases, [])).toEqual([
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 131852 / 2800,
          excess: 131852 / 2800 - 47,
          isGearUp: true,
        },
      ]);
      expect(131852 / 2800 - 47).toBeCloseTo(0.09, 10);
    });

    it('finds a landing CG forward of the limit gear up for a negative moment change', () => {
      const profile = { ...r182, gearRetractionMomentChange: -3052 };
      const phases = { ...fig65, landing: phase(3100, 128650) };

      const violations = findViolations(profile, phases, []);

      expect(violations).toHaveLength(1);
      expect(violations[0]).toMatchObject({
        code: 'forwardOfLimit',
        severity: 'error',
        phase: 'landing',
        category: 'normal',
        actual: 125598 / 3100,
        isGearUp: true,
      });
      expect(violations[0]?.limit).toBeCloseTo(40.9, 10);
      expect(violations[0]?.excess).toBeCloseTo(0.384516, 6);
    });

    it('finds a CG out of limits both gear down and gear up, gear down first', () => {
      const phases = { ...fig65, takeoff: phase(3100, 146320) };

      expect(findViolations(r182, phases, [])).toEqual([
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 146320 / 3100,
          excess: 146320 / 3100 - 47,
        },
        {
          code: 'aftOfLimit',
          severity: 'error',
          phase: 'takeoff',
          category: 'normal',
          limit: 47,
          actual: 149372 / 3100,
          excess: 149372 / 3100 - 47,
          isGearUp: true,
        },
      ]);
    });

    it('checks only takeoff and landing gear up', () => {
      // 46.5 in at zero fuel and ramp would be aft of 47.0 gear up.
      const phases = {
        ...fig65,
        zeroFuel: phase(2662, 2662 * 46.5),
        ramp: phase(3100, 3100 * 46.5),
      };

      expect(findViolations(r182, phases, [])).toEqual([]);
    });

    it('adds nothing gear up above the envelope', () => {
      const phases = { ...fig65, takeoff: phase(3150, 3150 * 44) };

      expect(findViolations(r182, phases, []).map(({ code }) => code)).toEqual([
        'overMaxWeight',
        'aboveEnvelope',
      ]);
    });

    it('checks nothing gear up when the profile has no moment change', () => {
      const { gearRetractionMomentChange: _change, ...profile } = r182;
      const phases = { ...fig65, takeoff: phase(2800, 128800) };

      expect(findViolations(profile, phases, [])).toEqual([]);
    });
  });
});
