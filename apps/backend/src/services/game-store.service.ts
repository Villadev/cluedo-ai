import type { Game } from '../types/game.types.js';
import { GameWriteConflict, PersistenceUnavailable, type GameRepository, type StoredGame } from '../persistence/game-repository.js';

/**
 * One short mutation at a time per game in the single backend process.
 * The global barrier is only used for the existing delete-all operation.
 * Database version checks protect against stale snapshots; no lock is held during AI calls.
 */
export class GameStoreService {
  private readonly tails = new Map<string, Promise<void>>();
  private barrier: Promise<void> = Promise.resolve();
  private readonly versions = new WeakMap<Game, string>();

  constructor(private readonly repository: GameRepository) {}

  public withGame<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(id) ?? Promise.resolve();
    const result = Promise.all([previous, this.barrier]).then(task);
    const tail = result.then(() => undefined, () => undefined);
    this.tails.set(id, tail);
    void tail.then(() => { if (this.tails.get(id) === tail) this.tails.delete(id); });
    return result;
  }

  public withAll<T>(task: () => Promise<T>): Promise<T> {
    const result = Promise.all([this.barrier, ...this.tails.values()]).then(task);
    this.barrier = result.then(() => undefined, () => undefined);
    return result;
  }

  private async database<T>(task: () => Promise<T>): Promise<T> {
    try { return await task(); }
    catch (error) {
      if (error instanceof GameWriteConflict) throw error;
      throw new PersistenceUnavailable();
    }
  }

  private track(row: StoredGame): Game {
    this.versions.set(row.game, row.version);
    return row.game;
  }

  public async create(game: Game): Promise<void> {
    const row = await this.database(() => this.repository.create(game));
    this.versions.set(game, row.version);
  }

  public async save(game: Game): Promise<void> {
    const version = this.versions.get(game);
    if (!version) throw new GameWriteConflict();
    const row = await this.database(() => this.repository.save(game, version));
    this.versions.set(game, row.version);
  }

  public async getById(id: string): Promise<Game | undefined> {
    const row = await this.database(() => this.repository.getById(id));
    return row && this.track(row);
  }

  public async list(): Promise<Game[]> { return (await this.database(() => this.repository.list())).map(row => this.track(row)); }
  public async clear(): Promise<void> { await this.database(() => this.repository.clear()); }
  public async close(): Promise<void> { await this.repository.close(); }
  public async check(): Promise<void> { await this.database(() => this.repository.check()); }
}
