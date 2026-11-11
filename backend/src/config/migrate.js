import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../migrations');
const MIGRATION_LOCK_ID = 918273645;

async function ensureMigrationTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   TEXT PRIMARY KEY,
      checksum   TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

export async function runMigrations({ silent = false } = {}) {
  await ensureMigrationTable();
  const lockClient = await pool.connect();
  try {
    await lockClient.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    const files = (await fs.readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();
    const applied = new Map(
      (await pool.query('SELECT filename, checksum FROM schema_migrations')).rows.map((row) => [row.filename, row.checksum]),
    );

    for (const filename of files) {
      const sql = await fs.readFile(path.join(migrationsDir, filename), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      if (applied.has(filename)) {
        if (applied.get(filename) !== checksum) {
          throw new Error(`Migration ${filename} was modified after it was applied. Create a new migration instead.`);
        }
        continue;
      }

      await withTransaction(async (client) => {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum]);
      });
      if (!silent) console.log(`[migrate] applied ${filename}`);
    }

    if (!silent) console.log(`[migrate] database is up to date (${files.length} migrations)`);
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {});
    lockClient.release();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => pool.end())
    .catch((error) => {
      console.error(`[migrate] failed: ${error.message}`);
      process.exitCode = 1;
      return pool.end();
    });
}
