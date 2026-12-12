import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type Load,
  countPersons,
  findLoadProblems,
} from '@/weight-and-balance.js';

// Baggage areas A (+97) and B (+116) are from FAA-H-8083-1B, Fig. 5-1. The
// other arms only exercise placement; no arithmetic is tested here. The
// envelope is ours and only fills the profile.
const profile: AircraftProfile = {
  weightUnit: 'lb',
  lengthUnit: 'in',
  basicEmptyWeight: 1663,
  basicEmptyArm: 39.67,
  maxRampWeight: 2558,
  maxTakeoffWeight: 2550,
  maxLandingWeight: 2550,
  stations: [
    { type: 'seat', id: 'pilot', arm: 37 },
    { type: 'seatRow', id: 'rear', arm: 73, seats: 2 },
    { type: 'cargo', id: 'baggage-a', arm: 97, maxWeight: 100 },
    { type: 'cargo', id: 'baggage-b', arm: 116, maxWeight: 60 },
    { type: 'aircraftItem', id: 'survival-kit', arm: 95 },
    { type: 'cargo', id: 'tool-box', arm: 120, fixedWeight: 25 },
  ],
  fuelTanks: [],
  cgEnvelopes: [
    {
      category: 'normal',
      forwardLimits: [{ weight: 2550, arm: 35 }],
      aftLimits: [{ weight: 2550, arm: 47.3 }],
    },
  ],
};

const person = (stationId: string, weight = 170): Load => ({
  stationId,
  kind: 'person',
  weight,
});
const object = (stationId: string, weight = 20): Load => ({
  stationId,
  kind: 'object',
  weight,
});

describe('findLoadProblems', () => {
  it('finds no problems when every load fits', () => {
    const loads = [
      person('pilot'),
      object('pilot', 5),
      person('rear'),
      person('rear', 0),
      object('rear'),
      object('baggage-a'),
      object('baggage-a'),
      object('baggage-b'),
      object('survival-kit', 0),
    ];
    expect(findLoadProblems(profile, loads)).toEqual([]);
  });

  it('finds no problems with no loads', () => {
    expect(findLoadProblems(profile, [])).toEqual([]);
  });

  it('reports a person on a cargo hook', () => {
    const withHook: AircraftProfile = {
      ...profile,
      stations: [
        ...profile.stations,
        { type: 'cargoHook', id: 'hook', arm: 99.3, maxWeight: 1800 },
      ],
    };
    expect(
      findLoadProblems(withHook, [object('hook', 600), person('hook')]),
    ).toEqual([{ code: 'personNotOnSeat', loadIndex: 1, stationId: 'hook' }]);
  });

  it('reports a station id that names no station', () => {
    expect(findLoadProblems(profile, [object('wing-locker')])).toEqual([
      { code: 'unknownStation', loadIndex: 0, stationId: 'wing-locker' },
    ]);
  });

  it.each([
    ['an object', object('tool-box')],
    ['a person', person('tool-box')],
  ])('reports %s on a station with a fixed weight', (_, load) => {
    expect(findLoadProblems(profile, [load])).toEqual([
      { code: 'fixedWeightStation', loadIndex: 0, stationId: 'tool-box' },
    ]);
  });

  it.each(['baggage-a', 'survival-kit'])(
    'reports a person on %s',
    (stationId) => {
      expect(findLoadProblems(profile, [person(stationId)])).toEqual([
        { code: 'personNotOnSeat', loadIndex: 0, stationId },
      ]);
    },
  );

  it('reports a second person on a single seat, not the first', () => {
    expect(
      findLoadProblems(profile, [person('pilot'), person('pilot')]),
    ).toEqual([{ code: 'tooManyPersons', loadIndex: 1, stationId: 'pilot' }]);
  });

  it('reports each person past a row’s seat count', () => {
    const loads = [
      person('rear'),
      object('rear'),
      person('rear'),
      person('rear'),
      person('rear', 0),
    ];
    expect(findLoadProblems(profile, loads)).toEqual([
      { code: 'tooManyPersons', loadIndex: 3, stationId: 'rear' },
      { code: 'tooManyPersons', loadIndex: 4, stationId: 'rear' },
    ]);
  });

  it('reports every problem together, in load order', () => {
    const loads = [
      person('pilot'),
      person('baggage-b'),
      object('tool-box'),
      person('pilot'),
      object('baggage-a'),
      object('nose-locker'),
    ];
    expect(findLoadProblems(profile, loads)).toEqual([
      { code: 'personNotOnSeat', loadIndex: 1, stationId: 'baggage-b' },
      { code: 'fixedWeightStation', loadIndex: 2, stationId: 'tool-box' },
      { code: 'tooManyPersons', loadIndex: 3, stationId: 'pilot' },
      { code: 'unknownStation', loadIndex: 5, stationId: 'nose-locker' },
    ]);
  });

  it('does not count a misplaced person against a seat cap', () => {
    expect(
      findLoadProblems(profile, [person('wing-locker'), person('pilot')]),
    ).toEqual([
      { code: 'unknownStation', loadIndex: 0, stationId: 'wing-locker' },
    ]);
  });

  it('leaves weight limits to the loading checks', () => {
    expect(findLoadProblems(profile, [object('baggage-b', 500)])).toEqual([]);
  });
});

describe('countPersons', () => {
  it('counts persons and skips objects', () => {
    expect(
      countPersons([person('pilot'), object('pilot'), person('rear')]),
    ).toBe(2);
  });

  it('counts a person of zero weight', () => {
    expect(countPersons([person('pilot', 0)])).toBe(1);
  });

  it('counts nobody in an empty list', () => {
    expect(countPersons([])).toBe(0);
  });
});
