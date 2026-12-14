import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type LoadingPhase,
  type LoadingPhases,
  findGearUpPhases,
} from '@/weight-and-balance.js';

const phase = (weight: number, moment: number): LoadingPhase => ({
  weight,
  moment,
  arm: moment / weight,
});

// Cessna 1978 Model R182 POH, p. 2-7: maximum takeoff and landing weight
// 3,100 lb; CG range forward 33.0 at 2,250 lb or less, 35.5 at 2,700 lb and
// 40.9 at 3,100 lb, aft 47.0 at all weights; "Moment Change Due To Retracting
// Landing Gear: +3052 lb.-ins." Fig. 6-5 (p. 6-10): empty weight 1,808 lb at
// 62.0 moment/1000, ramp 3,112 lb at 139.5.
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

// Fig. 6-5: zero fuel is the ramp less 450 lb of fuel at 21.6 moment/1000,
// and takeoff is 3,100 lb at 138.9. The landing, 300 lb of that fuel burned
// at its 48.0 in, is ours.
const fig65: LoadingPhases = {
  zeroFuel: phase(2662, 117900),
  ramp: phase(3112, 139500),
  takeoff: phase(3100, 138900),
  landing: phase(2800, 124500),
};

describe('findGearUpPhases', () => {
  it('moves the Cessna R182 sample takeoff aft by its retraction moment', () => {
    const { takeoff } = findGearUpPhases(r182, fig65);

    expect(takeoff).toEqual(phase(3100, 141952));
    expect(takeoff.arm).toBeCloseTo(45.790968, 6);
  });

  it('shifts the landing at its own weight', () => {
    const { landing } = findGearUpPhases(r182, fig65);

    expect(landing).toEqual(phase(2800, 127552));
    expect(landing.arm).toBeCloseTo(45.554286, 6);
  });

  it('moves the CG forward for a negative moment change', () => {
    // Ours: the R182's moment change with its sign reversed.
    const profile = { ...r182, gearRetractionMomentChange: -3052 };

    expect(findGearUpPhases(profile, fig65)).toEqual({
      takeoff: phase(3100, 135848),
      landing: phase(2800, 121448),
    });
  });

  it('leaves the phases as they are for no moment change', () => {
    const profile = { ...r182, gearRetractionMomentChange: 0 };

    expect(findGearUpPhases(profile, fig65)).toEqual({
      takeoff: fig65.takeoff,
      landing: fig65.landing,
    });
  });

  it("retracts the gear at each destination alternate's landing", () => {
    // Ours: an alternate 100 lb of fuel past the landing, at 48.0 in.
    expect(
      findGearUpPhases(r182, {
        ...fig65,
        alternateLandings: [phase(2700, 119700)],
      }).alternateLandings,
    ).toEqual([phase(2700, 122752)]);
  });

  it('throws when the profile has no gear retraction moment change', () => {
    const { gearRetractionMomentChange: _change, ...profile } = r182;

    expect(() => findGearUpPhases(profile, fig65)).toThrow(RangeError);
  });
});

describe('findGearUpPhases with lateral data', () => {
  it('keeps the lateral moment and arm of each phase', () => {
    const lateral = (
      weight: number,
      moment: number,
      lateralMoment: number,
    ): LoadingPhase => ({
      ...phase(weight, moment),
      lateralMoment,
      lateralArm: lateralMoment / weight,
    });
    // Ours: Fig. 6-5's takeoff and landing given lateral moments.
    const phases: LoadingPhases = {
      ...fig65,
      takeoff: lateral(3100, 138900, 620),
      landing: lateral(2800, 124500, -280),
    };
    const { takeoff, landing } = findGearUpPhases(r182, phases);
    expect(takeoff).toEqual({
      weight: 3100,
      moment: 141952,
      arm: 141952 / 3100,
      lateralMoment: 620,
      lateralArm: 620 / 3100,
    });
    expect(landing.lateralMoment).toBe(-280);
    expect(landing.lateralArm).toBe(-280 / 2800);
  });
});
