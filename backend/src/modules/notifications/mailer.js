import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';

let transport;

function getTransport() {
  if (!env.emailConfigured) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

/** Test hook: lets tests inject a fake transport. */
export const __setTransportForTests = (fake) => {
  transport = fake;
};

/**
 * Sends one e-mail.
 * Returns { status: 'SENT' } | { status: 'SKIPPED', error } | { status: 'FAILED', error }.
 * SKIPPED means no provider is configured and nothing left this server.
 */
export async function sendMail({ to, subject, text }) {
  const t = transport ?? getTransport();
  if (!t) return { status: 'SKIPPED', error: 'E-mail provider is not configured (SMTP_HOST is empty).' };
  try {
    await t.sendMail({ from: env.EMAIL_FROM, to, subject, text });
    return { status: 'SENT' };
  } catch (e) {
    return { status: 'FAILED', error: String(e?.message ?? e).slice(0, 500) };
  }
}
