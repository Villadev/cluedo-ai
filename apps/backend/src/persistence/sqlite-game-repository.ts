import type { Game } from '../types/game.types.js';
import type { DbService } from '../services/db.service.js';
import { GameWriteConflict, type GameRepository, type StoredGame } from './game-repository.js';

type Row = { payload: string; version: string };
const decode = (row: Row): StoredGame => ({ game: JSON.parse(row.payload) as Game, version: row.version });

export class SqliteGameRepository implements GameRepository {
  constructor(private readonly service: DbService) {}
  private get db() { return this.service.getDatabase(); }
  async getById(id: string): Promise<StoredGame | undefined> {
    const row = this.db.prepare('SELECT payload, CAST(version AS TEXT) AS version FROM games WHERE id = ?').get(id) as Row | undefined;
    return row && decode(row);
  }
  async list(): Promise<StoredGame[]> {
    return (this.db.prepare('SELECT payload, CAST(version AS TEXT) AS version FROM games ORDER BY id').all() as Row[]).map(decode);
  }
  async create(game: Game): Promise<StoredGame> {
    const result = this.db.prepare('INSERT INTO games (id, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING')
      .run(game.id, JSON.stringify(game), game.updatedAt);
    if (!result.changes) throw new GameWriteConflict();
    return { game, version: '1' };
  }
  async save(game: Game, expectedVersion: string): Promise<StoredGame> {
    const result = this.db.prepare('UPDATE games SET payload = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = CAST(? AS INTEGER)')
      .run(JSON.stringify(game), game.updatedAt, game.id, expectedVersion);
    if (!result.changes) throw new GameWriteConflict();
    return { game, version: String(BigInt(expectedVersion) + 1n) };
  }
  async delete(id: string, expectedVersion: string): Promise<void> {
    if (!this.db.prepare('DELETE FROM games WHERE id = ? AND version = CAST(? AS INTEGER)').run(id, expectedVersion).changes) {
      throw new GameWriteConflict();
    }
  }
  async clear(): Promise<void> { this.db.prepare('DELETE FROM games').run(); }
  async close(): Promise<void> { this.db.close(); }
  async check(): Promise<void> { this.db.prepare('SELECT version FROM games LIMIT 1').get(); }
}
