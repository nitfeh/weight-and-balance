import { describe, expect, it } from 'vitest';

import { findStretchesOutside } from '@/cg-path-stretches.js';
import {
  type AircraftProfile,
  type CgEnvelope,
  type CgPathPoint,
  type Loading,
  checkCgPath,
} from '@/weight-and-balance.js';

describe('checkCgPath through an envelope top in flight', () => {
  // Zero fuel: 1,535.5 lb at +38.5, 164.3 lb at +37 and 31.7 lb at +95 is
  // 1,731.5 lb, 68,207.35 lb-in. Aux (+48.1) burns its first 17.4 lb, taxi
  // included, then main (+29.3) all 173.3 lb, then aux again. At 190.7 lb used
  // 272.8 lb of aux is left: 2,004.3 lb, 81,329.03 lb-in, arm 40.58. The weight
  // reaches the utility top of 2,000 lb at 195 lb used, from a ramp weight of
  // 2,195 lb, with the CG still aft of 40.5; it comes back to 40.5 where
  // 81,329.03 − 48.1 d = 40.5 (2,004.3 − d), d = 154.88 ÷ 7.6 past 190.7.
  const profile: AircraftProfile = {
    weightUnit: 'lb',
    lengthUnit: 'in',
    basicEmptyWeight: 1535.5,
    basicEmptyArm: 38.5,
    maxRampWeight: 2600,
    maxTakeoffWeight: 2600,
    maxLandingWeight: 2600,
    stations: [
      { type: 'seat', id: 'front', arm: 37 },
      { type: 'cargo', id: 'bag', arm: 95 },
    ],
    fuelTanks: [
      { id: 'main', capacity: 300, unusableFuel: 0, arm: 29.3 },
      { id: 'aux', capacity: 300, unusableFuel: 0, arm: 48.1 },
    ],
    burnSequence: [
      { tankIds: ['aux'], weight: 17.4 },
      { tankIds: ['main'] },
      { tankIds: ['aux'] },
    ],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [
          { weight: 1500, arm: 35 },
          { weight: 2600, arm: 35 },
        ],
        aftLimits: [
          { weight: 1500, arm: 47.3 },
          { weight: 2600, arm: 47.3 },
        ],
      },
      {
        category: 'utility',
        forwardLimits: [
          { weight: 1500, arm: 35 },
          { weight: 2000, arm: 35 },
        ],
        aftLimits: [
          { weight: 1500, arm: 40.5 },
          { weight: 2000, arm: 40.5 },
        ],
      },
    ],
  };
  const loading: Loading = {
    installedEquipmentIds: [],
    loads: [
      { stationId: 'front', kind: 'person', weight: 164.3 },
      { stationId: 'bag', kind: 'object', weight: 31.7 },
    ],
    fuelLoads: [
      { tankId: 'main', weight: 173.3, basis: 'usable' },
      { tankId: 'aux', weight: 290.2, basis: 'usable' },
    ],
    startAndTaxiFuel: 3.6,
    fuelBurned: 459.1,
  };

  it('finds the stretch aft of the limit just below the top', () => {
    const utility = checkCgPath(profile, loading).find(
      ({ category }) => category === 'utility',
    );
    const [above, aft] = utility?.stretchesOutside ?? [];

    expect(utility?.stretchesOutside).toHaveLength(2);
    expect(above?.status).toBe('aboveEnvelope');
    expect(above?.fromFuelUsed).toBeCloseTo(3.6, 9);
    expect(above?.toFuelUsed).toBeCloseTo(195, 9);
    expect(aft?.status).toBe('aftOfLimit');
    expect(aft?.fromFuelUsed).toBeCloseTo(195, 9);
    expect(aft?.toFuelUsed).toBeCloseTo(190.7 + 154.88 / 7.6, 9);
  });
});

