import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GameEngine } from '../engine/game-engine.js';
import { AIService } from '../services/AIService.js';
import type { Clue } from '../types/game.types.js';
import { gameFor, memoryStore } from './fixtures/generation-game.js';

const makeClue = (id: string, roundNumber: number): Clue => ({
  id, roundNumber, text: id, type: 'evidence', isTrue: true, createdAt: new Date().toISOString()
});

test('manual clue publication records the current round once and is skipped in the scheduled round', async () => {
  const game = gameFor(3);
  game.state = 'PLAYING';
  game.clues = [makeClue('early', 2), makeClue('scheduled', 2)];
  const store = memoryStore(game);
  const engine = new GameEngine(store, new AIService());
  const broadcasts: string[] = [];
  const persistenceChecks: Promise<void>[] = [];
  engine.setSystemEventListener((id, message, type) => {
    if (type !== 'clue') return;
    persistenceChecks.push(store.getById(id).then(saved => {
      assert.ok(saved?.chatHistory.some(entry => entry.type === 'clue' && entry.message === message));
    }));
    broadcasts.push(message);
  });

  await engine.publishClue(game.id, 'early');
  await engine.publishClue(game.id, 'early');
  assert.deepEqual((await engine.getPublicState(game.id)).clues.map(clue => clue.id), ['early']);
  await engine.forceNextRound(game.id);

  await Promise.all(persistenceChecks);
  const debug = await engine.getDebugData(game.id);
  assert.deepEqual(broadcasts, ['early', 'scheduled']);
  assert.deepEqual(debug.clues.map(clue => [clue.roundNumber, clue.publication?.roundNumber]), [[2, 1], [2, 2]]);
  assert.deepEqual(debug.game.timeline.filter(event => event.type === 'CLUE').map(event => event.roundNumber), [1, 2]);
  assert.deepEqual(debug.game.chatHistory.filter(message => message.type === 'clue').map(message => message.clueId), ['early', 'scheduled']);
});

test('only active games can publish pending clues and old clue messages remain published', async () => {
  const game = gameFor(3);
  game.state = 'PLAYER_INFO';
  game.clues = [makeClue('legacy', 1), makeClue('pending', 2)];
  game.chatHistory.push({ type: 'clue', message: 'legacy', roundNumber: 1, timestamp: Date.now() });
  const store = memoryStore(game);
  const engine = new GameEngine(store, new AIService());

  assert.equal((await engine.getDebugData(game.id)).clues[0]?.publication?.roundNumber, 1);
  await engine.publishClue(game.id, 'legacy');
  await assert.rejects(engine.publishClue(game.id, 'pending'), { statusCode: 409 });
  await assert.rejects(engine.publishClue(game.id, 'unknown'), { statusCode: 404 });
  assert.equal((await store.getById(game.id))?.chatHistory.length, 1);
});

test('a narrator response in flight retains a clue sent by the master', async t => {
  const game = gameFor(3);
  game.state = 'PLAYING';
  game.clues = [makeClue('early', 2)];
  const store = memoryStore(game);
  const ai = new AIService();
  let resolveResponse!: (result: { response: string }) => void;
  const response = new Promise<{ response: string }>(resolve => { resolveResponse = resolve; });
  t.mock.method(ai, 'respondToQuestion', () => response);
  const engine = new GameEngine(store, ai);

  const question = engine.askQuestion(game.id, { playerId: game.players[0]!.id, question: 'Què se sap de la víctima?' });
  await engine.publishClue(game.id, 'early');
  resolveResponse({ response: 'La investigació continua.' });
  await question;

  const messages = (await store.getById(game.id))?.chatHistory;
  assert.deepEqual(messages?.map(message => message.type), ['clue', 'player', 'narrator']);
  assert.deepEqual(messages?.map(message => message.sequenceId), [1, 2, 3]);
});

test('a failed persistence write does not emit a clue or change the saved state', async t => {
  const game = gameFor(3);
  game.state = 'PLAYING';
  game.clues = [makeClue('early', 2)];
  const store = memoryStore(game);
  const engine = new GameEngine(store, new AIService());
  let broadcasts = 0;
  engine.setSystemEventListener(() => { broadcasts++; });
  const failure = t.mock.method(store, 'save', async () => { throw new Error('test persistence failure'); });
  await assert.rejects(engine.publishClue(game.id, 'early'), /test persistence failure/);
  assert.equal(broadcasts, 0);
  assert.equal((await store.getById(game.id))?.chatHistory.length, 0);
  failure.mock.restore();
  await engine.publishClue(game.id, 'early');
  assert.equal(broadcasts, 1);
});
