import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { io as connect, type Socket } from 'socket.io-client';
import type { Game, PublicGameView, ChatMessage } from '../types/game.types.js';
import { gameFor } from './fixtures/generation-game.js';

const waitUntil = async (predicate: () => Promise<boolean>) => {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Temps de prova exhaurit.');
};

const event = <T>(socket: Socket, name: string) => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => { socket.off(name, receive); reject(new Error('Esdeveniment no rebut: ' + name)); }, 10000);
  const receive = (value: T) => { clearTimeout(timer); resolve(value); };
  socket.once(name, receive);
});

test('REST + Socket.IO runtime: create, concurrency, recovery, clues, question, accusation, reset', { timeout: 60000 }, async () => {
  // Always use a new local fixture or explicitly supplied disposable PostgreSQL test DB.
  const postgres = process.env.TEST_RUNTIME_DRIVER === 'postgres';
  const directory = await mkdtemp(join(process.cwd(), 'runtime-test-'));
  const sqliteFile = join(directory, 'legacy.db');
  const legacy = { ...gameFor(3), id: 'legacy-fixture' };
  try {
    process.env.PERSISTENCE_DRIVER = postgres ? 'postgres' : 'sqlite';
    process.env.GENERATION_MAX_CONCURRENT = '1';
    process.env.GENERATION_MAX_QUEUED = '1';
    process.env.DATABASE_URL = sqliteFile;
    if (postgres) {
      const url = process.env.TEST_POSTGRES_URL;
      assert.ok(url, 'Cal TEST_POSTGRES_URL');
      const testUrl = new URL(url);
      assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(testUrl.hostname) && testUrl.pathname === '/cluedo_test', 'La prova destructiva només admet una BD local dedicada cluedo_test.');
      process.env.POSTGRES_URL = url;
      const { createPostgresPool } = await import('../persistence/postgres-pool.js');
      const { migratePostgres } = await import('../persistence/migrations.js');
      const pool = createPostgresPool(url, true);
      try { await migratePostgres(pool); } finally { await pool.end(); }
    } else {
      const old = new Database(sqliteFile);
      old.exec('CREATE TABLE games (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)');
      old.prepare('INSERT INTO games VALUES (?, ?, ?)').run(legacy.id, JSON.stringify(legacy), legacy.updatedAt);
      old.close();
    }

    const { gameEngine, gameStore } = await import('../models/dependencies.js');
    const { createApp } = await import('../app.js');
    const { initSocket, wireGameEvents, waitForQueueToDrain } = await import('../websocket/socket.js');
    const { AIService } = await import('../services/AIService.js');
    const { fixture } = await import('./fixtures/openai-fixture.js');
    await gameStore.check();
    if (!postgres) assert.deepEqual(await gameStore.getById(legacy.id), legacy);
    const server = createServer(createApp());
    const io = initSocket(server);
    wireGameEvents();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const sockets: Socket[] = [];
    const liveness = await fetch(base + '/health/live');
    assert.equal(liveness.status, 200);
    assert.equal(liveness.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await liveness.json(), { success: true, data: { status: 'ok' } });
    const readiness = await fetch(base + '/health');
    assert.equal(readiness.status, 200);
    assert.deepEqual(await readiness.json(), { success: true, data: { status: 'ok' } });
    async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
      const response = await fetch(base + '/game' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const result = await response.json() as { success: boolean; data: T; error?: string };
      assert.ok(response.ok && result.success, method + ' ' + path + ': ' + result.error);
      return result.data;
    }
    const state = (id: string) => request<PublicGameView>('/' + id);
    try {
      const [game, other] = await Promise.all([
        request<PublicGameView>('/', 'POST', { name: 'Cas fixture', maxRounds: 3 }),
        request<PublicGameView>('/', 'POST', { name: 'Altres investigadors' })
      ]);
      const names = ['Joan', 'Maria', 'Pere', 'Anna'];
      const players = await Promise.all(names.map(name => request<{ playerId: string }>('/' + game.id + '/join', 'POST', { name })));
      await request('/' + other.id + '/join', 'POST', { name: 'Independent' });
      assert.equal((await state(game.id)).players.length, 4);
      assert.equal((await state(other.id)).players.length, 1);
      const current = await state(game.id);
      const session = await request<{ gameId: string; playerId: string }>('/resolve?gameCode=' + current.code + '&playerCode=' + current.players[0]!.code);
      assert.equal(session.playerId, current.players[0]!.id);

      // Fail a round, then retry from durable checkpoints through REST.
      let generated = fixture(names, { failRound: 2 });
      try {
        await request('/' + game.id + '/start', 'POST');
        await waitUntil(async () => !(gameEngine.getOrchestrator().isGenerating(game.id)));
        assert.equal((await state(game.id)).state, 'LOBBY');
        assert.ok((await gameStore.getById(game.id))?.generationCheckpoint?.steps.clues_round_v2_1);
      } finally { generated.restore(); }
      generated = fixture(names);
      try {
        await request('/' + game.id + '/start', 'POST');
        await waitUntil(async () => !(gameEngine.getOrchestrator().isGenerating(game.id)));
        assert.equal((await state(game.id)).state, 'PLAYER_INFO');
        assert.deepEqual(generated.kinds, ['round2', 'round3', 'review']);
      } finally { generated.restore(); }

      const socket = connect(base, { transports: ['websocket'], query: { gameId: game.id, playerId: players[0]!.playerId }, autoConnect: false });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); socket.connect(); });
      const resync = event<{ gameState: PublicGameView; chatHistory: ChatMessage[] }>(socket, 'resync_data');
      socket.emit('resync_request', { gameId: game.id, playerId: players[0]!.playerId });
      assert.equal((await resync).gameState.state, 'PLAYER_INFO');

      await request('/' + game.id + '/play', 'POST');
      const debug = await request<{ game: Game }>('/' + game.id + '/debug');
      const clue = debug.game.clues.find(c => c.roundNumber === 2)!;
      await Promise.all([request('/' + game.id + '/clues/' + clue.id + '/publish', 'POST'), request('/' + game.id + '/clues/' + clue.id + '/publish', 'POST')]);
      assert.equal((await request<ChatMessage[]>('/' + game.id + '/chat')).filter(c => c.clueId === clue.id).length, 1);

      const narrator = mock.method(AIService.prototype, 'respondToQuestion', async () => ({ response: 'Resposta de prova.' }));
      try {
        socket.emit('question', { gameId: game.id, playerId: players[0]!.playerId, message: 'Què se sap?' });
        await waitUntil(async () => (await request<ChatMessage[]>('/' + game.id + '/chat')).some(c => c.message === 'Resposta de prova.'));
        await waitForQueueToDrain();
      } finally { narrator.mock.restore(); }
      const history = await request<ChatMessage[]>('/' + game.id + '/chat');
      assert.equal(new Set(history.map(c => c.sequenceId)).size, history.length);
      socket.disconnect();
      socket.connect();
      await waitUntil(async () => socket.connected);
      const afterReconnect = event<{ gameState: PublicGameView; chatHistory: ChatMessage[] }>(socket, 'resync_data');
      socket.emit('resync_request', { gameId: game.id, playerId: players[0]!.playerId });
      assert.deepEqual((await afterReconnect).chatHistory, history);

      await request('/' + game.id + '/force-next-round', 'POST');
      assert.equal((await state(game.id)).roundNumber, 2);
      const murder = debug.game.murder!;
      const result = await request<{ correct: boolean }>('/' + game.id + '/accuse', 'POST', {
        playerId: players[1]!.playerId, accusedPlayerId: murder.killerPlayerId, weapon: murder.weapon, location: murder.location
      });
      assert.equal(result.correct, true);
      assert.equal((await state(game.id)).state, 'FINISHED');
      assert.ok(await request('/' + game.id + '/solution'));
      await waitForQueueToDrain();
      await request('/' + game.id + '/reset', 'POST');
      assert.equal((await state(game.id)).state, 'LOBBY');
      assert.equal((await request<ChatMessage[]>('/' + game.id + '/chat')).length, 0);
      assert.equal((await state(other.id)).players.length, 1);

      // Verify a fresh independent database connection reads the exact durable game.
      const { GameStoreService } = await import('../services/game-store.service.js');
      const { DbService } = await import('../services/db.service.js');
      const { SqliteGameRepository } = await import('../persistence/sqlite-game-repository.js');
      const { PostgresGameRepository } = await import('../persistence/postgres-game-repository.js');
      const { createPostgresPool } = await import('../persistence/postgres-pool.js');
      const reopened = new GameStoreService(postgres
        ? new PostgresGameRepository(createPostgresPool(process.env.TEST_POSTGRES_URL))
        : new SqliteGameRepository(new DbService(sqliteFile)));
      try {
        assert.deepEqual(await reopened.getById(other.id), await gameStore.getById(other.id));
        const obsolete = (await reopened.getById(other.id))!;
        await request('/' + other.id + '/settings', 'PATCH', { difficulty: 'easy' });
        await assert.rejects(reopened.save(obsolete), { name: 'GameWriteConflict' });
      } finally { await reopened.close(); }

      // Cancel real background generation while a fixture AI call is still pending.
      await Promise.all(names.map(name => request('/' + game.id + '/join', 'POST', { name })));
      let release!: (value: []) => void;
      let entered = false;
      const victim = mock.method(AIService.prototype, 'generateVictimName', async () => 'Víctima fictícia');
      const basic = mock.method(AIService.prototype, 'generateBasicCharacters', async () => {
        entered = true;
        return new Promise<[]>(resolve => { release = resolve; });
      });
      try {
        await request('/' + game.id + '/start', 'POST');
        await waitUntil(async () => entered);
        await request('/' + game.id + '/reset', 'POST');
        release([]);
        await waitUntil(async () => !gameEngine.getOrchestrator().isGenerating(game.id));
        assert.equal((await state(game.id)).state, 'LOBBY');
        assert.equal((await gameStore.getById(game.id))?.generationCheckpoint, undefined);
      } finally { victim.mock.restore(); basic.mock.restore(); }
      // Three independent games: a running fixture, a FIFO waiter, and a rejected
      // request. No extra OpenAI transport calls or lobby mutations on saturation.
      const queued = await request<PublicGameView>('/', 'POST', { name: 'Cua fixture' });
      const overflow = await request<PublicGameView>('/', 'POST', { name: 'Excés fixture' });
      for (const id of [game.id, queued.id, overflow.id]) {
        for (const name of names.slice(0, 2)) await request('/' + id + '/join', 'POST', { name });
      }
      let releaseQueue!: (value: []) => void;
      let calls = 0;
      const queueVictim = mock.method(AIService.prototype, 'generateVictimName', async () => 'Víctima fictícia');
      const queueBasic = mock.method(AIService.prototype, 'generateBasicCharacters', async () => {
        calls++;
        return new Promise<[]>(resolve => { releaseQueue = resolve; });
      });
      try {
        await request('/' + game.id + '/start', 'POST');
        await waitUntil(async () => calls === 1);
        await request('/' + queued.id + '/start', 'POST');
        const queuedState = await state(queued.id);
        assert.equal(queuedState.generationPhase, 'QUEUED');
        assert.equal(queuedState.generationActive, true);
        assert.equal(calls, 1);
        const duplicate = await fetch(base + '/game/' + queued.id + '/start', { method: 'POST' });
        assert.equal(duplicate.status, 409);
        const rejected = await fetch(base + '/game/' + overflow.id + '/start', { method: 'POST' });
        assert.equal(rejected.status, 429);
        const untouched = await state(overflow.id);
        assert.equal(untouched.state, 'LOBBY');
        assert.equal(untouched.players.length, 2);
        await request('/' + queued.id + '/generation/cancel', 'POST');
        assert.equal((await state(queued.id)).state, 'LOBBY');
        assert.equal((await state(queued.id)).players.length, 4);
        assert.equal((await state(queued.id)).generationActive, false);
        await request('/' + overflow.id + '/start', 'POST');
        assert.equal((await state(overflow.id)).generationPhase, 'QUEUED');
        await request('/', 'DELETE');
        releaseQueue([]);
        assert.equal(calls, 1);
      } finally {
        gameEngine.getOrchestrator().cancelAll();
        releaseQueue?.([]);
        queueVictim.mock.restore();
        queueBasic.mock.restore();
      }
      assert.deepEqual(await request('/'), []);
    } finally {
      sockets.forEach(socket => socket.disconnect());
      await waitForQueueToDrain();
      await new Promise<void>(resolve => io.close(() => resolve()));
      await gameStore.close();
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
