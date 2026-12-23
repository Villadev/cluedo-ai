import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHealthProbe } from '../services/health-probe.js';

test('health probe shares concurrent checks and briefly caches results', async () => {
  let calls = 0;
  let finish!: () => void;
  const deferred = new Promise<void>(resolve => { finish = resolve; });
  const probe = createHealthProbe(() => { calls++; return deferred; });
  const first = probe();
  const second = probe();
  assert.equal(first, second);
  finish();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(await probe(), true);
  assert.equal(calls, 1);
});

test('health probe returns false without exposing persistence errors', async () => {
  const probe = createHealthProbe(async () => { throw new Error('private connection URL'); });
  assert.equal(await probe(), false);
});

test('health deadline does not release a still-running persistence probe', async () => {
  let calls = 0;
  let finish!: () => void;
  const deferred = new Promise<void>(resolve => { finish = resolve; });
  const probe = createHealthProbe(() => { calls++; return deferred; }, 10);
  const first = probe();
  assert.equal(await first, false);
  assert.equal(probe(), first);
  assert.equal(await probe(), false);
  assert.equal(calls, 1);
  finish();
});
