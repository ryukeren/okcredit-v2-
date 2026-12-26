import { z } from 'zod';

export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'] as const;

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal('').transform(() => undefined));

const optionalIsoDate = z
  .string()
  .datetime({ offset: true })
  .optional()
  .or(z.string().datetime().optional())
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional())
  .or(z.literal('').transform(() => undefined));

const allocationLineSchema = z.object({
  orderId: z.string().uuid('Invalid order ID in allocations.'),
  amount: z.coerce
    .number()
    .positive('Allocated amount must be greater than 0.')
    .max(999999999.99),
});

export const recordPaymentSchema = z
  .object({
    customerId: z.string().uuid('Invalid customer ID.'),
    amount: z.coerce
      .number()
      .positive('Payment amount must be greater than 0.')
      .max(999999999.99, 'Payment amount exceeds supported range.'),
    paymentMethod: z.enum(PAYMENT_METHODS, {
      errorMap: () => ({ message: 'Invalid payment method.' }),
    }),
    paymentReference: optionalTrimmed(120),
    notes: optionalTrimmed(500),
    paymentDate: optionalIsoDate,
    isAdvancePayment: z.boolean().default(false),
    allocationMode: z.enum(['MANUAL', 'FIFO', 'UNALLOCATED']).default('MANUAL'),
    allocations: z.array(allocationLineSchema).default([]),
    idempotencyKey: optionalTrimmed(128),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    for (const line of val.allocations) {
      if (seen.has(line.orderId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate orderId in allocations is not allowed.',
          path: ['allocations'],
        });
        break;
      }
      seen.add(line.orderId);
    }
  });

export const allocatePaymentSchema = z
  .object({
    allocations: z
      .array(allocationLineSchema)
      .min(1, 'Provide at least one order allocation.'),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    for (const line of val.allocations) {
      if (seen.has(line.orderId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate orderId in allocations is not allowed.',
          path: ['allocations'],
        });
        break;
      }
      seen.add(line.orderId);
    }
  });

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type AllocatePaymentInput = z.infer<typeof allocatePaymentSchema>;
