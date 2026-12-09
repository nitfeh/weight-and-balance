import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Load,
  checkStationWeights,
} from '../weight-and-balance.js';

describe('checkStationWeights', () => {
  // FAA-H-8083-1B, Fig. 5-1 (p. 5-2): baggage area A 100 lb at +97.0, area B
  // 60 lb at +116.0, and 160 lb maximum baggage across both. The envelope is
  // ours: these checks don't use it.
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
    fuelTanks: [],
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 3100, arm: 33 }],
        aftLimits: [{ weight: 3100, arm: 46 }],
      },
    ],
    combinedLimits: [
      { id: 'baggage', stationIds: ['baggage-a', 'baggage-b'], maxWeight: 160 },
    ],
  };

  // FAA-H-8083-1B, Fig. 5-3 (p. 5-3).
  const fig53: Load[] = [
    { stationId: 'front', kind: 'person', weight: 120 },
    { stationId: 'front', kind: 'person', weight: 180 },
    { stationId: 'rear', kind: 'person', weight: 175 },
    { stationId: 'baggage-a', kind: 'object', weight: 100 },
    { stationId: 'baggage-b', kind: 'object', weight: 50 },
  ];

  describe('FAA Fig. 5-3', () => {
    const checks = checkStationWeights(fig51, fig53);

    it('checks each station with a maximum, in profile order', () => {
      expect(checks.stations).toEqual([
        {
          stationId: 'baggage-a',
          maxWeight: 100,
          weight: 100,
          weightMargin: 0,
          isWithinMaxWeight: true,
        },
        {
          stationId: 'baggage-b',
          maxWeight: 60,
          weight: 50,
          weightMargin: 10,
          isWithinMaxWeight: true,
        },
      ]);
    });

    it('checks the combined baggage limit', () => {
      expect(checks.combinedLimits).toEqual([
        {
          combinedLimitId: 'baggage',
          maxWeight: 160,
          weight: 150,
          weightMargin: 10,
          isWithinMaxWeight: true,
        },
      ]);
    });
  });

  // Hand-worked from here on.
  it('finds a station and a combined limit over their maximums', () => {
    const checks = checkStationWeights(fig51, [
      { stationId: 'baggage-a', kind: 'object', weight: 80 },
      { stationId: 'baggage-a', kind: 'object', weight: 30 },
      { stationId: 'baggage-b', kind: 'object', weight: 60 },
    ]);
    expect(checks.stations[0]).toMatchObject({
      weight: 110,
      weightMargin: -10,
      isWithinMaxWeight: false,
    });
    expect(checks.stations[1]).toMatchObject({
      weightMargin: 0,
      isWithinMaxWeight: true,
    });
    expect(checks.combinedLimits[0]).toMatchObject({
      weight: 170,
      weightMargin: -10,
      isWithinMaxWeight: false,
    });
  });

  it('sums the persons in a row against the row’s maximum', () => {
    const profile: AircraftProfile = {
      ...fig51,
      stations: [
        { type: 'seatRow', id: 'rear', arm: 74, seats: 3, maxWeight: 400 },
      ],
      combinedLimits: [],
    };
    const checks = checkStationWeights(profile, [
      { stationId: 'rear', kind: 'person', weight: 170 },
      { stationId: 'rear', kind: 'person', weight: 150 },
      { stationId: 'rear', kind: 'person', weight: 90 },
    ]);
    expect(checks.stations).toEqual([
      {
        stationId: 'rear',
        maxWeight: 400,
        weight: 410,
        weightMargin: -10,
        isWithinMaxWeight: false,
      },
    ]);
  });

  it('counts a fixed weight at its station and in a combined limit', () => {
    const profile: AircraftProfile = {
      ...fig51,
      stations: [
        {
          type: 'cargo',
          id: 'baggage-a',
          arm: 97,
          maxWeight: 100,
          fixedWeight: 25,
        },
        { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
      ],
    };
    const checks = checkStationWeights(profile, [
      { stationId: 'baggage-b', kind: 'object', weight: 40 },
    ]);
    expect(checks.stations[0]).toMatchObject({ weight: 25, weightMargin: 75 });
    expect(checks.combinedLimits[0]).toMatchObject({
      weight: 65,
      weightMargin: 95,
    });
  });

  it('gives a full margin with nothing loaded', () => {
    const checks = checkStationWeights(fig51, []);
    expect(checks.stations.map(({ weightMargin }) => weightMargin)).toEqual([
      100, 60,
    ]);
    expect(checks.combinedLimits[0]?.weightMargin).toBe(160);
  });

  it('leaves out loads at unknown stations and unknown stations in a combined limit', () => {
    const profile: AircraftProfile = {
      ...fig51,
      combinedLimits: [
        {
          id: 'baggage',
          stationIds: ['baggage-a', 'hat-shelf'],
          maxWeight: 160,
        },
      ],
    };
    const checks = checkStationWeights(profile, [
      { stationId: 'baggage-a', kind: 'object', weight: 40 },
      { stationId: 'hat-shelf', kind: 'object', weight: 500 },
    ]);
    expect(checks.stations[0]).toMatchObject({ weight: 40 });
    expect(checks.combinedLimits[0]).toMatchObject({
      weight: 40,
      weightMargin: 120,
    });
  });

  it('gives empty lists when no station or combined limit has a maximum', () => {
    const { combinedLimits, ...withoutLimits } = fig51;
    expect(combinedLimits).toHaveLength(1);
    const profile: AircraftProfile = {
      ...withoutLimits,
      stations: [{ type: 'seat', id: 'pilot', arm: 37 }],
    };
    expect(checkStationWeights(profile, [])).toEqual({
      stations: [],
      combinedLimits: [],
    });
  });
});
