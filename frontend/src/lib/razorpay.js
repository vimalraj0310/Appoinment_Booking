import api from './api.js';

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = CHECKOUT_SRC;
      script.onload = resolve;
      script.onerror = () => {
        loading = null;
        reject(new Error('Could not load the payment window. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return loading;
}

/**
 * Runs a Razorpay Checkout payment for an appointment.
 *
 * The server creates the order and later verifies the signature; card
 * details are entered in Razorpay's own window and never reach this app.
 *
 * Resolves to { paid: true, payment } or { paid: false } when the patient
 * closes the window. Rejects with a request error when something fails.
 */
export async function payOnline(appointmentId) {
  const { data: order } = await api.post('/payments/razorpay/order', { appointmentId });
  await loadCheckout();

  return new Promise((resolve, reject) => {
    const checkout = new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill,
      theme: { color: '#0d9488' },
      handler: async (response) => {
        try {
          const { data } = await api.post('/payments/razorpay/verify', response);
          resolve({ paid: true, payment: data });
        } catch (e) {
          reject(e);
        }
      },
      modal: { ondismiss: () => resolve({ paid: false }) },
    });
    checkout.on('payment.failed', () => {
      // Razorpay shows the failure and lets the patient retry inside its window.
    });
    checkout.open();
  });
}
