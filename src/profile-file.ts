import type { z } from 'zod';

import {
  type ProfileProblem,
  type ProfileProblemSeverity,
  findProfileProblems,
  hasProfileErrors,
} from '@/profile-problems.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import {
  type ProfileFile,
  profileFileSchema,
  profileFormatVersion,
} from '@/schemas/profile-file.js';
import {
  type ProfilePart,
  profilePartSchema,
} from '@/schemas/source-citation.js';

/** A profile file read and valid by its schema. `hasErrors` is true when `findProfileFileProblems` finds an error-level problem, so the profile shouldn't be used to judge a loading until it is fixed. */
export interface ParsedProfileFile {
  status: 'parsed';
  file: ProfileFile;
  hasErrors: boolean;
}

/** A profile file in a format newer than this package reads. */
export interface UnsupportedProfileFormatVersion {
  status: 'unsupportedFormatVersion';
  formatVersion: number;
}

/** A profile file the schema rejects. */
export interface InvalidProfileFile {
  status: 'invalid';
  error: z.ZodError;
}

/** The outcome of reading a profile file. */
export type ProfileFileParseResult =
  ParsedProfileFile | UnsupportedProfileFormatVersion | InvalidProfileFile;

/** Reads a profile file. A `formatVersion` that is an integer above `profileFormatVersion` is reported as unsupported before anything else is checked; any other mistake, a bad version included, is `invalid`. A file the schema accepts is `parsed`, with `hasErrors` set when its profile has an error-level problem. Never throws. */
export function parseProfileFile(input: unknown): ProfileFileParseResult {
  const formatVersion = findFormatVersion(input);
  if (
    formatVersion !== undefined &&
    Number.isInteger(formatVersion) &&
    formatVersion > profileFormatVersion
  ) {
    return { status: 'unsupportedFormatVersion', formatVersion };
  }

  const result = profileFileSchema.safeParse(input);
  return result.success
    ? {
        status: 'parsed',
        file: result.data,
        hasErrors: hasProfileErrors(findProfileFileProblems(result.data)),
      }
    : { status: 'invalid', error: result.error };
}

function findFormatVersion(input: unknown): number | undefined {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('formatVersion' in input)
  ) {
    return undefined;
  }
  const { formatVersion } = input;
  return typeof formatVersion === 'number' ? formatVersion : undefined;
}

/** A part of the profile that holds data and that no citation in the file covers. Always a warning. */
export interface UncitedPartProblem {
  code: 'uncitedPart';
  severity: ProfileProblemSeverity;
  part: ProfilePart;
}

/** A problem with a profile file: one of its profile's problems, or a part of it no citation covers. */
export type ProfileFileProblem = ProfileProblem | UncitedPartProblem;

/** Returns every problem with a profile file: its profile's problems as `findProfileProblems` lists them, then each part of the profile that holds data and that no citation covers, in the order `profilePartSchema` lists parts. Empty weight, maximum weights and CG envelopes always hold data; stations, fuel tanks, combined limits and optional equipment when the list has an item; the empty-weight CG range, the mean aerodynamic chord, the gear retraction moment change and the burn sequence when there is one; curtailments when any CG envelope has one. An empty list means none was found. */
export function findProfileFileProblems(
  file: ProfileFile,
): ProfileFileProblem[] {
  const cited = new Set(file.sources.flatMap(({ covers }) => covers));

  return [
    ...findProfileProblems(file.profile),
    ...profilePartSchema.options
      .filter((part) => hasData(file.profile, part) && !cited.has(part))
      .map((part): UncitedPartProblem => ({
        code: 'uncitedPart',
        severity: 'warning',
        part,
      })),
  ];
}

function hasData(profile: AircraftProfile, part: ProfilePart): boolean {
  switch (part) {
    case 'emptyWeight':
    case 'maxWeights':
    case 'cgEnvelopes':
      return true;
    case 'emptyWeightCgRange':
      return profile.emptyWeightCgRange !== undefined;
    case 'stations':
      return profile.stations.length > 0;
    case 'fuelTanks':
      return profile.fuelTanks.length > 0;
    case 'combinedLimits':
      return (profile.combinedLimits ?? []).length > 0;
    case 'meanAerodynamicChord':
      return profile.meanAerodynamicChord !== undefined;
    case 'gearRetractionMomentChange':
      return profile.gearRetractionMomentChange !== undefined;
    case 'optionalEquipment':
      return (profile.optionalEquipment ?? []).length > 0;
    case 'burnSequence':
      return profile.burnSequence !== undefined;
    case 'lateralEnvelopes':
      return (profile.lateralEnvelopes ?? []).length > 0;
    case 'curtailments':
      return profile.cgEnvelopes.some(
        ({ curtailment }) => curtailment !== undefined,
      );
  }
}
