import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const handler = (_req, res) =>
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' },
  });

// Note: counters live in the memory of one server instance. On Vercel each
// warm function instance counts separately; use a shared store (e.g. Upstash
// Redis) or the Vercel Firewall if you need a strict global limit.

/** General API limit per IP. */
export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: env.RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});

/** Strict limit for credential endpoints (brute-force protection). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});
