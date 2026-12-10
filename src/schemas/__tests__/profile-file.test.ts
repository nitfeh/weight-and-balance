import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type ProfileFile,
  profileFileSchema,
  profileFormatVersion,
} from '@/weight-and-balance.js';

// TCDS A-675, Rev. 7 (Aeronca), p. 1: Model 50-C. The data sheet prints no
// empty weight: the 640 lb at +17, its weight and balance record, the
// envelope's lowest weight and the tank's 72 lb with none unusable are ours.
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

const a675File: ProfileFile = {
  formatVersion: 1,
  sources: [
    {
      document: 'tcds',
      title: 'Type Certificate Data Sheet No. A-675',
      revision: '7',
      date: '1989-10-02',
      covers: [
        'maxWeights',
        'stations',
        'fuelTanks',
        'cgEnvelopes',
        'emptyWeightCgRange',
      ],
    },
    {
      document: 'weightAndBalanceRecord',
      title: 'Weight and balance record',
      covers: ['emptyWeight'],
    },
  ],
  profile: a675,
};

describe('profileFileSchema', () => {
  it('is format version 1', () => {
    expect(profileFormatVersion).toBe(1);
  });

  it('accepts a profile file', () => {
    expect(profileFileSchema.parse(a675File)).toEqual(a675File);
  });

  it.each([
    ['no sources', { sources: [] }],
    ['format version 2', { formatVersion: 2 }],
    ['format version 0', { formatVersion: 0 }],
    ['a format version as a string', { formatVersion: '1' }],
    [
      'an invalid citation',
      { sources: [{ ...a675File.sources[0], covers: [] }] },
    ],
    ['an invalid profile', { profile: { ...a675, maxTakeoffWeight: -1150 } }],
    ['a misspelled key', { source: a675File.sources }],
  ])('rejects %s', (_, change) => {
    const file = { ...a675File, ...change };
    expect(profileFileSchema.safeParse(file).success).toBe(false);
  });

  it.each([['formatVersion'], ['sources'], ['profile']])(
    'rejects a file missing its %s',
    (key) => {
      const file = Object.fromEntries(
        Object.entries(a675File).filter(([name]) => name !== key),
      );
      expect(profileFileSchema.safeParse(file).success).toBe(false);
    },
  );
});
