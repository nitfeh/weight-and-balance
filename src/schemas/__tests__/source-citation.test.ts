import { describe, expect, it } from 'vitest';

import {
  type SourceCitation,
  sourceCitationSchema,
  sourceDocumentSchema,
} from '@/weight-and-balance.js';

// TCDS A-675, Revision 7, October 2, 1989 (Aeronca).
const tcds: SourceCitation = {
  document: 'tcds',
  title: 'Type Certificate Data Sheet No. A-675',
  revision: '7',
  date: '1989-10-02',
  covers: ['maxWeights', 'stations', 'fuelTanks', 'cgEnvelopes'],
};

describe('sourceCitationSchema', () => {
  it('accepts a citation', () => {
    expect(sourceCitationSchema.parse(tcds)).toEqual(tcds);
  });

  it.each(sourceDocumentSchema.options.map((document) => [document]))(
    'accepts a %s',
    (document) => {
      const citation = { ...tcds, document };
      expect(sourceCitationSchema.parse(citation)).toEqual(citation);
    },
  );

  it('accepts a citation with no revision or date', () => {
    const citation: SourceCitation = {
      document: 'weightAndBalanceRecord',
      title: 'Weight and balance record',
      covers: ['emptyWeight'],
    };
    expect(sourceCitationSchema.parse(citation)).toEqual(citation);
  });

  it('accepts every part of a profile', () => {
    const citation: SourceCitation = {
      ...tcds,
      covers: [
        'emptyWeight',
        'emptyWeightCgRange',
        'maxWeights',
        'stations',
        'combinedLimits',
        'fuelTanks',
        'cgEnvelopes',
        'meanAerodynamicChord',
        'optionalEquipment',
      ],
    };
    expect(sourceCitationSchema.parse(citation)).toEqual(citation);
  });

  it.each([
    ['an empty title', { title: '' }],
    ['an empty revision', { revision: '' }],
    ['an unknown document', { document: 'manual' }],
    ['a date that is not ISO', { date: '10/02/1989' }],
    ['a month that does not exist', { date: '1989-13-02' }],
    ['a date with a time', { date: '1989-10-02T00:00:00Z' }],
    ['no parts', { covers: [] }],
    ['a part twice', { covers: ['stations', 'stations'] }],
    ['an unknown part', { covers: ['units'] }],
    ['a misspelled key', { revison: '7' }],
  ])('rejects %s', (_, change) => {
    const citation = { ...tcds, ...change };
    expect(sourceCitationSchema.safeParse(citation).success).toBe(false);
  });

  it.each([['document'], ['title'], ['covers']])(
    'rejects a citation missing its %s',
    (key) => {
      const citation = Object.fromEntries(
        Object.entries(tcds).filter(([name]) => name !== key),
      );
      expect(sourceCitationSchema.safeParse(citation).success).toBe(false);
    },
  );
});
