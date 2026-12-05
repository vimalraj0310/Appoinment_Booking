import { defineConfig, devices } from '@playwright/test';

// End-to-end tests. `npm run e2e` starts its own API (port 4100, database
// clinic_e2e – recreated and seeded on every run) and web app (port 5174).
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 800 } } },
    { name: 'tablet', testMatch: '**/*responsive.spec.js', use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 } } },
    { name: 'mobile', testMatch: '**/*responsive.spec.js', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    { command: 'node e2e/start-api.js', url: 'http://localhost:4100/api/health', timeout: 180_000, reuseExistingServer: false },
    {
      command: 'npm run dev -w frontend',
      url: 'http://localhost:5174',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { WEB_PORT: '5174', VITE_DEV_API: 'http://localhost:4100' },
    },
  ],
});
