import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { createHealthRouter } from '../routes/health.routes.js';
import { swaggerSpec } from '../config/swagger.js';

test('health HTTP contract separates liveness from readiness and hides errors', async () => {
  let checks = 0;
  const app = express();
  app.use(createHealthRouter(async () => { checks++; throw new Error('private database details'); }));
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const live = await fetch(base + '/health/live');
    assert.equal(live.status, 200);
    assert.equal(live.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await live.json(), { success: true, data: { status: 'ok' } });
    assert.equal(checks, 0);
    const ready = await fetch(base + '/health');
    assert.equal(ready.status, 503);
    assert.equal(ready.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await ready.json(), { success: false, error: 'La persistència no està disponible.' });
    assert.equal(checks, 1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('Swagger documents both health endpoints', () => {
  assert.ok(swaggerSpec.paths['/health'].get.responses['503']);
  assert.ok(swaggerSpec.paths['/health/live'].get.responses['200']);
});
