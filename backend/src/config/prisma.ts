import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

let prismaInstance: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      datasourceUrl: env.RUNTIME_DATABASE_URL || env.DATABASE_URL,
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }
  return prismaInstance;
}

export async function disconnectPrisma(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}

export async function checkDatabaseHealth(prisma: PrismaClient = getPrisma()): Promise<boolean> {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}
