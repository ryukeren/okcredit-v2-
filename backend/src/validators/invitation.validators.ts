import { z } from 'zod';

export const createInvitationSchema = z.object({
  inviteeName: z.string().trim().min(2, 'Invitee name is required.').max(120),
  inviteeEmail: z
    .string()
    .trim()
    .email('Invalid email address.')
    .max(255)
    .transform((v) => v.toLowerCase())
    .optional()
    .or(z.literal('').transform(() => undefined)),
  inviteePhone: z.string().trim().max(32).optional().or(z.literal('').transform(() => undefined)),
  staffTitle: z.string().trim().min(2).max(60).default('Driver'),
  expiresInHours: z.coerce.number().int().min(1).max(168).optional(),
});

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(16, 'Invalid invitation token.').max(256),
    fullName: z.string().trim().min(2).max(120).optional(),
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters.')
      .max(64)
      .regex(/^[a-zA-Z0-9._@-]+$/, 'Username contains unsupported characters.')
      .transform((v) => v.toLowerCase()),
    email: z
      .string()
      .trim()
      .email('Invalid email address.')
      .max(255)
      .transform((v) => v.toLowerCase())
      .optional()
      .or(z.literal('').transform(() => undefined)),
    phone: z.string().trim().max(32).optional().or(z.literal('').transform(() => undefined)),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const updateStaffStatusSchema = z.object({
  isActive: z.boolean(),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type UpdateStaffStatusInput = z.infer<typeof updateStaffStatusSchema>;
