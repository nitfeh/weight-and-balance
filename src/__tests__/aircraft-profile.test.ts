import { describe, expect, it } from 'vitest';
import {
  resolveWeightLimits,
  type AircraftProfile,
} from '../weight-and-balance.js';

const c172s: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1663,
  basicEmptyArm: 39.67,
  maxRampWeight: 2558,
  maxTakeoffWeight: 2550,
  maxLandingWeight: 2550,
  stations: [],
};

describe('resolveWeightLimits', () => {
  it('passes ramp, takeoff and landing limits through', () => {
    const limits = resolveWeightLimits(c172s);
    expect(limits.maxRampWeight).toBe(2558);
    expect(limits.maxTakeoffWeight).toBe(2550);
    expect(limits.maxLandingWeight).toBe(2550);
  });

  it('uses maximum takeoff weight when there is no zero-fuel limit', () => {
    expect(resolveWeightLimits(c172s).maxZeroFuelWeight).toBe(2550);
  });

  it('keeps a given zero-fuel limit', () => {
    const limits = resolveWeightLimits({ ...c172s, maxZeroFuelWeight: 2400 });
    expect(limits.maxZeroFuelWeight).toBe(2400);
  });

  it('works in the profile’s own units without converting', () => {
    const metric: AircraftProfile = {
      weightUnit: 'kg',
      lengthUnit: 'mm',
      basicEmptyWeight: 400,
      basicEmptyArm: -150,
      maxRampWeight: 652,
      maxTakeoffWeight: 650,
      maxLandingWeight: 620,
      stations: [],
    };
    expect(resolveWeightLimits(metric)).toEqual({
      maxRampWeight: 652,
      maxTakeoffWeight: 650,
      maxLandingWeight: 620,
      maxZeroFuelWeight: 650,
    });
  });
});
