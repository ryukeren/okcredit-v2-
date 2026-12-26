import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import type { PrismaClient } from '@prisma/client';
import { env } from './config/env.js';
import { openApiSpec } from './config/openapi.js';
import { getPrisma } from './config/prisma.js';
import { createContextAwarePrisma } from './config/tenantContext.js';
import { createHealthController } from './controllers/health.controller.js';
import { correlationIdMiddleware } from './middleware/correlation.middleware.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { createAnalyticsRoutes } from './routes/analytics.routes.js';
import { createAuditRoutes } from './routes/audit.routes.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createCustomerRoutes } from './routes/customer.routes.js';
import { createDeliveryRoutes } from './routes/delivery.routes.js';
import { createInventoryRoutes } from './routes/inventory.routes.js';
import { createInvitationRoutes } from './routes/invitation.routes.js';
import { createLedgerRoutes } from './routes/ledger.routes.js';
import { createOrderRoutes } from './routes/order.routes.js';
import { createPaymentRoutes } from './routes/payment.routes.js';
import { createProductRoutes } from './routes/product.routes.js';
import { createReportRoutes } from './routes/report.routes.js';
import { createStaffRoutes } from './routes/staff.routes.js';

export interface CreateAppOptions {
  prisma?: PrismaClient;
  disableRateLimit?: boolean;
}

export function createApp(options: CreateAppOptions = {}) {
  const prisma = createContextAwarePrisma(options.prisma ?? getPrisma());
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(correlationIdMiddleware);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    })
  );

  const allowedOrigins = env.FRONTEND_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          return callback(null, true);
        }
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'x-csrf-token', 'x-idempotency-key', 'x-request-id'],
      exposedHeaders: ['X-Request-Id'],
    })
  );

  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  // OpenAPI JSON + Swagger UI documentation (relaxed CSP scoped strictly to docs UI)
  app.get('/api/docs.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use(
    '/api/docs',
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
      );
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec)
  );

  // API v1 Routes
  app.get('/api/v1/health', createHealthController(prisma));
  app.use('/api/v1/auth', createAuthRoutes(prisma, { disableRateLimit: options.disableRateLimit }));
  app.use(
    '/api/v1/invitations',
    createInvitationRoutes(prisma, { disableRateLimit: options.disableRateLimit })
  );
  app.use('/api/v1/staff', createStaffRoutes(prisma));
  app.use('/api/v1/customers', createCustomerRoutes(prisma));
  app.use('/api/v1/products', createProductRoutes(prisma));
  app.use('/api/v1/inventory', createInventoryRoutes(prisma));
  app.use('/api/v1/orders', createOrderRoutes(prisma));
  app.use('/api/v1/deliveries', createDeliveryRoutes(prisma));
  app.use('/api/v1/payments', createPaymentRoutes(prisma));
  app.use('/api/v1/ledger', createLedgerRoutes(prisma));
  app.use('/api/v1/reports', createReportRoutes(prisma));
  app.use('/api/v1/analytics', createAnalyticsRoutes(prisma));
  app.use('/api/v1/audit-logs', createAuditRoutes(prisma));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
