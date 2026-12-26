import { createApp } from './app.js';
import { env } from './config/env.js';
import { checkDatabaseHealth, disconnectPrisma, getPrisma } from './config/prisma.js';

async function bootstrap() {
  const prisma = getPrisma();
  await checkDatabaseHealth(prisma);

  const app = createApp({ prisma });
  const server = app.listen(env.PORT, '127.0.0.1', () => {
    console.info(`[okcredit-v2-backend] Listening on http://127.0.0.1:${env.PORT}`);
    console.info(`[okcredit-v2-backend] Swagger docs at http://127.0.0.1:${env.PORT}/api/docs`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch(async (err) => {
  console.error('[okcredit-v2-backend] Fatal startup failure:', err instanceof Error ? err.message : err);
  await disconnectPrisma();
  process.exit(1);
});
