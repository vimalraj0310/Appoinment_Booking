import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { badRequest, conflict, forbidden, unauthorized } from '../../lib/errors.js';
import { dateOnlyFromDb, dateOnlyToDb } from '../../lib/time.js';
import { notify } from '../notifications/notifications.service.js';
import { getSettings } from '../settings/settings.service.js';

const RESET_TOKEN_TTL_MINUTES = 60;

export const hashPassword = (plain) => bcrypt.hash(plain, env.BCRYPT_ROUNDS);
export const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const randomToken = () => crypto.randomBytes(48).toString('hex');

export async function getRoleId(name, db = prisma) {
  const role = await db.role.upsert({ where: { name }, update: {}, create: { name } });
  return role.id;
}

const userInclude = {
  role: { select: { name: true } },
  customer: true,
  employee: { select: { id: true, title: true, qualification: true, bio: true, isActive: true, avatarId: true } },
};

export const serializeUser = (u) => ({
  id: u.id,
  email: u.email,
  firstName: u.firstName,
  lastName: u.lastName,
  fullName: `${u.firstName} ${u.lastName}`.trim(),
  phone: u.phone,
  role: u.role.name,
  customerId: u.customer?.id ?? null,
  employeeId: u.employee?.id ?? null,
  profile: u.customer
    ? {
        dateOfBirth: dateOnlyFromDb(u.customer.dateOfBirth),
        gender: u.customer.gender,
        bloodGroup: u.customer.bloodGroup,
        address: u.customer.address,
      }
    : u.employee
      ? { title: u.employee.title, qualification: u.employee.qualification, bio: u.employee.bio }
      : null,
  createdAt: u.createdAt,
});

const signAccessToken = (user) =>
  jwt.sign({ role: user.role.name }, env.JWT_ACCESS_SECRET, {
    subject: user.id,
    algorithm: 'HS256',
    expiresIn: `${env.ACCESS_TOKEN_TTL_MINUTES}m`,
  });

async function createSession(user, meta) {
  const refreshToken = randomToken();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: sha256(refreshToken),
      userAgent: meta?.userAgent?.slice(0, 300) ?? null,
      ipAddress: meta?.ip ?? null,
      expiresAt,
    },
  });
  return { accessToken: signAccessToken(user), refreshToken, refreshExpiresAt: expiresAt, user: serializeUser(user) };
}

export async function register(data, meta) {
  const email = data.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw conflict('An account with this e-mail address already exists.', 'EMAIL_TAKEN');

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(data.password),
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone,
      roleId: await getRoleId('CUSTOMER'),
      lastLoginAt: new Date(),
      customer: { create: {} },
    },
    include: userInclude,
  });
  return createSession(user, meta);
}

export async function login({ email, password }, meta) {
  const user = await prisma.user.findFirst({
    where: { email: email.toLowerCase(), deletedAt: null },
    include: userInclude,
  });
  // Same error for unknown e-mail and wrong password (no account enumeration).
  const valid = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!valid) throw unauthorized('Incorrect e-mail or password.', 'INVALID_CREDENTIALS');
  if (!user.isActive) throw forbidden('This account has been deactivated. Please contact the clinic.', 'ACCOUNT_DISABLED');

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return createSession(user, meta);
}

/** Rotates the refresh token: the old one is revoked, a new one is issued. */
export async function refresh(refreshToken, meta) {
  if (!refreshToken) throw unauthorized('No active session', 'NO_SESSION');
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(refreshToken) },
    include: { user: { include: userInclude } },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw unauthorized('Session expired. Please sign in again.', 'SESSION_EXPIRED');
  }
  if (!session.user.isActive || session.user.deletedAt) {
    throw forbidden('This account has been deactivated.', 'ACCOUNT_DISABLED');
  }
  await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  return createSession(session.user, meta);
}

export async function logout(refreshToken) {
  if (!refreshToken) return;
  await prisma.session.updateMany({
    where: { tokenHash: sha256(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export const revokeAllSessions = (userId, db = prisma) =>
  db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

export async function getMe(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: userInclude });
  return serializeUser(user);
}

export async function updateProfile(actor, data) {
  const user = await prisma.user.update({
    where: { id: actor.id },
    data: {
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone,
      ...(actor.customerId
        ? {
            customer: {
              update: {
                dateOfBirth: data.dateOfBirth ? dateOnlyToDb(data.dateOfBirth) : null,
                gender: data.gender ?? null,
                bloodGroup: data.bloodGroup ?? null,
                address: data.address ?? null,
              },
            },
          }
        : {}),
      ...(actor.employeeId && data.bio !== undefined ? { employee: { update: { bio: data.bio ?? null } } } : {}),
    },
    include: userInclude,
  });
  return serializeUser(user);
}

export async function changePassword(actor, { currentPassword, newPassword }, currentRefreshToken) {
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw badRequest('Current password is incorrect.', undefined, 'WRONG_PASSWORD');
  }
  await prisma.user.update({ where: { id: actor.id }, data: { passwordHash: await hashPassword(newPassword) } });
  // Sign out every other device.
  await prisma.session.updateMany({
    where: {
      userId: actor.id,
      revokedAt: null,
      ...(currentRefreshToken ? { NOT: { tokenHash: sha256(currentRefreshToken) } } : {}),
    },
    data: { revokedAt: new Date() },
  });
}

/**
 * Creates a reset token and e-mails the link. The HTTP response is the same
 * whether or not the account exists. Returns delivery info for the caller.
 */
export async function forgotPassword(email) {
  const user = await prisma.user.findFirst({
    where: { email: email.toLowerCase(), deletedAt: null, isActive: true },
  });
  if (!user) return { delivery: null, resetUrl: null };

  const token = randomToken();
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60_000),
      },
    }),
  ]);

  const settings = await getSettings();
  const resetUrl = `${env.APP_URL}/reset-password?token=${token}`;
  const notification = await notify({
    userId: user.id,
    type: 'PASSWORD_RESET',
    recipient: user.email,
    subject: `Reset your password | ${settings.businessName}`,
    // The link itself is not stored in the notifications table.
    body: `Dear ${user.firstName},\n\nA password reset was requested for your account. The reset link was sent to this address and is valid for ${RESET_TOKEN_TTL_MINUTES} minutes.\n\nIf you did not request this, you can ignore this message.\n\n${settings.businessName}`,
    mailBody: `Dear ${user.firstName},\n\nUse the link below to choose a new password. It is valid for ${RESET_TOKEN_TTL_MINUTES} minutes.\n\n${resetUrl}\n\nIf you did not request this, you can ignore this message.\n\n${settings.businessName}`,
  });
  return { delivery: notification?.status ?? 'FAILED', resetUrl };
}

export async function resetPassword({ token, password }) {
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!record || record.usedAt || record.expiresAt < new Date() || record.user.deletedAt) {
    throw badRequest('This reset link is invalid or has expired. Please request a new one.', undefined, 'INVALID_RESET_TOKEN');
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash: await hashPassword(password) } }),
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
}
