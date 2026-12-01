import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { objectId, paginationQuery } from '@shop/shared/schemas/common';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { validate } from '../src/middleware/validate.js';

const app = express();
app.use(express.json());
app.post(
  '/items/:id',
  validate({
    params: z.strictObject({ id: objectId }),
    query: paginationQuery,
    body: z.strictObject({ name: z.string().min(1) }),
  }),
  (req, res) => res.json({ params: req.params, query: req.query, body: req.body }),
);
app.use(errorHandler);

const ID = '665f1c2b9a1e4b3d2c1a0f9e';

describe('validate middleware', () => {
  it('replaces params, query and body with parsed values', async () => {
    const res = await request(app).post(`/items/${ID}?page=2`).send({ name: 'x' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      params: { id: ID },
      query: { page: 2, limit: 20 },
      body: { name: 'x' },
    });
  });

  it('collects every issue with location-prefixed paths', async () => {
    const res = await request(app)
      .post('/items/bad?limit=500&extra=1')
      .send({ name: '', role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['params.id', 'query.limit', 'body.name']));
    expect(paths.some((p) => p.startsWith('query'))).toBe(true);
    expect(paths.some((p) => p.startsWith('body'))).toBe(true);
  });

  it('rejects NoSQL operator injection in place of a string', async () => {
    const res = await request(app)
      .post(`/items/${ID}`)
      .send({ name: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('body.name');
  });
});
