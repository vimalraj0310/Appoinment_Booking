// Vercel build: generate the Prisma client, apply migrations, build the SPA.
// The Neon integration provides DATABASE_URL (pooled) and
// DATABASE_URL_UNPOOLED; Prisma migrations need the direct one as DIRECT_URL.
import { execSync } from 'node:child_process';

process.env.DIRECT_URL ||= process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Connect a PostgreSQL database to the Vercel project first.');
  process.exit(1);
}

for (const cmd of ['npm run db:generate -w backend', 'npm run db:migrate -w backend', 'npm run build -w frontend']) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: process.env });
}