describe('findStretchesOutside with weight not falling by the fuel used', () => {
  const envelope: CgEnvelope = {
    category: 'normal',
    forwardLimits: [
      { weight: 1500, arm: 80 },
      { weight: 2000, arm: 80 },
    ],
    aftLimits: [
      { weight: 1500, arm: 90 },
      { weight: 2000, arm: 90 },
    ],
  };

  // Weight falls 2/3 lb per lb of fuel used, from 2,100 lb to 1,900 lb over
  // 300 lb, and moment from 191,100 to 169,600 lb-in. The weight reaches the
  // top of 2,000 lb at 150 lb used. The CG is back to 90 where
  // 191,100 − 21,500 u ÷ 300 = 90 (2,100 − 2 u ÷ 3), at u = 180.
  it('cuts the path where its weight reaches the top', () => {
    const path: CgPathPoint[] = [
      { fuelUsed: 0, weight: 2100, moment: 191100, arm: 91 },
      { fuelUsed: 300, weight: 1900, moment: 169600, arm: 169600 / 1900 },
    ];

    expect(findStretchesOutside(envelope, path, 0, false)).toEqual([
      { status: 'aboveEnvelope', fromFuelUsed: 0, toFuelUsed: 150 },
      { status: 'aftOfLimit', fromFuelUsed: 150, toFuelUsed: 180 },
    ]);
  });

  // At +91 throughout, the weight rises from 1,900 lb to 2,100 lb over 100 lb
  // used and falls back over the next 100, through the top at 50 and 150.
  it('cuts the path each time its weight passes the top', () => {
    const path: CgPathPoint[] = [
      { fuelUsed: 0, weight: 1900, moment: 1900 * 91, arm: 91 },
      { fuelUsed: 100, weight: 2100, moment: 2100 * 91, arm: 91 },
      { fuelUsed: 200, weight: 1900, moment: 1900 * 91, arm: 91 },
    ];

    expect(findStretchesOutside(envelope, path, 0, false)).toEqual([
      { status: 'aftOfLimit', fromFuelUsed: 0, toFuelUsed: 50 },
      { status: 'aboveEnvelope', fromFuelUsed: 50, toFuelUsed: 150 },
      { status: 'aftOfLimit', fromFuelUsed: 150, toFuelUsed: 200 },
    ]);
  });
});

describe('findStretchesOutside with the limits held at the top', () => {
  // A path that starts above the top of 2,600 lb, checked at the top all the
  // way. Its weight there, between the points at 443 and 898.9 lb used, works
  // out a hair below 2,600. Above the top the curtailed aft limit is held at
  // 90 − aftMoment ÷ 2,600; the path crosses it where its moment, straight in
  // fuel used from the point at 443, equals that limit times its weight.
  const aftMoment = 18514.054267434403;
  const envelope: CgEnvelope = {
    category: 'normal',
    forwardLimits: [
      { weight: 1800, arm: 80 },
      { weight: 2600, arm: 80 },
    ],
    aftLimits: [
      { weight: 1800, arm: 90 },
      { weight: 2600, arm: 90 },
    ],
    curtailment: { forwardMoment: 0, aftMoment },
  };
  const path: CgPathPoint[] = [
    {
      fuelUsed: 22.7,
      weight: 3254.9,
      moment: 267689.7427925723,
      arm: 267689.7427925723 / 3254.9,
    },
    {
      fuelUsed: 246.79999999999998,
      weight: 3030.8,
      moment: 253774.3967732409,
      arm: 253774.3967732409 / 3030.8,
    },
    {
      fuelUsed: 443,
      weight: 2834.6,
      moment: 234223.71864400295,
      arm: 234223.71864400295 / 2834.6,
    },
    {
      fuelUsed: 898.9000000000001,
      weight: 2378.7,
      moment: 199172.21722349827,
      arm: 199172.21722349827 / 2378.7,
    },
  ];

  it('solves the crossing against the held limit', () => {
    const heldAftArm = 90 - aftMoment / 2600;
    const momentSlope =
      (199172.21722349827 - 234223.71864400295) / (898.9000000000001 - 443);
    const crossing =
      443 +
      (heldAftArm * 2834.6 - 234223.71864400295) / (momentSlope + heldAftArm);
    const stretches = findStretchesOutside(envelope, path, 22.7, true);
    const last = stretches.at(-1);

    expect(stretches).toHaveLength(2);
    expect(last?.status).toBe('aftOfLimit');
    expect(last?.fromFuelUsed).toBeCloseTo(crossing, 9);
    expect(last?.toFuelUsed).toBe(898.9000000000001);
  });
});
