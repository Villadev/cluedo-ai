import type { Game } from '../../types/game.types.js';
import { GameWriteConflict, type GameRepository, type StoredGame } from '../../persistence/game-repository.js';
import { GameStoreService } from '../../services/game-store.service.js';
export function gameFor(count: number): Game {
  return {
    id: `test-${count}`, state: 'GENERATING',
    players: Array.from({ length: count }, (_, i) => ({
      id: `player-${i}`, nickname: `Persona ${i + 1}`, characterId: null,
      isReady: true, isEliminated: false, hasAccused: false, askedThisRound: false,
      accusedThisRound: false, accusationCooldown: 0, type: 'real' as const
    })), characters: [], assassinCharacterId: null, murder: null, introNarrative: null,
    solution: null, clues: [], turns: [], currentTurnIndex: 0, roundNumber: 1,
    maxRounds: 3, tensionLevel: 0, difficulty: 'hard', winnerPlayerId: null,
    winnerType: null, timeline: [], chatHistory: [], questionHistory: [], nextSequenceId: 1,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
}
export function memoryStore(initial: Game): GameStoreService {
  const games = new Map<string, StoredGame>([[initial.id, { game: structuredClone(initial), version: '1' }]]);
  const repository: GameRepository = {
    async getById(id) { return structuredClone(games.get(id)); },
    async list() { return structuredClone([...games.values()]); },
    async create(game) {
      if (games.has(game.id)) throw new GameWriteConflict();
      const row = { game: structuredClone(game), version: '1' };
      games.set(game.id, row);
      return structuredClone(row);
    },
    async save(game, expectedVersion) {
      const row = games.get(game.id);
      if (!row || row.version !== expectedVersion) throw new GameWriteConflict();
      const saved = { game: structuredClone(game), version: String(BigInt(row.version) + 1n) };
      games.set(game.id, saved);
      return structuredClone(saved);
    },
    async delete(id, expectedVersion) {
      if (games.get(id)?.version !== expectedVersion) throw new GameWriteConflict();
      games.delete(id);
    },
    async clear() { games.clear(); },
    async check() {},
    async close() {}
  };
  return new GameStoreService(repository);
}
