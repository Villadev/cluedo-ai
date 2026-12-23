import type { Game } from '../types/game.types.js';

/** The version is an opaque decimal string (PostgreSQL bigint must not become a JS number). */
export interface StoredGame {
  game: Game;
  version: string;
}

export interface GameRepository {
  getById(id: string): Promise<StoredGame | undefined>;
  list(): Promise<StoredGame[]>;
  create(game: Game): Promise<StoredGame>;
  save(game: Game, expectedVersion: string): Promise<StoredGame>;
  clear(): Promise<void>;
  check(): Promise<void>;
  close(): Promise<void>;
  delete(id: string, expectedVersion: string): Promise<void>;
}

export class GameWriteConflict extends Error {
  constructor() {
    super('La partida ha canviat o ja no existeix. Torna a carregar-la.');
    this.name = 'GameWriteConflict';
  }
}

export class PersistenceUnavailable extends Error {
  constructor() { super('La persistència no està disponible. Torna-ho a provar.'); this.name = 'PersistenceUnavailable'; }
}
