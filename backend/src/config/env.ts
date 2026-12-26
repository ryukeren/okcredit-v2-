import 'dotenv/config';
import { z } from 'zod';

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  TEST_DATABASE_URL: z.string().optional(),
  RUNTIME_DATABASE_URL: z.string().optional(),
  RUNTIME_TEST_DATABASE_URL: z.string().optional(),
  SESSION_COOKIE_NAME: z.string().min(1).default('okcredit_sid'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24),
  SESSION_SECRET: z
    .string()
    .min(16, 'SESSION_SECRET must be at least 16 characters')
    .default('dev_session_secret_change_in_prod'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  INVITE_TTL_HOURS: z.coerce.number().int().positive().default(48),
});

const envSchema = rawEnvSchema.superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production') {
    if (
      data.SESSION_SECRET.length < 32 ||
      data.SESSION_SECRET === 'dev_session_secret_change_in_prod' ||
      data.SESSION_SECRET === 'change_this_to_a_long_random_dev_secret'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'Production requires a strong SESSION_SECRET of at least 32 characters.',
      });
    }
    if (data.FRONTEND_ORIGIN.trim() === '*') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['FRONTEND_ORIGIN'],
        message: 'Wildcard CORS origin is forbidden in production.',
      });
    }
  }
  if (data.COOKIE_SAME_SITE === 'none' && data.COOKIE_SECURE === false) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['COOKIE_SECURE'],
      message: 'COOKIE_SAME_SITE=none requires COOKIE_SECURE=true.',
    });
  }
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides: Record<string, string | undefined> = {}): AppEnv {
  const merged = { ...process.env, ...overrides };
  return envSchema.parse(merged);
}

export const env = loadEnv();
