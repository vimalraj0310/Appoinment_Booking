-- A pending (unpaid) payment is marked CANCELLED when its appointment is cancelled.
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'CANCELLED' BEFORE 'REFUNDED';
