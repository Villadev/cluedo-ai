import { GameEngine } from '../engine/game-engine.js';
import { AIService } from '../services/AIService.js';
import { GameStoreService } from '../services/game-store.service.js';
import { DbService } from '../services/db.service.js';
import { SqliteGameRepository } from '../persistence/sqlite-game-repository.js';
import { PostgresGameRepository } from '../persistence/postgres-game-repository.js';
import { createPostgresPool } from '../persistence/postgres-pool.js';
import { env } from '../config/env.js';

const repository = env.PERSISTENCE_DRIVER === 'postgres'
  ? new PostgresGameRepository(createPostgresPool(env.POSTGRES_URL))
  : new SqliteGameRepository(new DbService());

export const gameStore = new GameStoreService(repository);
export const gameEngine = new GameEngine(gameStore, new AIService());
