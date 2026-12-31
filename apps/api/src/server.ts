import { createApp } from './app.js';
import { loadEnv, requireDatabaseUrl } from './config/env.js';
import { disconnectPrisma, getPrismaClient } from './database/prisma-client.js';

const env = loadEnv();
requireDatabaseUrl(env);
const prisma = getPrismaClient();
const app = createApp({ prisma, env });

const server = app.listen(env.PORT, () => {
  console.log(
    JSON.stringify({
      level: 'info',
      event: 'api_listening',
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
    }),
  );
});

function shutdown(signal: string): void {
  console.log(
    JSON.stringify({
      level: 'info',
      event: 'api_shutdown_requested',
      signal,
    }),
  );
  server.close(() => {
    void disconnectPrisma().finally(() => {
      process.exit(0);
    });
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
