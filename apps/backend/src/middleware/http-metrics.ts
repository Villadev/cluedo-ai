import type { RequestHandler } from 'express';

/** Process-local minute summaries; deliberately no URLs, identifiers or payloads. */
export function createHttpMetrics(windowMs = 60000): RequestHandler {
  let total = 0;
  let errors = 0;
  let unavailable = 0;
  let backpressure = 0;
  let slow = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timer = undefined;
    const report = { event: 'http_game_minute', total, errors, unavailable, backpressure, slowOver500ms: slow };
    const log = unavailable > 0 || backpressure > 0 || (total >= 20 && errors / total >= 0.05)
      ? console.warn : console.info;
    log(JSON.stringify(report));
    total = errors = unavailable = backpressure = slow = 0;
  };

  return (_req, res, next) => {
    const started = performance.now();
    res.once('finish', () => {
      total++;
      if (res.statusCode >= 500) errors++;
      if (res.statusCode === 503) unavailable++;
      if (res.statusCode === 429) backpressure++;
      if (performance.now() - started > 500) slow++;
      if (!timer) {
        timer = setTimeout(flush, windowMs);
        timer.unref();
      }
    });
    next();
  };
}
