import { z } from 'zod';

export const stockMovementActionSchema = z
  .object({
    productId: z.string().uuid('Invalid product ID.'),
    action: z.enum(['ADD', 'REDUCE', 'ADJUST']),
    quantity: z.coerce.number().int('Quantity must be an integer.'),
    notes: z
      .string()
      .trim()
      .max(500)
      .optional()
      .or(z.literal('').transform(() => undefined)),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'ADD' || val.action === 'REDUCE') {
      if (val.quantity <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${val.action} movement requires a positive quantity.`,
          path: ['quantity'],
        });
      }
    } else if (val.quantity === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Manual adjustment quantity cannot be 0.',
        path: ['quantity'],
      });
    }
  });

export const updateMinStockSchema = z.object({
  minStockLevel: z.coerce
    .number()
    .int('Minimum stock threshold must be a whole number.')
    .min(0, 'Threshold cannot be negative.')
    .max(1000000),
});

export type StockMovementActionInput = z.infer<typeof stockMovementActionSchema>;
export type UpdateMinStockInput = z.infer<typeof updateMinStockSchema>;
