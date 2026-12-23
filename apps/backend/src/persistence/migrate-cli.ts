import 'dotenv/config';
import { migratePostgres } from './migrations.js';
import { createPostgresPool } from './postgres-pool.js';

async function main(): Promise<void> {
  const pool = createPostgresPool(process.env.POSTGRES_MIGRATION_URL, true);
  try {
    const count = await migratePostgres(pool);
    console.log(`Migracions aplicades: ${count}`);
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  // Do not leak credentials, connection details or SQL payloads in operational logs.
  console.error('No s’han pogut aplicar les migracions de PostgreSQL.');
  process.exitCode = 1;
});
