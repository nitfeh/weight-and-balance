import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type OptionalEquipment,
  checkEmptyWeightCgRange,
} from '../weight-and-balance.js';

// TCDS A-675, Rev. 7 (Aeronca), p. 1: Model 50-C, datum the wing leading edge,
// C.G. range (+13.4) to (+20.7), empty weight C.G. range (+14.3) to (+20.5)
// with standard fuel tank only, maximum weight 1,150 lb, 2 seats at +21,
// 40 lb of baggage at +45, 12 gal of fuel at -10. The data sheet prints no
// empty weight: the 640 lb empty weight and every empty CG below are ours, as
// are the envelope's lowest weight and the tank's 72 lb with none unusable.
const a675: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 640,
  basicEmptyArm: 17,
  emptyWeightCgRange: { forwardArm: 14.3, aftArm: 20.5 },
  maxRampWeight: 1150,
  maxTakeoffWeight: 1150,
  maxLandingWeight: 1150,
  stations: [
    { type: 'seatRow', id: 'seats', arm: 21, seats: 2 },
    { type: 'cargo', id: 'baggage', arm: 45, maxWeight: 40 },
  ],
  fuelTanks: [{ id: 'main', arm: -10, capacity: 72, unusableFuel: 0 }],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [
        { weight: 640, arm: 13.4 },
        { weight: 1150, arm: 13.4 },
      ],
      aftLimits: [
        { weight: 640, arm: 20.7 },
        { weight: 1150, arm: 20.7 },
      ],
    },
  ],
};

// TCDS A-675, p. 4: Item 106(a), an oil filter, 4 lb at -19 on every model but
// the KCA.
const oilFilter: OptionalEquipment = {
  id: 'oil-filter',
  weight: 4,
  arm: -19,
  inBasicEmptyWeight: false,
};

describe('checkEmptyWeightCgRange', () => {
  it('passes an empty CG on the forward limit', () => {
    expect(
      checkEmptyWeightCgRange({ ...a675, basicEmptyArm: 14.3 }, []),
    ).toEqual({
      forwardArm: 14.3,
      aftArm: 20.5,
      arm: 14.3,
      cgMargins: { forward: 0, aft: 20.5 - 14.3 },
      isWithinRange: true,
    });
  });

  it('passes an empty CG on the aft limit', () => {
    const check = checkEmptyWeightCgRange({ ...a675, basicEmptyArm: 20.5 }, []);
    expect(check?.cgMargins.aft).toBe(0);
    expect(check?.isWithinRange).toBe(true);
  });

  it('finds an empty CG aft of the range with the aux tank installed', () => {
    // TCDS A-675, pp. 1 and 4: with Item 312(a), a 5 gal aux tank at +48, the
    // range is (+14.3) to (+17.6). An empty CG of +18.0 is within the range
    // for the standard tank only.
    const withAuxTank: AircraftProfile = {
      ...a675,
      basicEmptyArm: 18,
      emptyWeightCgRange: { forwardArm: 14.3, aftArm: 17.6 },
      fuelTanks: [
        ...a675.fuelTanks,
        { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 },
      ],
    };
    const check = checkEmptyWeightCgRange(withAuxTank, []);
    expect(check?.cgMargins.aft).toBeCloseTo(-0.4, 10);
    expect(check?.isWithinRange).toBe(false);

    expect(
      checkEmptyWeightCgRange({ ...a675, basicEmptyArm: 18 }, [])
        ?.isWithinRange,
    ).toBe(true);
  });

  it('finds an empty CG forward of the range', () => {
    const check = checkEmptyWeightCgRange({ ...a675, basicEmptyArm: 14 }, []);
    expect(check?.cgMargins.forward).toBeCloseTo(-0.3, 10);
    expect(check?.isWithinRange).toBe(false);
  });

  it('moves the empty CG with installed equipment', () => {
    // Ours: 640 lb at +14.4, then the oil filter: 9,140 lb-in over 644 lb.
    const profile: AircraftProfile = {
      ...a675,
      basicEmptyArm: 14.4,
      optionalEquipment: [oilFilter],
    };
    expect(checkEmptyWeightCgRange(profile, [])?.isWithinRange).toBe(true);

    const check = checkEmptyWeightCgRange(profile, ['oil-filter']);
    expect(check?.arm).toBeCloseTo(14.192547, 6);
    expect(check?.cgMargins.forward).toBeCloseTo(-0.107453, 6);
    expect(check?.isWithinRange).toBe(false);
  });

  it('moves the empty CG with equipment removed', () => {
    // Ours: weighed with the oil filter at 640 lb and +14.2, then removed:
    // 9,164 lb-in over 636 lb.
    const profile: AircraftProfile = {
      ...a675,
      basicEmptyArm: 14.2,
      optionalEquipment: [{ ...oilFilter, inBasicEmptyWeight: true }],
    };
    expect(
      checkEmptyWeightCgRange(profile, ['oil-filter'])?.isWithinRange,
    ).toBe(false);

    const check = checkEmptyWeightCgRange(profile, []);
    expect(check?.arm).toBeCloseTo(14.408805, 6);
    expect(check?.isWithinRange).toBe(true);
  });

  it('returns undefined for a profile with no range', () => {
    // Most data sheets list the range as "None" (FAA-H-8083-1B, p. 7-6).
    const { emptyWeightCgRange: _, ...profile } = a675;
    expect(checkEmptyWeightCgRange(profile, [])).toBeUndefined();
  });

  it('throws for an unknown equipment id', () => {
    expect(() => checkEmptyWeightCgRange(a675, ['radio'])).toThrow(RangeError);
  });
});
