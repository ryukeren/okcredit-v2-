import type { Response } from 'express';
import { env } from '../config/env.js';

function getSessionCookieOptions() {
  const sameSite = env.COOKIE_SAME_SITE ?? 'lax';
  // SameSite=None requires Secure=true in modern browsers.
  const secure = sameSite === 'none' ? true : (env.COOKIE_SECURE ?? env.NODE_ENV === 'production');

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
  } as const;
}

/**
 * Sets the HTTP-only server-managed session cookie with consistent security attributes.
 */
export function setSessionCookie(res: Response, rawToken: string, expiresAt: Date): void {
  res.cookie(env.SESSION_COOKIE_NAME, rawToken, {
    ...getSessionCookieOptions(),
    expires: expiresAt,
  });
}

/**
 * Clears the session cookie using matching path and security flags.
 */
export function clearSessionCookie(res: Response): void {
  res.clearCookie(env.SESSION_COOKIE_NAME, getSessionCookieOptions());
}
