import { describe, expect, it } from 'vitest';

import {
  type AdverseLoadingOptions,
  adverseLoadingOptionsSchema,
} from '../../weight-and-balance.js';

// FAA-H-8083-1B, Fig. 7-6 (p. 7-6): the pilot in the front seats, METO
// horsepower 230.
const fig76: AdverseLoadingOptions = {
  pilotStationId: 'front',
  metoHorsepower: 230,
};

describe('adverseLoadingOptionsSchema', () => {
  it('accepts a pilot station alone', () => {
    const options = { pilotStationId: 'front' };
    expect(adverseLoadingOptionsSchema.parse(options)).toEqual(options);
  });

  it('accepts METO horsepower', () => {
    expect(adverseLoadingOptionsSchema.parse(fig76)).toEqual(fig76);
  });

  it('accepts every field but METO horsepower', () => {
    const options = {
      pilotStationId: 'front',
      occupantWeight: 170,
      minimumFuel: 115,
      rule: 'everyCombination',
    };
    expect(adverseLoadingOptionsSchema.parse(options)).toEqual(options);
  });

  it('accepts no minimum fuel', () => {
    const options = { pilotStationId: 'front', minimumFuel: 0 };
    expect(adverseLoadingOptionsSchema.parse(options)).toEqual(options);
  });

  it.each([
    ['both minimum fuel and METO horsepower', { ...fig76, minimumFuel: 115 }],
    ['an empty pilot station id', { ...fig76, pilotStationId: '' }],
    ['a missing pilot station id', { metoHorsepower: 230 }],
    ['a zero occupant weight', { ...fig76, occupantWeight: 0 }],
    ['a negative minimum fuel', { pilotStationId: 'front', minimumFuel: -1 }],
    ['a zero METO horsepower', { ...fig76, metoHorsepower: 0 }],
    ['an unknown rule', { ...fig76, rule: 'heaviestFirst' }],
    ['a misspelled key', { ...fig76, ocupantWeight: 170 }],
  ])('rejects %s', (_, options) => {
    expect(adverseLoadingOptionsSchema.safeParse(options).success).toBe(false);
  });
});
