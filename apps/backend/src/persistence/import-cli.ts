import 'dotenv/config';
import Database from 'better-sqlite3';
import { createPostgresPool } from './postgres-pool.js';
import { importLegacyGames, type LegacyGameRow } from './legacy-import.js';

async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) throw new Error('Cal indicar una còpia SQLite autoritzada.');
  const db = new Database(file, { readonly: true, fileMustExist: true });
  const pool = createPostgresPool(process.env.POSTGRES_MIGRATION_URL, true);
  try {
    const rows = db.prepare('SELECT id, payload, updated_at FROM games ORDER BY id').all() as LegacyGameRow[];
    const result = await importLegacyGames(pool, rows);
    console.log(`Importació: ${result.inserted} noves, ${result.unchanged} iguals.`);
  } finally {
    db.close();
    await pool.end();
  }
}

main().catch(() => {
  console.error('No s’ha pogut completar la importació SQLite.');
  process.exitCode = 1;
});
