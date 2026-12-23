import { Router } from 'express';
import { createHealthProbe } from '../services/health-probe.js';
import { successResponse, errorResponse } from '../utils/api-response.js';

export function createHealthRouter(check: () => Promise<void>) {
  const router = Router();
  const probe = createHealthProbe(check);

  /**
   * @openapi
   * /health/live:
   *   get:
   *     summary: Comprovar que el procés HTTP respon
   *     description: No consulta la base de dades ni OpenAI. Sonda interna de Render.
   *     responses:
   *       200:
   *         description: El procés HTTP està disponible.
   */
  router.get('/health/live', (_req, res) => {
    res.set('Cache-Control', 'no-store').status(200).json(successResponse({ status: 'ok' }));
  });

  /**
   * @openapi
   * /health:
   *   get:
   *     summary: Comprovar la disponibilitat de la persistència
   *     description: Consulta mínima sense dades de partides ni crides a OpenAI. Té un termini de resposta acotat.
   *     responses:
   *       200:
   *         description: La persistència està disponible.
   *       503:
   *         description: La persistència no està disponible o no ha respost dins del termini.
   */
  router.get('/health', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (await probe()) {
      res.status(200).json(successResponse({ status: 'ok' }));
    } else {
      res.status(503).json(errorResponse('La persistència no està disponible.'));
    }
  });

  return router;
}
