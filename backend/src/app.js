import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import env from './config/env.js';
import { requestContext } from './middleware/requestContext.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { rateLimit } from './middleware/rateLimit.js';
import { noStore } from './middleware/noStore.js';

import authRoutes from './modules/auth/auth.routes.js';
import userRoutes from './modules/users/user.routes.js';
import driverRoutes from './modules/drivers/driver.routes.js';
import fareRoutes from './modules/fares/fare.routes.js';
import rideRoutes from './modules/rides/ride.routes.js';
import offerRoutes from './modules/matching/offer.routes.js';
import paymentRoutes from './modules/payments/payment.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import labRoutes from './modules/lab/lab.routes.js';
import healthRoutes from './modules/monitoring/health.routes.js';
import locationRoutes from './modules/locations/location.routes.js';
import platformRoutes from './modules/platform/platform.routes.js';

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    const allowed = env.frontendUrl.split(',').map((value) => value.trim()).filter(Boolean);
    if (!origin || allowed.includes(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id', 'x-govia-signature'],
  exposedHeaders: ['X-Request-Id', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-Export-Rows', 'Content-Disposition'],
}));
app.use(express.json({ limit: '100kb' }));
app.use(requestContext);

app.use('/health', healthRoutes);

app.use('/api/v1', rateLimit({ windowSeconds: 60, max: 300, keyPrefix: 'api', keyFrom: (req) => req.ip }));
app.use('/api/v1', noStore);

app.use('/api/v1/meta', platformRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/drivers', driverRoutes);
app.use('/api/v1', fareRoutes);
// Payment routes include /rides/:id/payment and the simulated webhook.
app.use('/api/v1', paymentRoutes);
app.use('/api/v1/rides', rideRoutes);
app.use('/api/v1/offers', offerRoutes);
app.use('/api/v1', locationRoutes);
app.use('/api/v1/admin/lab', labRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
