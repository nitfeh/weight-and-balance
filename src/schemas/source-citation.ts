import { z } from 'zod';

/** The kind of document a profile's data comes from. `aircraftSpecification` is the TCDS of an aircraft certificated under the CARs. `other` is any other document, named in the citation's title. */
export const sourceDocumentSchema = z.enum([
  'tcds',
  'aircraftSpecification',
  'poh',
  'afm',
  'equipmentList',
  'weightAndBalanceRecord',
  'other',
]);
export type SourceDocument = z.infer<typeof sourceDocumentSchema>;

/** A part of a profile a citation can back. `emptyWeight` is basic empty weight, its arm, its lateral arm and the oil it includes; `maxWeights` is the weight limits: the ramp, takeoff, landing, zero-fuel and external-load gross maximums, the maximum landing weight line and the minimum weight; `cgEnvelopes` covers `isCgLimitedAtZeroFuel` too; `curtailments` is the curtailment on any CG envelope. */
export const profilePartSchema = z.enum([
  'emptyWeight',
  'emptyWeightCgRange',
  'maxWeights',
  'stations',
  'combinedLimits',
  'fuelTanks',
  'cgEnvelopes',
  'curtailments',
  'lateralEnvelopes',
  'meanAerodynamicChord',
  'gearRetractionMomentChange',
  'optionalEquipment',
  'burnSequence',
]);
export type ProfilePart = z.infer<typeof profilePartSchema>;

/** A document a profile's data comes from, and the parts of the profile it backs. `date` is the document's date, as `YYYY-MM-DD`. */
export const sourceCitationSchema = z.strictObject({
  document: sourceDocumentSchema,
  title: z.string().min(1),
  revision: z.string().min(1).optional(),
  date: z.iso.date().optional(),
  covers: z
    .array(profilePartSchema)
    .min(1)
    .refine((parts) => new Set(parts).size === parts.length),
});
export type SourceCitation = z.infer<typeof sourceCitationSchema>;
