import cors from 'cors';
import express from 'express';
import { corsOrigins } from './config/env.js';
import { swaggerSpec } from './config/swagger.js';
import { errorHandler } from './middleware/error-handler.js';
import { gameRouter } from './routes/game.routes.js';
import { gameStore } from './models/dependencies.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createHttpMetrics } from './middleware/http-metrics.js';

const swaggerUi = require('swagger-ui-express');

export const createApp = () => {
  const app = express();

  app.use(
    cors({
      origin: corsOrigins
    })
  );
  app.use(express.json());

  app.use(createHealthRouter(() => gameStore.check()));

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.use('/game', createHttpMetrics(), gameRouter);

  app.use(errorHandler);
  return app;
};
