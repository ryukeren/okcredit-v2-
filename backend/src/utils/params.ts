import { z } from 'zod';
import { BadRequestError } from './errors.js';

const uuidSchema = z.string().uuid();

export function parseUuidParam(raw: string | string[] | undefined, label = 'ID'): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${label} format.`, 'INVALID_UUID');
  }
  return parsed.data;
}
