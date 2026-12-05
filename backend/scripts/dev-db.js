// Local PostgreSQL for development and tests.
//
// Uses the PostgreSQL 17 binaries shipped by the `embedded-postgres` npm
// package, so no system-wide PostgreSQL or Docker installation is needed.
// The server is driven through pg_ctl, which also works from an elevated
// (Administrator) terminal on Windows.
//
//   node scripts/dev-db.js start    start the server (no-op if already running)
//   node scripts/dev-db.js stop     stop the server
//   node scripts/dev-db.js status   print whether it is running
//
// Production uses Neon; this script is never used there.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', '.pgdata');

export const DEV_DB = {
  port: Number(process.env.DEV_DB_PORT || 5433),
  user: 'postgres',
  databases: ['clinic_dev', 'clinic_test'],
};

function binDir() {
  const platform = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
  const pkg = `@embedded-postgres/${platform}-${process.arch}`;
  try {
    const entry = fileURLToPath(import.meta.resolve(pkg)); // <pkg>/dist/index.js
    return path.join(path.dirname(entry), '..', 'native', 'bin');
  } catch {
    throw new Error(`PostgreSQL binaries not found (${pkg}). Run "npm install" first.`);
  }
}

function exe(name) {
  return path.join(binDir(), process.platform === 'win32' ? `${name}.exe` : name);
}

async function canConnect(database = 'postgres') {
  const client = new pg.Client({ host: '127.0.0.1', port: DEV_DB.port, user: DEV_DB.user, database });
  try {
    await client.connect();
    await client.end();
    return true;
  } catch {
    return false;
  }
}

export async function startDevDb() {
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) {
    const init = spawnSync(exe('initdb'), ['-D', dataDir, '-U', DEV_DB.user, '-A', 'trust', '-E', 'UTF8'], {
      encoding: 'utf8',
    });
    if (init.status !== 0) throw new Error(`initdb failed:\n${init.stderr || init.stdout}`);
  }

  if (!(await canConnect())) {
    const child = spawn(
      exe('pg_ctl'),
      ['-D', dataDir, '-o', `-p ${DEV_DB.port}`, '-l', path.join(dataDir, 'server.log'), 'start'],
      { detached: true, stdio: 'ignore', windowsHide: true },
    );
    child.unref();
    const deadline = Date.now() + 60_000;
    while (!(await canConnect())) {
      if (Date.now() > deadline) {
        throw new Error(`PostgreSQL did not start within 60s. See ${path.join(dataDir, 'server.log')}`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  const admin = new pg.Client({ host: '127.0.0.1', port: DEV_DB.port, user: DEV_DB.user, database: 'postgres' });
  await admin.connect();
  for (const name of DEV_DB.databases) {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${name}"`);
  }
  await admin.end();
}

export function stopDevDb() {
  return spawnSync(exe('pg_ctl'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'ignore' }).status === 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const command = process.argv[2] || 'start';
  if (command === 'start') {
    await startDevDb();
    console.log(`PostgreSQL ready on 127.0.0.1:${DEV_DB.port} (databases: ${DEV_DB.databases.join(', ')})`);
  } else if (command === 'stop') {
    console.log(stopDevDb() ? 'PostgreSQL stopped' : 'PostgreSQL was not running');
  } else if (command === 'status') {
    console.log((await canConnect()) ? `running on port ${DEV_DB.port}` : 'not running');
  } else {
    console.error('Usage: node scripts/dev-db.js [start|stop|status]');
    process.exit(1);
  }
  process.exit(0);
}
