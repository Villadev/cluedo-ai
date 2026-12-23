import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createPostgresPool } from '../persistence/postgres-pool.js';
import { migratePostgres } from '../persistence/migrations.js';
import { PostgresGameRepository } from '../persistence/postgres-game-repository.js';
import { GameWriteConflict } from '../persistence/game-repository.js';
import { importLegacyGames } from '../persistence/legacy-import.js';
import { gameFor } from './fixtures/generation-game.js';

test('validates PostgreSQL configuration separately from SQLite', () => {
  assert.throws(() => createPostgresPool(undefined));
  assert.throws(() => createPostgresPool('game.db'));
  assert.throws(() => createPostgresPool('postgresql://test@ep-test-pooler.example.com/db', true));
});

test('PostgreSQL: migrations, legacy checkpoint, conflicts and independent games', {
  skip: !process.env.TEST_POSTGRES_URL && 'Cal una BD PostgreSQL explícita de proves.'
}, async () => {
  const pool = createPostgresPool(process.env.TEST_POSTGRES_URL);
  try {
    await migratePostgres(pool);
    assert.equal(await migratePostgres(pool), 0);
    const repository = new PostgresGameRepository(pool);

    const legacy = gameFor(3);
    legacy.id = randomUUID();
    legacy.generationCheckpoint = { signature: 'fixture', steps: { skeleton: { victim: 'Víctima fictícia' } } };
    legacy.code = 'FIXTURE';
    const row = { id: legacy.id, payload: JSON.stringify(legacy), updated_at: legacy.updatedAt };
    assert.deepEqual(await importLegacyGames(pool, [row]), { inserted: 1, unchanged: 0 });
    assert.deepEqual(await importLegacyGames(pool, [row]), { inserted: 0, unchanged: 1 });
    const first = (await repository.getById(legacy.id))!;
    assert.deepEqual(first.game, JSON.parse(row.payload));
    assert.equal(first.version, '1');

    // Through a fresh repository instance, the persisted data remains identical.
    assert.deepEqual(await new PostgresGameRepository(pool).getById(legacy.id), first);
    await assert.rejects(repository.create(legacy), GameWriteConflict);

    const other = { ...gameFor(4), id: randomUUID() };
    await repository.create(other);
    const writes = await Promise.allSettled([
      repository.save({ ...first.game, difficulty: 'easy' }, first.version),
      repository.save({ ...first.game, difficulty: 'hard' }, first.version),
      repository.save({ ...other, difficulty: 'medium' }, '1')
    ]);
    assert.equal(writes.slice(0, 2).filter(r => r.status === 'fulfilled').length, 1);
    const rejected = writes.slice(0, 2).find(r => r.status === 'rejected');
    assert.ok(rejected?.status === 'rejected' && rejected.reason instanceof GameWriteConflict);
    assert.equal(writes[2]?.status, 'fulfilled');
    assert.equal((await repository.getById(other.id))?.game.difficulty, 'medium');
    assert.equal((await repository.getById(legacy.id))?.version, '2');

    const rollbackId = randomUUID();
    await assert.rejects(importLegacyGames(pool, [
      { ...row, id: rollbackId, payload: JSON.stringify({ ...legacy, id: rollbackId }) },
      { ...row, payload: JSON.stringify({ ...legacy, code: 'different' }) }
    ]));
    assert.equal(await repository.getById(rollbackId), undefined);

    await repository.delete(legacy.id, '2');
    await assert.rejects(repository.save(legacy, '2'), GameWriteConflict);
    assert.equal(await repository.getById(legacy.id), undefined);
    await repository.delete(other.id, '2');
  } finally { await pool.end(); }
});
