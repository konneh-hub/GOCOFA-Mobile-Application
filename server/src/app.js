import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import adminRouter from './admin-router.js';
import { config } from './config.js';
import authRouter from './auth-router.js';
import mediaRouter from './media-router.js';
import farmerRouter from './farmer-router.js';
import farmRouter from './farm-router.js';

export function createApp(pool) {
  const app = express();
  app.disable('x-powered-by');
  app.locals.pool = pool;

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.clientOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', async (_request, response) => {
    await pool.query('SELECT 1');
    response.json({ status: 'ok', database: 'connected' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/farmers', farmerRouter);
  app.use('/api/farms', farmRouter);
  app.use((_request, response) => {
    response.status(404).json({ error: 'Route not found.' });
  });
  app.use((error, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    console.error('Unhandled API error:', error instanceof Error ? error.message : 'Unknown error');
    response.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
