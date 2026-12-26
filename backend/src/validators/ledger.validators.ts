import { z } from 'zod';

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal('').transform(() => undefined));

export const ledgerAdjustmentSchema = z.object({
  entryType: z.enum(['CREDIT_NOTE', 'DEBIT_ADJUSTMENT', 'REVERSAL']),
  direction: z.enum(['DEBIT', 'CREDIT']).optional(),
  amount: z.coerce
    .number()
    .positive('Adjustment amount must be greater than 0.')
    .max(999999999.99, 'Adjustment amount exceeds supported range.'),
  description: z.string().trim().min(3, 'Description is required (min 3 characters).').max(500),
  referenceNumber: optionalTrimmed(64),
  referenceId: optionalTrimmed(64),
  idempotencyKey: optionalTrimmed(128),
});

export type LedgerAdjustmentInput = z.infer<typeof ledgerAdjustmentSchema>;
