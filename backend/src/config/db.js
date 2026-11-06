import pg from 'pg';
import env from './env.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.NODE_ENV === 'test' && env.testDatabaseUrl
    ? env.testDatabaseUrl
    : env.databaseUrl,
  max: env.pgPoolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  application_name: 'govia-backend',
});

pool.on('error', (error) => {
  console.error(JSON.stringify({ level: 'error', event: 'pg_pool_error', message: error.message }));
});

export const query = (text, params = []) => pool.query(text, params);

/**
 * Run a callback inside a database transaction.
 * Retries only transient serialization/deadlock failures, never business errors.
 */
export async function withTransaction(fn, { retries = 2 } = {}) {
  let attempt = 0;
  while (true) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection may already be broken; ignore rollback failure
      }
      const transient = error.code === '40P01' || error.code === '40001';
      if (transient && attempt < retries) {
        attempt += 1;
        continue;
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function checkDatabase() {
  const started = Date.now();
  await query('SELECT 1');
  return { ok: true, latencyMs: Date.now() - started };
}

export async function closePool() {
  await pool.end();
}
