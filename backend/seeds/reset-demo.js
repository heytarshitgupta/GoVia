import { pool } from '../src/config/db.js';
import env from '../src/config/env.js';

/**
 * Safe demo reset. It only removes operational ride data and temporary lab
 * accounts from the configured GoVia database; seeded demo accounts remain.
 * It refuses to run unless CONFIRM_DEMO_RESET=yes is provided.
 */
async function main() {
  if (process.env.CONFIRM_DEMO_RESET !== 'yes') {
    console.error('[reset-demo] Refusing to run. Set CONFIRM_DEMO_RESET=yes to confirm.');
    process.exitCode = 1;
    return;
  }
  if (!/govia/i.test(env.databaseUrl || '')) {
    console.error('[reset-demo] Refusing to run: DATABASE_URL does not look like a GoVia database.');
    process.exitCode = 1;
    return;
  }

  const rides = await pool.query('DELETE FROM rides RETURNING ride_id');
  const labUsers = await pool.query(`DELETE FROM users WHERE email LIKE 'lab-%@govia.demo' RETURNING user_id`);
  await pool.query('UPDATE driver_profiles SET is_online = FALSE');

  console.log(`[reset-demo] removed ${rides.rowCount} rides (offers, events and payments cascade)`);
  console.log(`[reset-demo] removed ${labUsers.rowCount} temporary lab accounts`);
  console.log('[reset-demo] seeded accounts and vehicles were preserved.');
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(`[reset-demo] failed: ${error.message}`);
    await pool.end();
    process.exitCode = 1;
  });
