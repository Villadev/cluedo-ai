import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test, mock } from 'node:test';
import { createHttpMetrics } from '../middleware/http-metrics.js';

test('HTTP metrics aggregate finished requests without request metadata', async () => {
  const logger = mock.method(console, 'warn', (_message?: unknown) => undefined);
  try {
    const middleware = createHttpMetrics(20);
    const send = (statusCode: number) => {
      const response = Object.assign(new EventEmitter(), { statusCode });
      middleware({ url: '/private-game-id' } as Parameters<typeof middleware>[0],
        response as unknown as Parameters<typeof middleware>[1], () => undefined);
      response.emit('finish');
    };
    send(200);
    send(429);
    send(503);
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(logger.mock.callCount(), 1);
    const payload = JSON.parse(String(logger.mock.calls[0]?.arguments[0]));
    assert.deepEqual(payload, { event: 'http_game_minute', total: 3, errors: 1, unavailable: 1, backpressure: 1, slowOver500ms: 0 });
  } finally {
    logger.mock.restore();
  }
});
