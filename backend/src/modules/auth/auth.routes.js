import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { authLimiter } from '../../middleware/rateLimit.js';
import { created, ok } from '../../lib/http.js';
import { isValidDate } from '../../lib/time.js';
import { env } from '../../config/env.js';
import * as auth from './auth.service.js';

const router = Router();
const REFRESH_COOKIE = 'refresh_token';

const cookieOptions = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'lax',
  path: '/api/auth',
});

const setRefreshCookie = (res, session) =>
  res.cookie(REFRESH_COOKIE, session.refreshToken, { ...cookieOptions(), expires: session.refreshExpiresAt });

const sessionResponse = (session) => ({ accessToken: session.accessToken, user: session.user });
const meta = (req) => ({ userAgent: req.headers['user-agent'], ip: req.ip });

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');

export const nameSchema = (label) => z.string().trim().min(1, `${label} is required`).max(60);
export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid e-mail address').max(254);
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{6,17}$/, 'Enter a valid phone number');

const registerSchema = z.object({
  firstName: nameSchema('First name'),
  lastName: nameSchema('Last name'),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Password is required').max(200) });

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const profileSchema = z.object({
  firstName: nameSchema('First name'),
  lastName: nameSchema('Last name'),
  phone: phoneSchema,
  dateOfBirth: z
    .union([z.literal(''), z.string().refine(isValidDate, 'Enter a valid date')])
    .nullish()
    .transform((v) => v || null)
    .refine((v) => !v || new Date(v) <= new Date(), 'Date of birth cannot be in the future'),
  gender: z.enum(['Male', 'Female', 'Other']).nullish(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullish(),
  address: optionalText(500),
  bio: optionalText(2000).optional(),
});

router.post('/register', authLimiter, validate({ body: registerSchema }), async (req, res) => {
  const session = await auth.register(req.valid.body, meta(req));
  setRefreshCookie(res, session);
  created(res, sessionResponse(session));
});

router.post('/login', authLimiter, validate({ body: loginSchema }), async (req, res) => {
  const session = await auth.login(req.valid.body, meta(req));
  setRefreshCookie(res, session);
  ok(res, sessionResponse(session));
});

router.post('/refresh', async (req, res) => {
  try {
    const session = await auth.refresh(req.cookies?.[REFRESH_COOKIE], meta(req));
    setRefreshCookie(res, session);
    ok(res, sessionResponse(session));
  } catch (e) {
    res.clearCookie(REFRESH_COOKIE, cookieOptions());
    throw e;
  }
});

router.post('/logout', async (req, res) => {
  await auth.logout(req.cookies?.[REFRESH_COOKIE]);
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
  ok(res, { loggedOut: true });
});

router.get('/me', authenticate, async (req, res) => {
  ok(res, await auth.getMe(req.user.id));
});

router.put('/profile', authenticate, validate({ body: profileSchema }), async (req, res) => {
  ok(res, await auth.updateProfile(req.user, req.valid.body));
});

router.post(
  '/change-password',
  authenticate,
  authLimiter,
  validate({ body: z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema }) }),
  async (req, res) => {
    await auth.changePassword(req.user, req.valid.body, req.cookies?.[REFRESH_COOKIE]);
    ok(res, { changed: true });
  },
);

router.post('/forgot-password', authLimiter, validate({ body: z.object({ email: emailSchema }) }), async (req, res) => {
  const result = await auth.forgotPassword(req.valid.body.email);
  // The message never reveals whether the account exists. It does say
  // honestly whether this server is able to send e-mail at all.
  ok(res, {
    emailConfigured: env.emailConfigured,
    message: env.emailConfigured
      ? 'If an account exists for this address, a password reset link has been sent.'
      : 'E-mail delivery is not configured on this server, so no reset e-mail was sent. Please contact the clinic to reset your password.',
    // Development convenience only: lets you complete the flow without SMTP.
    ...(!env.isProd && !env.emailConfigured && result.resetUrl ? { devResetUrl: result.resetUrl } : {}),
  });
});

router.post(
  '/reset-password',
  authLimiter,
  validate({ body: z.object({ token: z.string().min(20).max(200), password: passwordSchema }) }),
  async (req, res) => {
    await auth.resetPassword(req.valid.body);
    ok(res, { reset: true });
  },
);

export default router;
