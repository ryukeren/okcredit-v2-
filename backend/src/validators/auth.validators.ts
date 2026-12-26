import { z } from 'zod';

const usernameRule = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters.')
  .max(64, 'Username must be at most 64 characters.')
  .regex(/^[a-zA-Z0-9._@-]+$/, 'Username may contain letters, numbers, ".", "_", "-", or "@".')
  .transform((v) => v.toLowerCase());

const emailOptionalRule = z
  .string()
  .trim()
  .email('Invalid email address.')
  .max(255)
  .transform((v) => v.toLowerCase())
  .optional()
  .or(z.literal('').transform(() => undefined));

const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be at most 128 characters.');

export const registerOwnerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required.').max(120),
    businessName: z.string().trim().min(2, 'Business name is required.').max(160),
    username: usernameRule,
    email: emailOptionalRule,
    phone: z.string().trim().max(32).optional().or(z.literal('').transform(() => undefined)),
    password: passwordRule,
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(1, 'Username or email is required.').max(255).optional(),
    username: z.string().trim().min(1).max(255).optional(),
    email: z.string().trim().min(1).max(255).optional(),
    password: z.string().min(1, 'Password is required.').max(128),
  })
  .transform((data, ctx) => {
    const rawId = data.identifier ?? data.username ?? data.email;
    if (!rawId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Username or email is required.',
        path: ['identifier'],
      });
      return z.NEVER;
    }
    return {
      identifier: rawId.trim().toLowerCase(),
      password: data.password,
    };
  });

export type RegisterOwnerInput = z.infer<typeof registerOwnerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
