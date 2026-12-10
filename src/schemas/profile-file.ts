import { z } from 'zod';

import { aircraftProfileSchema } from '@/schemas/aircraft-profile.js';
import { sourceCitationSchema } from '@/schemas/source-citation.js';

/** The profile file format this package reads and writes. */
export const profileFormatVersion = 1;

/** A profile as saved and shared: its format version, the sources it cites, and the profile. */
export const profileFileSchema = z.strictObject({
  formatVersion: z.literal(profileFormatVersion),
  sources: z.array(sourceCitationSchema).min(1),
  profile: aircraftProfileSchema,
});
export type ProfileFile = z.infer<typeof profileFileSchema>;
