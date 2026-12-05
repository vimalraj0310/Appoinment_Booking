import { PrismaClient } from '@prisma/client';

// Reuse one client across hot reloads and across invocations of a warm
// serverless instance.
const globalForPrisma = globalThis;

export const prisma = globalForPrisma.__prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.__prisma = prisma;
