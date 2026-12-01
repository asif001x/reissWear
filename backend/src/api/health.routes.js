import { Router } from 'express';
import { ERROR_CODES } from '@shop/shared/constants/errorCodes';
import { getDatabaseState, isDatabaseConnected } from '../config/database.js';
import { ApiError } from '../lib/ApiError.js';
import { sendSuccess } from '../lib/response.js';

// Probes live outside /api/v1 and outside the API rate limiter (ARCHITECTURE.md §8).
const router = Router();

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Liveness: the process is up and serving HTTP.
router.get('/health', (req, res) => sendSuccess(res, { status: 'ok' }));

// Readiness: able to serve traffic (database connected).
router.get('/ready', (req, res) => {
  if (!isDatabaseConnected()) {
    throw new ApiError(503, ERROR_CODES.NOT_READY, 'Service is not ready', {
      database: getDatabaseState(),
    });
  }
  sendSuccess(res, { status: 'ready', database: 'connected' });
});

export default router;
