import { z } from 'zod';

export const PRODUCT_UNITS = [
  'pcs',
  'kg',
  'g',
  'L',
  'mL',
  'bag',
  'box',
  'pkg',
  'btl',
  'loaf',
  'carton',
  'dozen',
  'pack',
  'quintal',
  'ton',
] as const;

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal('').transform(() => undefined));

const skuRule = z
  .string()
  .trim()
  .min(1, 'SKU is required.')
  .max(64, 'SKU must be at most 64 characters.')
  .regex(/^[A-Za-z0-9._-]+$/, 'SKU may contain letters, numbers, ".", "_", or "-".')
  .transform((v) => v.toUpperCase());

export const createProductSchema = z.object({
  sku: skuRule,
  name: z.string().trim().min(2, 'Product name is required (min 2 characters).').max(160),
  description: optionalTrimmed(1000),
  category: optionalTrimmed(80),
  unit: z.enum(PRODUCT_UNITS, { errorMap: () => ({ message: 'Invalid product unit.' }) }).default('pcs'),
  sellingPrice: z.coerce
    .number()
    .min(0, 'Selling price cannot be negative.')
    .max(999999999.99),
  costPrice: z.coerce
    .number()
    .min(0, 'Cost price cannot be negative.')
    .max(999999999.99),
  initialStock: z.coerce.number().int('Initial stock must be a whole number.').min(0).default(0),
  minStockLevel: z.coerce.number().int('Minimum stock threshold must be a whole number.').min(0).default(10),
  isActive: z.boolean().default(true),
  initialNotes: optionalTrimmed(500),
});

export const updateProductSchema = z.object({
  sku: skuRule,
  name: z.string().trim().min(2, 'Product name is required (min 2 characters).').max(160),
  description: optionalTrimmed(1000),
  category: optionalTrimmed(80),
  unit: z.enum(PRODUCT_UNITS, { errorMap: () => ({ message: 'Invalid product unit.' }) }),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative.').max(999999999.99),
  costPrice: z.coerce.number().min(0, 'Cost price cannot be negative.').max(999999999.99),
  minStockLevel: z.coerce.number().int('Minimum stock threshold must be a whole number.').min(0),
  isActive: z.boolean().optional(),
});

export const updateProductStatusSchema = z.object({
  isActive: z.boolean(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
