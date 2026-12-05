import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { ApiError } from '../lib/errors.js';
import { env } from '../config/env.js';

export const notFoundHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` } });
};

const OVERLAP_MESSAGES = {
  appointments_no_employee_overlap: 'This time slot was just booked by someone else. Please choose another slot.',
  appointments_no_customer_overlap: 'This patient already has an appointment that overlaps with the selected time.',
};

/** Maps a database exclusion-constraint violation to a friendly 409. */
export const overlapError = (err) => {
  const text = `${err?.message ?? ''} ${err?.meta?.message ?? ''}`;
  for (const [name, message] of Object.entries(OVERLAP_MESSAGES)) {
    if (text.includes(name)) return new ApiError(409, 'SLOT_UNAVAILABLE', message);
  }
  return null;
};

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, _next) => {
  let status = 500;
  let body = { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' };

  const overlap = overlapError(err);

  if (err instanceof ApiError) {
    status = err.status;
    body = { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) };
  } else if (overlap) {
    status = overlap.status;
    body = { code: overlap.code, message: overlap.message };
  } else if (err instanceof ZodError) {
    status = 400;
    body = {
      code: 'VALIDATION_ERROR',
      message: 'Please check the highlighted fields.',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    };
  } else if (err instanceof multer.MulterError) {
    status = 400;
    body = {
      code: 'UPLOAD_ERROR',
      message: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (maximum 2 MB).' : err.message,
    };
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      status = 409;
      body = { code: 'DUPLICATE', message: 'A record with these details already exists.' };
    } else if (err.code === 'P2025') {
      status = 404;
      body = { code: 'NOT_FOUND', message: 'Record not found.' };
    } else if (err.code === 'P2003') {
      status = 409;
      body = { code: 'REFERENCE_ERROR', message: 'This record is referenced by other data.' };
    }
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { code: 'INVALID_JSON', message: 'Request body is not valid JSON.' };
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    body = { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' };
  }

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    // Never leak internals in production; show them in development only.
    if (!env.isProd) body.debug = err?.message;
  }

  res.status(status).json({ error: body });
};
