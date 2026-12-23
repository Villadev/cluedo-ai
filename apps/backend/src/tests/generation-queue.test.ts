import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GenerationQueue } from '../services/generation-queue.service.js';
import { HttpError } from '../utils/http-error.js';

function gate() {
  let release!: () => void;
  const done = new Promise<void>(resolve => { release = resolve; });
  return { done, release };
}

const status = (code: number) => (error: unknown) =>
  error instanceof HttpError && error.statusCode === code;

test('FIFO admission is bounded, starts only committed jobs and releases on failure', async () => {
  const queue = new GenerationQueue(1, 2);
  const first = queue.reserve('a'), second = queue.reserve('b'), third = queue.reserve('c');
  assert.throws(() => queue.reserve('a'), status(409));
  assert.throws(() => queue.reserve('d'), status(429));
  const order: string[] = [];
  const block = gate();
  const b = second.start(async () => { order.push('b'); throw new Error('fixture failure'); });
  const expectedFailure = assert.rejects(b, /fixture failure/);
  const c = third.start(async () => { order.push('c'); });
  await Promise.resolve();
  assert.deepEqual(order.slice(), []);
  const a = first.start(async () => { order.push('a'); await block.done; });
  await Promise.resolve();
  assert.deepEqual(order.slice(), ['a']);
  block.release();
  await Promise.all([a, expectedFailure, c]);
  assert.deepEqual(order.slice(), ['a', 'b', 'c']);
  assert.equal(queue.has('a'), false);
  await queue.reserve('d').start(async () => { order.push('d'); });
  assert.deepEqual(order.slice(), ['a', 'b', 'c', 'd']);
});

test('cancelled running work retains its slot until settled and never overlaps a replacement', async () => {
  const queue = new GenerationQueue(1, 1);
  const block = gate();
  let signal!: AbortSignal;
  const old = queue.reserve('a').start(async s => { signal = s; await block.done; });
  await Promise.resolve();
  queue.cancel('a');
  assert.equal(signal.aborted, true);
  let ran = false;
  const next = queue.reserve('a').start(async () => { ran = true; });
  assert.equal(queue.has('a'), true);
  assert.throws(() => queue.reserve('b'), status(429));
  await Promise.resolve();
  assert.equal(ran, false);
  block.release();
  await Promise.all([old, next]);
  assert.equal(ran, true);
  assert.equal(queue.has('a'), false);
});

test('queued cancellation, reservation rollback and cancelAll do not execute discarded work', async () => {
  const queue = new GenerationQueue(1, 2);
  const block = gate();
  const a = queue.reserve('a').start(async () => { await block.done; });
  await Promise.resolve();
  const b = queue.reserve('b').start(async () => { assert.fail('cancelled queued task ran'); });
  queue.cancel('b');
  await b;
  const reserved = queue.reserve('c');
  reserved.cancel();
  await reserved.start(async () => assert.fail('discarded reservation ran'));
  const d = queue.reserve('d').start(async () => assert.fail('cancelAll dispatched pending work'));
  queue.cancelAll();
  await d;
  assert.equal(queue.has('a'), false);
  block.release();
  await a;
});

test('configured parallel slots are respected, including a zero-length waiting queue', async () => {
  const queue = new GenerationQueue(2, 0);
  const release = gate(), order: string[] = [];
  const a = queue.reserve('a').start(async () => { order.push('a'); await release.done; });
  const b = queue.reserve('b').start(async () => { order.push('b'); await release.done; });
  assert.throws(() => queue.reserve('c'), status(429));
  await Promise.resolve();
  assert.deepEqual(order.slice(), ['a', 'b']);
  release.release();
  await Promise.all([a, b]);
  await queue.reserve('c').start(async () => { order.push('c'); });
  assert.deepEqual(order.slice(), ['a', 'b', 'c']);
});
