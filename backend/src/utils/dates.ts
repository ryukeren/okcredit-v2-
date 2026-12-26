import type { Request } from 'express';
import { BadRequestError } from './errors.js';

export function parseDateRangeQuery(req: Request): { dateFrom?: Date; dateTo?: Date } {
  let dateFrom: Date | undefined;
  let dateTo: Date | undefined;

  if (typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim()) {
    dateFrom = new Date(req.query.dateFrom.trim());
    if (Number.isNaN(dateFrom.getTime())) {
      throw new BadRequestError('Invalid dateFrom parameter.', 'INVALID_DATE');
    }
  }

  if (typeof req.query.dateTo === 'string' && req.query.dateTo.trim()) {
    const raw = req.query.dateTo.trim();
    dateTo = new Date(raw);
    if (Number.isNaN(dateTo.getTime())) {
      throw new BadRequestError('Invalid dateTo parameter.', 'INVALID_DATE');
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      dateTo.setUTCHours(23, 59, 59, 999);
    }
  }

  return { dateFrom, dateTo };
}
