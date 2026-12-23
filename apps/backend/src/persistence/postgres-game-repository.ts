import type { Pool } from 'pg';
import type { Game } from '../types/game.types.js';
import { GameWriteConflict, type GameRepository, type StoredGame } from './game-repository.js';

interface GameRow {
  payload: Game;
  version: string;
}

const decode = (row: GameRow): StoredGame => ({ game: row.payload, version: row.version });
const values = (game: Game) => [game.id, JSON.stringify(game), game.state, game.createdAt, game.updatedAt];

export class PostgresGameRepository implements GameRepository {
  constructor(private readonly pool: Pool) {}

  async getById(id: string): Promise<StoredGame | undefined> {
    const { rows } = await this.pool.query<GameRow>('SELECT payload, version FROM games WHERE id = $1', [id]);
    return rows[0] && decode(rows[0]);
  }

  async list(): Promise<StoredGame[]> {
    const { rows } = await this.pool.query<GameRow>('SELECT payload, version FROM games ORDER BY id');
    return rows.map(decode);
  }

  async create(game: Game): Promise<StoredGame> {
    const { rows } = await this.pool.query<GameRow>(`
      INSERT INTO games (id, payload, state, created_at, updated_at)
      VALUES ($1, $2::jsonb, $3, $4, $5)
      ON CONFLICT (id) DO NOTHING
      RETURNING payload, version
    `, values(game));
    if (!rows[0]) throw new GameWriteConflict();
    return decode(rows[0]);
  }

  async save(game: Game, expectedVersion: string): Promise<StoredGame> {
    const { rows } = await this.pool.query<GameRow>(`
      UPDATE games
      SET payload = $2::jsonb, state = $3, created_at = $4, updated_at = $5, version = version + 1
      WHERE id = $1 AND version = $6::bigint
      RETURNING payload, version
    `, [...values(game), expectedVersion]);
    if (!rows[0]) throw new GameWriteConflict();
    return decode(rows[0]);
  }

  async clear(): Promise<void> { await this.pool.query('DELETE FROM games'); }

  async close(): Promise<void> { await this.pool.end(); }

  async check(): Promise<void> { await this.pool.query('SELECT version FROM games LIMIT 1'); }

  async delete(id: string, expectedVersion: string): Promise<void> {
    const result = await this.pool.query('DELETE FROM games WHERE id = $1 AND version = $2::bigint', [id, expectedVersion]);
    if (result.rowCount !== 1) throw new GameWriteConflict();
  }
}
