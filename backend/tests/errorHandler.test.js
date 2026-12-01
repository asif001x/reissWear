import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../src/lib/ApiError.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { notFound } from '../src/middleware/notFound.js';
import { requestId } from '../src/middleware/requestId.js';

function appThrowing(error, log) {
  const app = express();
  app.use(requestId);
  if (log) {
    app.use((req, res, next) => {
      req.log = log;
      next();
    });
  }
  app.get('/boom', async () => {
    // Async throw: Express 5 forwards rejected promises to the error handler.
    await Promise.resolve();
    throw error;
  });
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('formats ApiError with status, code, message and details', async () => {
    const err = new ApiError(409, 'INSUFFICIENT_STOCK', 'Not enough stock', { sku: 'A1' });
    const res = await request(appThrowing(err)).get('/boom');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'INSUFFICIENT_STOCK', message: 'Not enough stock', details: { sku: 'A1' } },
      requestId: res.headers['x-request-id'],
    });
  });

  it('hides unknown errors behind a generic 500 (no message, no stack)', async () => {
    const res = await request(appThrowing(new Error('secret db password is hunter2'))).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({ code: 'INTERNAL_ERROR', message: 'Something went wrong' });
    expect(JSON.stringify(res.body)).not.toMatch(/hunter2|stack|at /);
  });

  it('maps ZodError to 400 VALIDATION_ERROR with issue paths', async () => {
    const zodError = z.object({ email: z.email() }).safeParse({ email: 'x' }).error;
    const res = await request(appThrowing(zodError)).get('/boom');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('email');
  });

  it('maps Mongoose CastError to 400 INVALID_ID', async () => {
    const castError = new mongoose.Error.CastError('ObjectId', 'nope', '_id');
    const res = await request(appThrowing(castError)).get('/boom');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'INVALID_ID', details: [{ path: '_id' }] });

    const stringCast = new mongoose.Error.CastError('string', { $ne: null }, 'name');
    const other = await request(appThrowing(stringCast)).get('/boom');
    expect(other.status).toBe(400);
    expect(other.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'name' }],
    });
  });

  it('maps duplicate-key errors to 409 without echoing the duplicate value', async () => {
    const dup = Object.assign(new Error('E11000 duplicate key { email: "a@b.co" }'), {
      code: 11000,
      keyPattern: { email: 1 },
    });
    const res = await request(appThrowing(dup)).get('/boom');
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({
      code: 'DUPLICATE_RESOURCE',
      message: 'Resource already exists',
      details: { fields: ['email'] },
    });
  });

  it('logs unexpected errors with detail, but not expected ApiErrors (even 5xx)', async () => {
    const log = { error: vi.fn() };
    await request(appThrowing(new ApiError(503, 'NOT_READY', 'Service is not ready'), log)).get(
      '/boom',
    );
    expect(log.error).not.toHaveBeenCalled();

    const unexpected = new TypeError('x is undefined');
    await request(appThrowing(unexpected, log)).get('/boom');
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error.mock.calls[0][0].err).toBe(unexpected);
  });

  it('notFound produces ROUTE_NOT_FOUND', async () => {
    const res = await request(appThrowing(new Error('unused'))).get('/missing');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
