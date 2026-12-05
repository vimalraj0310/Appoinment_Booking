import { defineConfig } from 'vitest/config';

const TEST_DB = 'postgresql://postgres@127.0.0.1:5433/clinic_test';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    globalSetup: ['tests/global-setup.js'],
    // All test files share one database, so run them one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB,
      DIRECT_URL: TEST_DB,
      JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-test-secret',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_MAX: '100000',
      AUTH_RATE_LIMIT_MAX: '100000',
      APP_URL: 'http://localhost:5173',
      SMTP_HOST: '',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      CRON_SECRET: 'test-cron-secret',
    },
  },
});
