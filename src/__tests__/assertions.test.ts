import { describe, expect, it } from 'vitest';

import {
  assertAmount,
  assertCategory,
  assertCgEnvelopes,
  assertDensityFits,
  assertFinite,
} from '@/assertions.js';

describe('assertAmount', () => {
  it.each([0, 1, 22.5])('accepts %s', (amount) => {
    expect(() => {
      assertAmount('Volume', amount);
    }).not.toThrow();
  });

  it.each([
    ['negative', -1],
    ['infinite', Infinity],
    ['NaN', Number.NaN],
  ])('refuses a %s amount, naming it', (_, amount) => {
    expect(() => {
      assertAmount('Weight', amount);
    }).toThrow(new RangeError(`Weight ${amount} is not zero or more`));
  });
});

describe('assertFinite', () => {
  it.each([0, -1, 22.5])('accepts %s', (value) => {
    expect(() => {
      assertFinite('CG arm', value);
    }).not.toThrow();
  });

  it.each([Number.NaN, Infinity, -Infinity])(
    'refuses %s, naming it',
    (value) => {
      expect(() => {
        assertFinite('CG arm', value);
      }).toThrow(new RangeError(`CG arm ${value} is not a finite number`));
    },
  );
});

describe('assertDensityFits', () => {
  it('accepts a density in the profile weight unit', () => {
    expect(() => {
      assertDensityFits(
        { weightUnit: 'lb' },
        { weightUnit: 'lb', volumeUnit: 'usGallon' },
      );
    }).not.toThrow();
  });

  it('refuses a density in another weight unit', () => {
    expect(() => {
      assertDensityFits(
        { weightUnit: 'kg' },
        { weightUnit: 'lb', volumeUnit: 'usQuart' },
      );
    }).toThrow(
      new RangeError(
        "Density is in lb per usQuart; the profile's weight unit is kg",
      ),
    );
  });
});

describe('assertCategory', () => {
  const profile = {
    cgEnvelopes: [
      {
        category: 'normal',
        forwardLimits: [{ weight: 2550, arm: 35 }],
        aftLimits: [{ weight: 2550, arm: 47 }],
      },
    ],
  };

  it('accepts a category with an envelope', () => {
    expect(() => {
      assertCategory(profile, 'normal');
    }).not.toThrow();
  });

  it('refuses a category with none, naming it', () => {
    expect(() => {
      assertCategory(profile, 'utility');
    }).toThrow(new RangeError('No envelope in category "utility"'));
  });

  it('refuses no category on a profile with envelopes', () => {
    expect(() => {
      assertCategory(profile, undefined);
    }).toThrow(new RangeError('The profile has CG envelopes; give a category'));
  });

  // FAA-H-8083-1B p. 1-6: a weight-shift-control aircraft has no CG range.
  it('accepts no category on a profile with no CG range', () => {
    expect(() => {
      assertCategory(
        { aircraftCategory: 'weightShiftControl', cgEnvelopes: [] },
        undefined,
      );
    }).not.toThrow();
  });

  it('refuses a category on a profile with no envelope', () => {
    expect(() => {
      assertCategory(
        { aircraftCategory: 'weightShiftControl', cgEnvelopes: [] },
        'normal',
      );
    }).toThrow(new RangeError('No envelope in category "normal"'));
  });

  it('refuses no category on an aircraft that has a CG range', () => {
    expect(() => {
      assertCategory(
        { aircraftCategory: 'airplane', cgEnvelopes: [] },
        undefined,
      );
    }).toThrow(
      new RangeError(
        'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
      ),
    );
  });
});

describe('assertCgEnvelopes', () => {
  const noRange = new RangeError(
    'The profile has no CG envelope, and its aircraft is not one that may have no CG range',
  );

  // FAA-H-8083-1B p. 1-6: weight-shift-control aircraft, powered parachutes and balloons.
  it.each([
    [{ aircraftCategory: 'weightShiftControl' }],
    [{ aircraftCategory: 'poweredParachute' }],
    [{ aircraftCategory: 'lighterThanAir', lighterThanAirClass: 'balloon' }],
  ] as const)('accepts no envelope on %o', (aircraft) => {
    expect(() => {
      assertCgEnvelopes({ ...aircraft, cgEnvelopes: [] });
    }).not.toThrow();
  });

  it.each([
    [{}],
    [{ aircraftCategory: 'airplane' }],
    [{ aircraftCategory: 'rotorcraft' }],
    [{ aircraftCategory: 'glider' }],
    [{ aircraftCategory: 'poweredLift' }],
    [{ aircraftCategory: 'lighterThanAir' }],
    [{ aircraftCategory: 'lighterThanAir', lighterThanAirClass: 'airship' }],
    [{ aircraftCategory: 'airplane', lighterThanAirClass: 'balloon' }],
  ] as const)('refuses no envelope on %o', (aircraft) => {
    expect(() => {
      assertCgEnvelopes({ ...aircraft, cgEnvelopes: [] });
    }).toThrow(noRange);
  });

  it('accepts envelopes on any aircraft', () => {
    expect(() => {
      assertCgEnvelopes({
        aircraftCategory: 'airplane',
        cgEnvelopes: [
          {
            category: 'normal',
            forwardLimits: [{ weight: 2550, arm: 35 }],
            aftLimits: [{ weight: 2550, arm: 47 }],
          },
        ],
      });
    }).not.toThrow();
  });
});
