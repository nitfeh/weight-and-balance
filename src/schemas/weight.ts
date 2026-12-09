import { z } from 'zod';

/** A weight limit: a positive number. */
export const weightSchema = z.number().positive();
