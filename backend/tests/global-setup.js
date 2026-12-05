import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDevDb } from '../scripts/dev-db.js';

const TEST_DB = 'postgresql://postgres@127.0.0.1:5433/clinic_test';

export default async function setup() {
  await startDevDb();
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, DATABASE_URL: TEST_DB, DIRECT_URL: TEST_DB },
    stdio: 'pipe',
  });
}
