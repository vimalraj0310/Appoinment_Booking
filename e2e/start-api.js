// Starts the API for the end-to-end tests against a throw-away database
// (clinic_e2e) that is recreated, migrated and seeded on every run, so the
// tests never touch development data.
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DEV_DB, startDevDb } from '../backend/scripts/dev-db.js';

const require = createRequire(new URL('../backend/package.json', import.meta.url));
const pg = require('pg');
const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'backend');
const DB = 'clinic_e2e';
const url = `postgresql://${DEV_DB.user}@127.0.0.1:${DEV_DB.port}/${DB}`;

Object.assign(process.env, {
  NODE_ENV: 'development',
  JWT_ACCESS_SECRET: crypto.randomBytes(48).toString('hex'),
  PORT: '4100',
  DATABASE_URL: url,
  DIRECT_URL: url,
  APP_URL: 'http://localhost:5174',
  CORS_ORIGINS: 'http://localhost:5174',
  RATE_LIMIT_MAX: '100000',
  AUTH_RATE_LIMIT_MAX: '100000',
  BCRYPT_ROUNDS: '4',
  SMTP_HOST: '',
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
});

await startDevDb();
const admin = new pg.Client({ host: '127.0.0.1', port: DEV_DB.port, user: DEV_DB.user, database: 'postgres' });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${DB}`);
await admin.end();

const run = (cmd) => execSync(cmd, { cwd: backend, env: process.env, stdio: ['ignore', 'inherit', 'inherit'] });
run('npx prisma migrate deploy');
run('node prisma/seed.js');

await import('../backend/src/server.js');
