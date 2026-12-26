import { z } from 'zod';

export const createOrderSchema = z.object({
  customerId: z.string().uuid('Invalid customer ID.'),
  items: z
    .array(
      z.object({
        productId: z.string().uuid('Invalid product ID.'),
        quantity: z.coerce.number().int('Quantity must be a whole number.').positive('Quantity must be at least 1.'),
      })
    )
    .min(1, 'Order must contain at least one product.'),
  discountAmount: z.coerce
    .number()
    .min(0, 'Discount cannot be negative.')
    .max(999999999.99)
    .default(0),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  scheduledAt: z
    .string()
    .datetime({ offset: true })
    .optional()
    .or(z.string().datetime().optional())
    .or(z.literal('').transform(() => undefined)),
  dueDate: z
    .string()
    .datetime({ offset: true })
    .optional()
    .or(z.string().datetime().optional())
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional())
    .or(z.literal('').transform(() => undefined)),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required (min 3 characters).').max(500),
  resolution: z.enum(['CREDIT_TO_BALANCE', 'REFUND_CUSTOMER']).optional(),
  refundMethod: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']).optional(),
  refundReference: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
