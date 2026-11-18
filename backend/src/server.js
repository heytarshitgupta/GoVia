import http from 'node:http';
import app from './app.js';
import env from './config/env.js';
import { pool, query } from './config/db.js';
import { connectRedis, closeRedis } from './config/redis.js';
import { initSocket } from './sockets/io.js';
import { startMatchingWorker, stopMatchingWorker } from './modules/matching/matching.service.js';
import { logger } from './utils/logger.js';

async function verifySchema() {
  const result = await query(`SELECT to_regclass('public.rides') AS rides_table`);
  if (!result.rows[0].rides_table) {
    throw new Error('Database schema is missing. Run `npm run migrate` in the backend directory first.');
  }
}

async function main() {
  await query('SELECT 1');
  await verifySchema();
  await connectRedis();

  const server = http.createServer(app);
  initSocket(server);
  startMatchingWorker();

  server.listen(env.port, () => {
    logger.info('server_started', {
      port: env.port,
      environment: env.nodeEnv,
      frontendUrl: env.frontendUrl,
      demoMode: env.demoMode,
    });
    console.log(`GoVia API listening on http://localhost:${env.port}`);
    console.log(`Health check: http://localhost:${env.port}/health`);
  });

  const shutdown = async (signal) => {
    logger.info('server_shutdown', { signal });
    stopMatchingWorker();
    server.close(async () => {
      await closeRedis().catch(() => {});
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  logger.error('server_start_failed', { message: error.message });
  console.error(`Failed to start GoVia API: ${error.message}`);
  process.exit(1);
});
