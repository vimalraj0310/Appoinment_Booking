import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export const ROLES = { ADMIN: 'ADMIN', EMPLOYEE: 'EMPLOYEE', CUSTOMER: 'CUSTOMER' };

async function loadActor(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;

  let payload;
  try {
    payload = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
  } catch (e) {
    throw unauthorized(
      e.name === 'TokenExpiredError' ? 'Session expired' : 'Invalid access token',
      e.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
    );
  }

  // Loaded on every request so that deactivating an account takes effect
  // immediately, not only when the access token expires.
  const user = await prisma.user.findFirst({
    where: { id: payload.sub, deletedAt: null },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      isActive: true,
      role: { select: { name: true } },
      customer: { select: { id: true } },
      employee: { select: { id: true, isActive: true } },
    },
  });
  if (!user) throw unauthorized('Account no longer exists', 'INVALID_TOKEN');
  if (!user.isActive) throw forbidden('This account has been deactivated', 'ACCOUNT_DISABLED');

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role.name,
    customerId: user.customer?.id ?? null,
    employeeId: user.employee?.id ?? null,
  };
}

/** Requires a valid access token. Sets req.user. */
export const authenticate = async (req, _res, next) => {
  const actor = await loadActor(req);
  if (!actor) throw unauthorized();
  req.user = actor;
  next();
};

/** Sets req.user when a valid token is present; anonymous otherwise. */
export const optionalAuth = async (req, _res, next) => {
  req.user = await loadActor(req);
  next();
};

/** Role-based access control. Use after `authenticate`. */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };

export const isAdmin = (user) => user?.role === ROLES.ADMIN;
export const isEmployee = (user) => user?.role === ROLES.EMPLOYEE;
export const isCustomer = (user) => user?.role === ROLES.CUSTOMER;
