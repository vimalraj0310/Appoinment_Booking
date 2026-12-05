// Minimal Razorpay REST client (Orders, Refunds) + signature verification.
// Card details never touch this server: the browser talks to Razorpay
// Checkout directly and we only receive order / payment ids.
import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { ApiError, serviceUnavailable } from '../../lib/errors.js';

const BASE_URL = 'https://api.razorpay.com/v1';

export const razorpayEnabled = () => env.razorpayConfigured;

async function call(path, body) {
  if (!razorpayEnabled()) {
    throw serviceUnavailable('Online payments are not configured on this server.', 'ONLINE_PAYMENTS_DISABLED');
  }
  const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'Could not reach the payment provider. Please try again.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      502,
      'PAYMENT_PROVIDER_ERROR',
      json?.error?.description || 'The payment provider rejected the request.',
    );
  }
  return json;
}

/** amount in major units (e.g. rupees); Razorpay expects the smallest unit. */
export const createOrder = ({ amount, currency, receipt, notes }) =>
  call('/orders', { amount: Math.round(amount * 100), currency, receipt, notes });

export const createRefund = ({ paymentId, amount, notes }) =>
  call(`/payments/${encodeURIComponent(paymentId)}/refund`, { amount: Math.round(amount * 100), notes });

/** Verifies the signature Razorpay Checkout returns after a payment. */
export function verifySignature({ orderId, paymentId, signature }, secret = env.RAZORPAY_KEY_SECRET) {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
