import type { Pool } from 'pg';
import type { Game } from '../types/game.types.js';

export interface LegacyGameRow {
  id: string;
  payload: string;
  updated_at: string;
}

/** Optional offline import. The caller must supply rows from a consistent, authorized SQLite copy. */
export async function importLegacyGames(pool: Pool, rows: readonly LegacyGameRow[]): Promise<{ inserted: number; unchanged: number }> {
  const client = await pool.connect();
  let inserted = 0;
  let unchanged = 0;
  try {
    await client.query('BEGIN');
    for (const row of rows) {
      const game = JSON.parse(row.payload) as Game;
      if (!game || game.id !== row.id || !game.createdAt || !row.updated_at) {
        throw new Error('Registre legacy invàlid.');
      }
      const result = await client.query(`
        INSERT INTO games (id, payload, state, created_at, updated_at)
        VALUES ($1, $2::jsonb, $3, $4, $5)
        ON CONFLICT (id) DO NOTHING
      `, [row.id, row.payload, game.state, game.createdAt, row.updated_at]);
      if (result.rowCount === 1) { inserted++; continue; }
      // Compare semantic JSON, not key ordering. Never overwrite an existing game.
      const match = await client.query(`
        SELECT id FROM games
        WHERE id = $1 AND payload = $2::jsonb AND updated_at = $3::timestamptz
        FOR UPDATE
      `, [row.id, row.payload, row.updated_at]);
      if (match.rowCount !== 1) throw new Error('Conflicte amb una partida existent; importació cancel·lada.');
      unchanged++;
    }
    await client.query('COMMIT');
    return { inserted, unchanged };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
