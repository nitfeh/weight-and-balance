import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Loading,
  type LoadingBreakdown,
  type LoadingPhaseName,
  findEmptyWeight,
  findLoadingBreakdown,
  findLoadingPhases,
} from '@/weight-and-balance.js';

// The sum of every row at a phase: empty weight, stations and each tank's fuel.
function sumRows(
  breakdown: LoadingBreakdown,
  phase: LoadingPhaseName,
): { weight: number; moment: number } {
  const rows = [
    breakdown.emptyWeight,
    ...breakdown.stations,
    ...(phase === 'zeroFuel'
      ? []
      : breakdown.fuelTanks.map((tank) => tank[phase])),
  ];
  return {
    weight: rows.reduce((sum, { weight }) => sum + weight, 0),
    moment: rows.reduce((sum, { moment }) => sum + moment, 0),
  };
}

function expectRowsToMatchPhases(breakdown: LoadingBreakdown): void {
  for (const phase of ['zeroFuel', 'ramp', 'takeoff', 'landing'] as const) {
    const sum = sumRows(breakdown, phase);
    expect(sum.weight).toBeCloseTo(breakdown.phases[phase].weight, 8);
    expect(sum.moment).toBeCloseTo(breakdown.phases[phase].moment, 8);
  }
}

describe('findLoadingBreakdown', () => {
  describe('FAA Fig. 6-6', () => {
    // FAA-H-8083-1B, Fig. 6-6 (p. 6-4), as in the loading-phase tests. Arms
    // come from the index tables: front seats +105 and row 2 +142 (Fig. 6-7),
    // baggage +167 (Fig. 6-8), fuel +117 (Fig. 6-9). Basic empty weight is
    // 2,625 lb at a moment index of 2,864. The ramp limit, the tank's capacity
    // and the envelope are ours.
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
    const fig66: Loading = {
      installedEquipmentIds: [],
      loads: [
        { stationId: 'front', kind: 'person', weight: 320 },
        { stationId: 'row2', kind: 'person', weight: 290 },
        { stationId: 'baggage', kind: 'object', weight: 90 },
      ],
      fuelLoads: [{ tankId: 'main', weight: 480, basis: 'usable' }],
      startAndTaxiFuel: 24,
      fuelBurned: 210,
    };
    const breakdown = findLoadingBreakdown(twin, fig66);

    it('gives basic empty weight with no equipment changes', () => {
      expect(breakdown.basicEmptyWeight.weight).toBe(2625);
      expect(breakdown.basicEmptyWeight.moment).toBeCloseTo(286400, 8);
      expect(breakdown.basicEmptyWeight.arm).toBe(286400 / 2625);
      expect(breakdown.equipmentChanges).toEqual([]);
      expect(breakdown.emptyWeight).toEqual(findEmptyWeight(twin, []));
    });

    it('gives each station, matching the form’s moment indexes', () => {
      expect(breakdown.stations).toEqual([
        { stationId: 'front', weight: 320, arm: 105, moment: 33600 },
        { stationId: 'row2', weight: 290, arm: 142, moment: 41180 },
        { stationId: 'baggage', weight: 90, arm: 167, moment: 15030 },
      ]);
      expect(
        breakdown.stations.map(({ moment }) => Math.round(moment / 100)),
      ).toEqual([336, 412, 150]);
    });

    it('gives the tank at ramp, takeoff and landing', () => {
      const [main] = breakdown.fuelTanks;
      expect(main).toEqual({
        tankId: 'main',
        ramp: { weight: 480, moment: 56160, arm: 117 },
        takeoff: { weight: 456, moment: 53352, arm: 117 },
        landing: { weight: 246, moment: 28782, arm: 117 },
      });
      if (main === undefined) {
        throw new Error('missing tank');
      }
      // The form prints 562, then −28 for start and taxi and −246 to the
      // destination.
      expect(Math.round(main.ramp.moment / 100)).toBe(562);
      expect(Math.round((main.ramp.moment - main.takeoff.moment) / 100)).toBe(
        28,
      );
      expect(
        Math.round((main.takeoff.moment - main.landing.moment) / 100),
      ).toBe(246);
    });

    it('carries the phases, and the rows add up to them', () => {
      expect(breakdown.phases).toEqual(findLoadingPhases(twin, fig66));
      expectRowsToMatchPhases(breakdown);
    });

    it('leaves out destination alternates and aerodrome maximum weights', () => {
      expect(
        findLoadingBreakdown(twin, {
          ...fig66,
          aerodromeMaxLandingWeight: 3000,
          alternates: [{ alternateFuel: 40, aerodromeMaxLandingWeight: 3000 }],
        }),
      ).toEqual(breakdown);
    });
  });

  describe('FAA Fig. 5-3', () => {
    // FAA-H-8083-1B, Fig. 5-1 (p. 5-2), as in the phase-check tests. The split
    // of 528 lb into two tanks of 264 lb is ours.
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
    const breakdown = findLoadingBreakdown(fig51, fig53);

    it('reproduces the loading schedule row by row', () => {
      expect(breakdown.emptyWeight.weight).toBe(1874);
      expect(breakdown.emptyWeight.moment).toBeCloseTo(67651.4, 8);

      const stations = breakdown.stations.map(({ stationId, weight }) => ({
        stationId,
        weight,
      }));
      expect(stations).toEqual([
        { stationId: 'front', weight: 300 },
        { stationId: 'rear', weight: 175 },
        { stationId: 'baggage-a', weight: 100 },
        { stationId: 'baggage-b', weight: 50 },
      ]);
      const moments = [11100, 12950, 9700, 5800];
      breakdown.stations.forEach(({ moment }, index) => {
        expect(moment).toBeCloseTo(moments[index] ?? Number.NaN, 8);
      });

      const fuelWeight = breakdown.fuelTanks.reduce(
        (sum, tank) => sum + tank.ramp.weight,
        0,
      );
      const fuelMoment = breakdown.fuelTanks.reduce(
        (sum, tank) => sum + tank.ramp.moment,
        0,
      );
      expect(fuelWeight).toBe(528);
      expect(fuelMoment).toBeCloseTo(24604.8, 8);
    });

    it('adds up to 3,027 lb and 131,806.2 lb-in', () => {
      const ramp = sumRows(breakdown, 'ramp');
      expect(ramp.weight).toBe(3027);
      expect(ramp.moment).toBeCloseTo(131806.2, 8);
      expectRowsToMatchPhases(breakdown);
    });
  });

  describe('FAA Fig. 7-4', () => {
    // FAA-H-8083-1B, Fig. 7-4 (p. 7-5): an alteration removes three items and
    // installs three others, as in the empty-weight tests.
    const c182: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1876,
      basicEmptyArm: 36.1,
      maxRampWeight: 2960,
      maxTakeoffWeight: 2950,
      maxLandingWeight: 2950,
      stations: [],
      fuelTanks: [],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 2950, arm: 33 }],
          aftLimits: [{ weight: 2950, arm: 46 }],
        },
      ],
      optionalEquipment: [
        { id: 'old-radio', weight: 12.2, arm: 15.8, inBasicEmptyWeight: true },
        { id: 'power-supply', weight: 9.2, arm: 95, inBasicEmptyWeight: true },
        { id: 'old-elt', weight: 3.2, arm: 135, inBasicEmptyWeight: true },
        { id: 'new-radio', weight: 8.4, arm: 14.6, inBasicEmptyWeight: false },
        { id: 'new-elt', weight: 1.7, arm: 135, inBasicEmptyWeight: false },
        { id: 'seat', weight: 21, arm: 97, inBasicEmptyWeight: false },
      ],
    };
    const loading = (installedEquipmentIds: string[]): Loading => ({
      installedEquipmentIds,
      loads: [],
      fuelLoads: [],
      startAndTaxiFuel: 0,
      fuelBurned: 0,
    });

    it('gives each item removed or installed against basic empty weight', () => {
      const breakdown = findLoadingBreakdown(
        c182,
        loading(['new-radio', 'new-elt', 'seat']),
      );

      expect(breakdown.basicEmptyWeight).toEqual({
        weight: 1876,
        moment: 1876 * 36.1,
        arm: 36.1,
      });
      expect(breakdown.basicEmptyWeight.moment).toBeCloseTo(67723.6, 8);
      expect(breakdown.equipmentChanges).toEqual([
        {
          equipmentId: 'old-radio',
          weight: -12.2,
          arm: 15.8,
          moment: -12.2 * 15.8,
        },
        {
          equipmentId: 'power-supply',
          weight: -9.2,
          arm: 95,
          moment: -9.2 * 95,
        },
        { equipmentId: 'old-elt', weight: -3.2, arm: 135, moment: -3.2 * 135 },
        {
          equipmentId: 'new-radio',
          weight: 8.4,
          arm: 14.6,
          moment: 8.4 * 14.6,
        },
        { equipmentId: 'new-elt', weight: 1.7, arm: 135, moment: 1.7 * 135 },
        { equipmentId: 'seat', weight: 21, arm: 97, moment: 21 * 97 },
      ]);
      const printed = [-192.76, -874, -432, 122.64, 229.5, 2037];
      breakdown.equipmentChanges.forEach(({ moment }, index) => {
        expect(moment).toBeCloseTo(printed[index] ?? Number.NaN, 8);
      });
    });

    it('adds the changes to basic empty weight to give the empty weight', () => {
      const breakdown = findLoadingBreakdown(
        c182,
        loading(['new-radio', 'new-elt', 'seat']),
      );
      const rows = [breakdown.basicEmptyWeight, ...breakdown.equipmentChanges];

      expect(rows.reduce((sum, { weight }) => sum + weight, 0)).toBeCloseTo(
        breakdown.emptyWeight.weight,
        10,
      );
      expect(rows.reduce((sum, { moment }) => sum + moment, 0)).toBeCloseTo(
        breakdown.emptyWeight.moment,
        8,
      );
      expect(breakdown.emptyWeight.weight).toBeCloseTo(1882.5, 10);
      // The figure prints 68,613.9 after rounding the radio's −192.76.
      expect(breakdown.emptyWeight.moment).toBeCloseTo(68613.98, 8);
    });

    it('gives no changes when every item is as weighed', () => {
      const breakdown = findLoadingBreakdown(
        c182,
        loading(['old-radio', 'power-supply', 'old-elt']),
      );
      expect(breakdown.equipmentChanges).toEqual([]);
      expect(breakdown.emptyWeight).toEqual(
        findEmptyWeight(c182, ['old-radio', 'power-supply', 'old-elt']),
      );
    });
  });

  describe('with a burn sequence and a moment table', () => {
    // Hand-worked: 1,500 lb at +40, a 200 lb pilot at +37, an empty seat
    // beside them and a 10 lb survival kit fixed at +80. The main tank holds
    // 120 lb of usable fuel at +48. The aux tank holds 60 lb on a table, +50
    // up to 30 lb and 70 lb-in for each pound above. Aux burns first: 6 lb by
    // takeoff, 96 lb by landing.
    const profile: AircraftProfile = {
      weightUnit: 'lb',
      lengthUnit: 'in',
      basicEmptyWeight: 1500,
      basicEmptyArm: 40,
      maxRampWeight: 2000,
      maxTakeoffWeight: 2000,
      maxLandingWeight: 2000,
      stations: [
        { type: 'seat', id: 'pilot', arm: 37 },
        { type: 'seat', id: 'copilot', arm: 37 },
        { type: 'aircraftItem', id: 'survival-kit', arm: 80, fixedWeight: 10 },
      ],
      fuelTanks: [
        { id: 'main', arm: 48, capacity: 130, unusableFuel: 10 },
        {
          id: 'aux',
          capacity: 60,
          unusableFuel: 0,
          momentTable: [
            { weight: 0, moment: 0 },
            { weight: 30, moment: 1500 },
            { weight: 60, moment: 3600 },
          ],
        },
      ],
      burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
      cgEnvelopes: [
        {
          category: 'normal',
          forwardLimits: [{ weight: 2000, arm: 35 }],
          aftLimits: [{ weight: 2000, arm: 50 }],
        },
      ],
    };
    const loading: Loading = {
      installedEquipmentIds: [],
      loads: [{ stationId: 'pilot', kind: 'person', weight: 200 }],
      fuelLoads: [
        { tankId: 'main', weight: 130, basis: 'total' },
        { tankId: 'aux', weight: 60, basis: 'usable' },
      ],
      startAndTaxiFuel: 6,
      fuelBurned: 90,
    };
    const breakdown = findLoadingBreakdown(profile, loading);

    it('gives every station, an empty one at zero and a fixed one at its weight', () => {
      expect(breakdown.stations).toEqual([
        { stationId: 'pilot', weight: 200, arm: 37, moment: 7400 },
        { stationId: 'copilot', weight: 0, arm: 37, moment: 0 },
        { stationId: 'survival-kit', weight: 10, arm: 80, moment: 800 },
      ]);
    });

    it('follows the burn sequence tank by tank', () => {
      expect(breakdown.fuelTanks).toEqual([
        {
          tankId: 'main',
          ramp: { weight: 120, moment: 5760, arm: 48 },
          takeoff: { weight: 120, moment: 5760, arm: 48 },
          landing: { weight: 84, moment: 4032, arm: 48 },
        },
        {
          tankId: 'aux',
          ramp: { weight: 60, moment: 3600, arm: 60 },
          takeoff: { weight: 54, moment: 3180, arm: 3180 / 54 },
          landing: { weight: 0, moment: 0 },
        },
      ]);
    });

    it('adds up to the phases', () => {
      expect(breakdown.phases.zeroFuel.moment).toBe(68200);
      expect(breakdown.phases.ramp).toMatchObject({
        weight: 1890,
        moment: 77560,
      });
      expect(breakdown.phases.takeoff).toMatchObject({
        weight: 1884,
        moment: 77140,
      });
      expect(breakdown.phases.landing).toMatchObject({
        weight: 1794,
        moment: 72232,
      });
      expectRowsToMatchPhases(breakdown);
    });

    it('gives a tank with no fuel load zero at every phase', () => {
      const mainOnly = findLoadingBreakdown(profile, {
        ...loading,
        fuelLoads: [{ tankId: 'main', weight: 130, basis: 'total' }],
        fuelBurned: 30,
      });
      const aux = { weight: 0, moment: 0 };
      expect(mainOnly.fuelTanks[1]).toEqual({
        tankId: 'aux',
        ramp: aux,
        takeoff: aux,
        landing: aux,
      });
    });

    it('throws what findLoadingPhases throws', () => {
      const bad: Loading = {
        ...loading,
        loads: [{ stationId: 'nowhere', kind: 'object', weight: 5 }],
      };
      expect(() => findLoadingPhases(profile, bad)).toThrow(RangeError);
      expect(() => findLoadingBreakdown(profile, bad)).toThrow(
        'Load 0 at station "nowhere": unknownStation',
      );
    });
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

describe('findLoadingBreakdown with lateral data', () => {
  const breakdown = findLoadingBreakdown(helicopter, fig84);

  it('gives the lateral arm and moment of every row', () => {
    expect(breakdown.basicEmptyWeight.lateralArm).toBe(0.2);
    expect(breakdown.basicEmptyWeight.lateralMoment).toBeCloseTo(309, 10);
    expect(breakdown.stations).toEqual([
      {
        stationId: 'pilot',
        weight: 200,
        arm: 64,
        moment: 12800,
        lateralArm: 13.5,
        lateralMoment: 2700,
      },
      {
        stationId: 'passenger',
        weight: 170,
        arm: 64,
        moment: 10880,
        lateralArm: -13.5,
        lateralMoment: -2295,
      },
    ]);
    const [tank] = breakdown.fuelTanks;
    expect(tank?.ramp.lateralArm).toBe(-8.4);
    expect(tank?.ramp.lateralMoment).toBeCloseTo(-2419.2, 10);
    expect(tank?.landing.lateralMoment).toBeCloseTo(-1108.8, 10);
  });

  it("adds up to each phase's lateral moment", () => {
    for (const phase of ['zeroFuel', 'ramp', 'takeoff', 'landing'] as const) {
      const rows = [
        breakdown.emptyWeight,
        ...breakdown.stations,
        ...(phase === 'zeroFuel'
          ? []
          : breakdown.fuelTanks.map((tank) => tank[phase])),
      ];
      const sum = rows.reduce(
        (total, row) => total + (row.lateralMoment ?? 0),
        0,
      );
      expect(sum).toBeCloseTo(breakdown.phases[phase].lateralMoment ?? 0, 8);
    }
  });

  it("gives an installed item's lateral moment", () => {
    const profile: AircraftProfile = {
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
    const { equipmentChanges } = findLoadingBreakdown(profile, {
      ...fig84,
      installedEquipmentIds: ['dualControls'],
    });
    expect(equipmentChanges).toEqual([
      {
        equipmentId: 'dualControls',
        weight: 10,
        arm: 64,
        moment: 640,
        lateralArm: -10,
        lateralMoment: -100,
      },
    ]);
  });

  it('gives no lateral fields without lateral data', () => {
    const { basicEmptyLateralArm: _lateral, ...profile } = helicopter;
    const plain = findLoadingBreakdown(
      {
        ...profile,
        stations: [
          { type: 'seat', id: 'pilot', arm: 64 },
          { type: 'seat', id: 'passenger', arm: 64 },
        ],
        fuelTanks: [{ id: 'main', arm: 96, capacity: 300, unusableFuel: 12 }],
      },
      fig84,
    );
    expect(plain.basicEmptyWeight).not.toHaveProperty('lateralArm');
    expect(plain.stations[0]).not.toHaveProperty('lateralMoment');
    expect(plain.fuelTanks[0]?.ramp).not.toHaveProperty('lateralMoment');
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

describe('findLoadingBreakdown with ballast fuel', () => {
  it('gives each tank its ballast fuel and the usable fuel on top of it', () => {
    const [main, aux] = findLoadingBreakdown(
      ballastTanks,
      withBallastFuel,
    ).fuelTanks;
    expect(main?.ballastFuel).toEqual({ weight: 80, moment: 1600, arm: 20 });
    expect(main?.ramp).toEqual({
      weight: 150,
      moment: 4600,
      arm: 4600 / 150,
    });
    expect(aux?.ballastFuel).toEqual({ weight: 20, moment: 1200, arm: 60 });
    expect(aux?.ramp).toEqual({ weight: 50, moment: 3000, arm: 60 });
  });

  it('adds up to the phases', () => {
    const breakdown = findLoadingBreakdown(ballastTanks, withBallastFuel);
    const fuelMoment = breakdown.fuelTanks.reduce(
      (sum, tank) => sum + tank.ramp.moment + (tank.ballastFuel?.moment ?? 0),
      0,
    );
    expect(breakdown.emptyWeight.moment + fuelMoment).toBeCloseTo(
      breakdown.phases.ramp.moment,
      9,
    );
  });

  it('leaves ballast fuel out of a tank the loading lists none for', () => {
    const { ballastFuel: _ballastFuel, ...without } = withBallastFuel;
    const [main] = findLoadingBreakdown(ballastTanks, without).fuelTanks;
    expect(main).not.toHaveProperty('ballastFuel');
  });
});
