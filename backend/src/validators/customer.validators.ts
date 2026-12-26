import { z } from 'zod';

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal('').transform(() => undefined));

const optionalEmail = z
  .string()
  .trim()
  .email('Invalid email address.')
  .max(255)
  .transform((v) => v.toLowerCase())
  .optional()
  .or(z.literal('').transform(() => undefined));

export const createCustomerSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required (min 2 characters).').max(160),
  contactPerson: optionalTrimmed(120),
  phone: optionalTrimmed(32),
  email: optionalEmail,
  address: optionalTrimmed(500),
  city: optionalTrimmed(80),
  state: optionalTrimmed(80),
  postalCode: optionalTrimmed(20),
  creditLimit: z.coerce
    .number()
    .min(0, 'Credit limit cannot be negative.')
    .max(999999999.99, 'Credit limit exceeds supported range.')
    .default(0),
  openingBalance: z.coerce
    .number()
    .min(0, 'Opening balance cannot be negative.')
    .max(999999999.99, 'Opening balance exceeds supported range.')
    .default(0),
  isActive: z.boolean().default(true),
});

export const updateCustomerSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required (min 2 characters).').max(160),
  contactPerson: optionalTrimmed(120),
  phone: optionalTrimmed(32),
  email: optionalEmail,
  address: optionalTrimmed(500),
  city: optionalTrimmed(80),
  state: optionalTrimmed(80),
  postalCode: optionalTrimmed(20),
  creditLimit: z.coerce
    .number()
    .min(0, 'Credit limit cannot be negative.')
    .max(999999999.99, 'Credit limit exceeds supported range.'),
  openingBalance: z.coerce
    .number()
    .min(0, 'Opening balance cannot be negative.')
    .max(999999999.99, 'Opening balance exceeds supported range.')
    .optional(),
  isActive: z.boolean().optional(),
});

export const updateCustomerStatusSchema = z.object({
  isActive: z.boolean(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type UpdateCustomerStatusInput = z.infer<typeof updateCustomerStatusSchema>;
