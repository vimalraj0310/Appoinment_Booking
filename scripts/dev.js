// Starts the local PostgreSQL, the API (port 4000) and the web app (port 5173).
import { spawn } from 'node:child_process';
import { startDevDb } from '../backend/scripts/dev-db.js';

await startDevDb();
const run = (name, args) => {
  const child = spawn('npm', args, { stdio: 'inherit', shell: true });
  child.on('exit', (code) => {
    console.log(`[${name}] stopped (${code ?? 0})`);
    process.exit(code ?? 0);
  });
  return child;
};
const children = [run('api', ['run', 'dev', '-w', 'backend']), run('web', ['run', 'dev', '-w', 'frontend'])];
const stop = () => children.forEach((c) => c.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
