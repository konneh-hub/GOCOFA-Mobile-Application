import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import adminRouter from './admin-router.js';
import { config } from './config.js';
import authRouter from './auth-router.js';
import mediaRouter from './media-router.js';
import farmerRouter from './farmer-router.js';
import farmRouter from './farm-router.js';
import cocoaPurchasingRouter from './cocoa-purchasing-router.js';
import inventoryRouter from './inventory-router.js';
import productRouter from './product-router.js';
import marketplaceRouter from './marketplace-router.js';
import moduleAnalyticsRouter from './module-analytics-router.js';
import {
  agentManagementRouter,
  fieldOfficerManagementRouter,
} from './staff-management-router.js';
import customerManagementRouter from './customer-management-router.js';
import notificationRouter from './notification-router.js';
import auditLogRouter from './audit-log-router.js';
import reportRouter from './report-router.js';
import { cacheResponse, invalidateCacheOnWrite } from './cache.js';

export function createApp(pool, redis = null) {
  const app = express();
  app.disable('x-powered-by');
  app.locals.pool = pool;
  app.locals.redis = redis;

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
  app.use(invalidateCacheOnWrite);

  app.get('/api/health', async (_request, response) => {
    await pool.query('SELECT 1');
    if (redis) {
      await redis.ping();
      return response.json({ status: 'ok', database: 'connected', cache: 'connected' });
    }
    return response.json({ status: 'ok', database: 'connected' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/farmers', farmerRouter);
  app.use('/api/farms', farmRouter);
  app.use('/api/cocoa-purchases', cocoaPurchasingRouter);
  app.use('/api/inventory', inventoryRouter);
  app.use('/api/products', productRouter);
  app.use('/api/marketplace', marketplaceRouter);
  app.use('/api/agents', agentManagementRouter);
  app.use('/api/field-officers', fieldOfficerManagementRouter);
  app.use('/api/customers', customerManagementRouter);
  app.use('/api/notifications', notificationRouter);
  app.use('/api/audit-logs', auditLogRouter);
  app.use('/api/reports', reportRouter);
  app.use('/api/analytics/modules', moduleAnalyticsRouter);
  app.use('/api/analytics/mopdules', moduleAnalyticsRouter);
  app.use((request, response) => {
    response.status(404).json({
      error: `Route not found: ${request.method} ${request.path}.`,
    });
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
