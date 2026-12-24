import { describe, expect, it } from 'vitest';

import {
  type AircraftProfile,
  type ProfileFile,
  type SourceCitation,
  type UncitedPartProblem,
  findProfileFileProblems,
  findProfileProblems,
  parseProfileFile,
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

// TCDS A-675, Revision 7, October 2, 1989.
const tcds: SourceCitation = {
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
};

const a675File: ProfileFile = {
  formatVersion: 1,
  sources: [
    tcds,
    {
      document: 'weightAndBalanceRecord',
      title: 'Weight and balance record',
      covers: ['emptyWeight'],
    },
  ],
  profile: a675,
};

function findIssuePaths(input: unknown): PropertyKey[][] {
  const result = parseProfileFile(input);
  if (result.status !== 'invalid') {
    throw new Error(`expected invalid, got ${result.status}`);
  }
  return result.error.issues.map(({ path }) => path);
}

describe('parseProfileFile', () => {
  it('reads a profile file', () => {
    expect(parseProfileFile(a675File)).toEqual({
      status: 'parsed',
      file: a675File,
      hasErrors: false,
    });
  });

  it('says when the profile has an error-level problem', () => {
    // Ours: a combined limit naming a station A-675 doesn't have.
    const file: ProfileFile = {
      ...a675File,
      profile: {
        ...a675,
        combinedLimits: [
          { id: 'cabin', stationIds: ['seats', 'bagage'], maxWeight: 400 },
        ],
      },
    };
    expect(parseProfileFile(file)).toEqual({
      status: 'parsed',
      file,
      hasErrors: true,
    });
  });

  it('gives a profile the checks take as it is', () => {
    const result = parseProfileFile(a675File);
    if (result.status !== 'parsed') {
      throw new Error(`expected parsed, got ${result.status}`);
    }
    expect(findProfileProblems(result.file.profile)).toEqual(
      findProfileProblems(a675),
    );
  });

  it.each([[2], [17]])(
    'reports format version %s as unsupported',
    (formatVersion) => {
      expect(parseProfileFile({ ...a675File, formatVersion })).toEqual({
        status: 'unsupportedFormatVersion',
        formatVersion,
      });
    },
  );

  it('reports a newer format version before any other mistake', () => {
    expect(parseProfileFile({ formatVersion: 2, profile: 'anything' })).toEqual(
      { status: 'unsupportedFormatVersion', formatVersion: 2 },
    );
  });

  it.each([['1'], [0], [-1], [1.5], [Number.NaN], [null]])(
    'rejects format version %s',
    (formatVersion) => {
      expect(findIssuePaths({ ...a675File, formatVersion })).toEqual([
        ['formatVersion'],
      ]);
    },
  );

  it('rejects a file with no format version', () => {
    const file: Partial<ProfileFile> = { ...a675File };
    delete file.formatVersion;
    expect(findIssuePaths(file)).toEqual([['formatVersion']]);
  });

  it('rejects a file with no sources', () => {
    const result = parseProfileFile({ ...a675File, sources: [] });
    expect(result.status).toBe('invalid');
    if (result.status === 'invalid') {
      expect(result.error.issues).toMatchObject([
        { path: ['sources'], code: 'too_small' },
      ]);
    }
  });

  it('rejects a citation that covers a part twice', () => {
    const file = {
      ...a675File,
      sources: [{ ...tcds, covers: ['stations', 'stations'] }],
    };
    expect(findIssuePaths(file)).toEqual([['sources', 0, 'covers']]);
  });

  it('rejects a citation dated other than YYYY-MM-DD', () => {
    const file = { ...a675File, sources: [{ ...tcds, date: '10/02/1989' }] };
    expect(findIssuePaths(file)).toEqual([['sources', 0, 'date']]);
  });

  it('rejects an invalid profile', () => {
    const file = {
      ...a675File,
      profile: { ...a675, maxTakeoffWeight: -1150 },
    };
    expect(findIssuePaths(file)).toEqual([['profile', 'maxTakeoffWeight']]);
  });

  it.each([
    ['null', null],
    ['an array', [a675File]],
    ['a string', JSON.stringify(a675File)],
    ['a number', 1],
  ])('rejects %s', (_, input) => {
    expect(findIssuePaths(input)).toEqual([[]]);
  });
});

function uncited(part: UncitedPartProblem['part']): UncitedPartProblem {
  return { code: 'uncitedPart', severity: 'warning', part };
}

describe('findProfileFileProblems', () => {
  it('finds nothing when every part with data is cited', () => {
    expect(findProfileProblems(a675)).toEqual([]);
    expect(findProfileFileProblems(a675File)).toEqual([]);
  });

  it('finds the empty weight uncited without its weight and balance record', () => {
    expect(findProfileFileProblems({ ...a675File, sources: [tcds] })).toEqual([
      uncited('emptyWeight'),
    ]);
  });

  it('finds a curtailment uncited until the operator program is cited', () => {
    const [envelope] = a675.cgEnvelopes;
    if (envelope === undefined) {
      throw new RangeError('No envelope');
    }
    const curtailed: ProfileFile = {
      ...a675File,
      profile: {
        ...a675,
        cgEnvelopes: [
          { ...envelope, curtailment: { forwardMoment: 100, aftMoment: 100 } },
        ],
      },
    };
    expect(findProfileFileProblems(curtailed)).toEqual([
      uncited('curtailments'),
    ]);
    expect(
      findProfileFileProblems({
        ...curtailed,
        sources: [
          ...curtailed.sources,
          {
            document: 'other',
            title: 'Weight and balance control program',
            covers: ['curtailments'],
          },
        ],
      }),
    ).toEqual([]);
  });

  it('lists uncited parts in part order', () => {
    const file: ProfileFile = {
      ...a675File,
      sources: [{ ...tcds, covers: ['cgEnvelopes'] }],
    };
    expect(findProfileFileProblems(file)).toEqual([
      uncited('emptyWeight'),
      uncited('emptyWeightCgRange'),
      uncited('maxWeights'),
      uncited('stations'),
      uncited('fuelTanks'),
    ]);
  });

  // Ours: A-675 marked a weight-shift-control aircraft with no CG range. The
  // empty list states something its source must back.
  it('finds no CG envelopes uncited', () => {
    const file: ProfileFile = {
      ...a675File,
      sources: [
        {
          ...tcds,
          covers: tcds.covers.filter((part) => part !== 'cgEnvelopes'),
        },
        ...a675File.sources.slice(1),
      ],
      profile: {
        ...a675,
        aircraftCategory: 'weightShiftControl',
        cgEnvelopes: [],
      },
    };
    expect(findProfileFileProblems(file)).toEqual([uncited('cgEnvelopes')]);
  });

  it('counts a part cited by any citation', () => {
    const file: ProfileFile = {
      ...a675File,
      sources: [
        { ...tcds, covers: ['cgEnvelopes', 'maxWeights'] },
        { ...tcds, covers: ['stations', 'fuelTanks'] },
        { ...tcds, covers: ['emptyWeightCgRange', 'emptyWeight'] },
      ],
    };
    expect(findProfileFileProblems(file)).toEqual([]);
  });

  it('skips parts that hold no data', () => {
    // Ours: A-675 with no empty-weight CG range, no tank, and empty combined
    // limits and optional equipment, marked a glider so no tank is expected.
    const profile: AircraftProfile = {
      ...a675,
      aircraftCategory: 'glider',
      fuelTanks: [],
      combinedLimits: [],
      optionalEquipment: [],
    };
    delete profile.emptyWeightCgRange;
    const file: ProfileFile = {
      ...a675File,
      sources: [{ ...tcds, covers: ['cgEnvelopes', 'maxWeights', 'stations'] }],
      profile,
    };
    expect(findProfileFileProblems(file)).toEqual([uncited('emptyWeight')]);
  });

  it('finds an uncited mean aerodynamic chord', () => {
    // Ours: A-675 given FAA Fig. 7-6's LEMAC and MAC.
    const profile: AircraftProfile = {
      ...a675,
      meanAerodynamicChord: { leadingEdgeArm: 25.98, length: 58 },
    };
    const file: ProfileFile = { ...a675File, profile };
    expect(findProfileFileProblems(file)).toEqual([
      uncited('meanAerodynamicChord'),
    ]);

    const cited: ProfileFile = {
      ...file,
      sources: [...file.sources, { ...tcds, covers: ['meanAerodynamicChord'] }],
    };
    expect(findProfileFileProblems(cited)).toEqual([]);
  });

  it('reads a maximum landing weight line as part of the maximum weights', () => {
    // Ours: A-675 given a line from 1,100 lb at 13.4 in to 1,150 lb at
    // 20.7 in.
    const profile: AircraftProfile = {
      ...a675,
      maxLandingWeightLine: [
        { arm: 13.4, weight: 1100 },
        { arm: 20.7, weight: 1150 },
      ],
    };
    const file: ProfileFile = { ...a675File, profile };
    expect(parseProfileFile(file)).toEqual({
      status: 'parsed',
      file,
      hasErrors: false,
    });
    expect(findProfileFileProblems(file)).toEqual([]);

    const withoutMaxWeights: ProfileFile = {
      ...file,
      sources: file.sources.map((source) => ({
        ...source,
        covers: source.covers.filter((part) => part !== 'maxWeights'),
      })),
    };
    expect(findProfileFileProblems(withoutMaxWeights)).toEqual([
      uncited('maxWeights'),
    ]);
  });

  it('finds an uncited gear retraction moment change', () => {
    // Ours: A-675 given the Cessna R182 POH's +3,052 lb-in (p. 2-7).
    const profile: AircraftProfile = {
      ...a675,
      gearRetractionMomentChange: 3052,
    };
    const file: ProfileFile = { ...a675File, profile };
    expect(findProfileFileProblems(file)).toEqual([
      uncited('gearRetractionMomentChange'),
    ]);

    const cited: ProfileFile = {
      ...file,
      sources: [
        ...file.sources,
        { ...tcds, covers: ['gearRetractionMomentChange'] },
      ],
    };
    expect(findProfileFileProblems(cited)).toEqual([]);
  });

  it('finds uncited combined limits and optional equipment', () => {
    // TCDS A-675, p. 4: Item 106(a), an oil filter, 4 lb at -19. The 400 lb
    // cabin limit across the seats and baggage is ours.
    const profile: AircraftProfile = {
      ...a675,
      combinedLimits: [
        { id: 'cabin', stationIds: ['seats', 'baggage'], maxWeight: 400 },
      ],
      optionalEquipment: [
        { id: 'oil-filter', weight: 4, arm: -19, inBasicEmptyWeight: false },
      ],
    };
    const file: ProfileFile = { ...a675File, profile };
    expect(findProfileFileProblems(file)).toEqual([
      uncited('combinedLimits'),
      uncited('optionalEquipment'),
    ]);

    const withEquipmentList: ProfileFile = {
      ...file,
      sources: [
        ...file.sources,
        {
          document: 'equipmentList',
          title: 'Type Certificate Data Sheet No. A-675, Equipment',
          covers: ['optionalEquipment'],
        },
      ],
    };
    expect(findProfileFileProblems(withEquipmentList)).toEqual([
      uncited('combinedLimits'),
    ]);
  });

  it('finds an uncited burn sequence', () => {
    // TCDS A-675, p. 4: Item 312(a), a 5 gal aux tank at +48. The 30 lb, the
    // sequence and the handbook citation are ours.
    const profile: AircraftProfile = {
      ...a675,
      fuelTanks: [
        ...a675.fuelTanks,
        { id: 'aux', arm: 48, capacity: 30, unusableFuel: 0 },
      ],
      burnSequence: [{ tankIds: ['aux'] }, { tankIds: ['main'] }],
    };
    const file: ProfileFile = { ...a675File, profile };
    expect(findProfileFileProblems(file)).toEqual([uncited('burnSequence')]);

    const withHandbook: ProfileFile = {
      ...file,
      sources: [
        ...file.sources,
        {
          document: 'poh',
          title: 'Owner’s manual',
          covers: ['burnSequence'],
        },
      ],
    };
    expect(findProfileFileProblems(withHandbook)).toEqual([]);
  });

  it("lists the profile's own problems first", () => {
    // Ours: an empty CG of +22, aft of the empty-weight CG range.
    const profile: AircraftProfile = { ...a675, basicEmptyArm: 22 };
    const profileProblems = findProfileProblems(profile);
    expect(profileProblems).not.toEqual([]);

    const file: ProfileFile = { ...a675File, sources: [tcds], profile };
    expect(findProfileFileProblems(file)).toEqual([
      ...profileProblems,
      uncited('emptyWeight'),
    ]);
  });
});

describe('findProfileFileProblems: lateral envelopes', () => {
  it('finds uncited lateral envelopes', () => {
    // Ours: A-675 given lateral data and a ±3 in lateral envelope.
    const profile: AircraftProfile = {
      ...a675,
      basicEmptyLateralArm: 0,
      stations: a675.stations.map((station) => ({
        ...station,
        lateralArm: 0,
      })),
      fuelTanks: a675.fuelTanks.map((tank) => ({ ...tank, lateralArm: 0 })),
      lateralEnvelopes: [
        {
          category: 'normal',
          bands: [
            {
              maxWeight: 1150,
              leftLimits: [{ arm: 17, lateralArm: -3 }],
              rightLimits: [{ arm: 17, lateralArm: 3 }],
            },
          ],
        },
      ],
    };
    const file: ProfileFile = { ...a675File, profile };
    expect(findProfileFileProblems(file)).toEqual([
      uncited('lateralEnvelopes'),
    ]);

    const cited: ProfileFile = {
      ...file,
      sources: [...file.sources, { ...tcds, covers: ['lateralEnvelopes'] }],
    };
    expect(findProfileFileProblems(cited)).toEqual([]);
  });
});
