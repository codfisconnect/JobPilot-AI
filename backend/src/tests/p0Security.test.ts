import { describe, it } from 'node:test';
import assert from 'node:assert';
import express from 'express';
import request from 'supertest';
import { app } from '../server.js';
import { buildAllowedOrigins, isOriginAllowed } from '../middleware/cors.middleware.js';
import { createRateLimiter } from '../middleware/rateLimit.middleware.js';

describe('P0: CORS exact allowlist', () => {
  const allowed = buildAllowedOrigins('https://pilotmama.in');

  it('allows canonical frontend and configured origins', () => {
    assert.strictEqual(isOriginAllowed('https://pilotmama.in', allowed, true), true);
    assert.strictEqual(isOriginAllowed(undefined, allowed, true), true);
  });

  it('rejects wildcard-style origins in production', () => {
    assert.strictEqual(isOriginAllowed('https://evil.vercel.app', allowed, true), false);
    assert.strictEqual(isOriginAllowed('https://job-pilot-ai-pearl.vercel.app', allowed, true), false);
    assert.strictEqual(isOriginAllowed('https://sub.pilotmamaglobal.in', allowed, true), false);
    assert.strictEqual(isOriginAllowed('https://pilotmama.in.evil.com', allowed, true), false);
    assert.strictEqual(isOriginAllowed('http://localhost:5173', allowed, true), false);
  });

  it('allows localhost only outside production', () => {
    assert.strictEqual(isOriginAllowed('http://localhost:5173', allowed, false), true);
    assert.strictEqual(isOriginAllowed('http://127.0.0.1:5173', allowed, false), true);
  });

  it('preflight from pilotmama.in gets credentialed CORS headers', async () => {
    const res = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'https://pilotmama.in')
      .set('Access-Control-Request-Method', 'GET');
    assert.strictEqual(res.headers['access-control-allow-origin'], 'https://pilotmama.in');
    assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
  });

  it('preflight from a vercel.app origin is not reflected', async () => {
    const res = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'https://evil.vercel.app')
      .set('Access-Control-Request-Method', 'GET');
    assert.notStrictEqual(res.headers['access-control-allow-origin'], 'https://evil.vercel.app');
  });

  it('sets helmet security headers', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'https://pilotmama.in');
    assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
  });
});

describe('P0: refresh token cookie-only', () => {
  it('refresh without cookie fails and returns no refreshToken', async () => {
    const res = await request(app).post('/api/v1/auth/refresh').send({});
    assert.notStrictEqual(res.status, 200);
    assert.strictEqual(JSON.stringify(res.body).includes('refreshToken'), false);
  });

  it('refresh token in request body is not accepted', async () => {
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: 'not-a-real-token' });
    assert.notStrictEqual(res.status, 200);
    assert.strictEqual(res.body?.data?.refreshToken, undefined);
  });
});

describe('P0: rate limiter', () => {
  it('returns 429 after the configured max', async () => {
    const testApp = express();
    testApp.set('trust proxy', 1);
    testApp.use(
      '/auth',
      createRateLimiter({ windowMs: 60_000, max: 2, message: 'slow down', skip: () => false })
    );
    testApp.post('/auth/login', (_req, res) => res.json({ success: true }));

    const first = await request(testApp).post('/auth/login').send({});
    const second = await request(testApp).post('/auth/login').send({});
    const third = await request(testApp).post('/auth/login').send({});
    assert.strictEqual(first.status, 200);
    assert.strictEqual(second.status, 200);
    assert.strictEqual(third.status, 429);
    assert.strictEqual(third.body?.error?.code, 'RATE_LIMITED');
  });
});

import { signAccessToken } from '../utils/jwt.js';
import { RegisterSchema } from '../middleware/validate.middleware.js';
import { isCandidateVisibleJob } from '../repositories/job.repository.js';
import { UserRole } from '@prisma/client';

describe('P0: no self-service ADMIN', () => {
  const base = { email: 'x@example.com', password: 'password123', fullName: 'Test User' };
  it('rejects ADMIN and INSTITUTE at registration', () => {
    assert.strictEqual(RegisterSchema.safeParse({ ...base, role: 'ADMIN' }).success, false);
    assert.strictEqual(RegisterSchema.safeParse({ ...base, role: 'INSTITUTE' }).success, false);
  });
  it('allows CANDIDATE (default) and EMPLOYER onboarding entry', () => {
    assert.strictEqual(RegisterSchema.safeParse(base).success, true);
    assert.strictEqual(RegisterSchema.safeParse({ ...base, role: 'EMPLOYER' }).success, true);
  });
  it('register endpoint rejects role ADMIN before creating anything', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ ...base, role: 'ADMIN' });
    assert.strictEqual(res.status, 400);
  });
});

describe('P0: legacy /api authorization gates', () => {
  const candidateToken = signAccessToken({
    userId: '00000000-0000-0000-0000-000000000001',
    email: 'candidate@example.com',
    role: UserRole.CANDIDATE
  });
  const auth = { Authorization: `Bearer ${candidateToken}` };

  it('candidate cannot update employer application status', async () => {
    const res = await request(app).patch('/api/applications/some-id/employer-status').set(auth).send({ status: 'Shortlisted' });
    assert.strictEqual(res.status, 403);
  });
  it('candidate cannot enumerate employer applicants', async () => {
    const res = await request(app).get('/api/employer/applicants?company=Acme').set(auth);
    assert.strictEqual(res.status, 403);
  });
  it('candidate cannot create legacy jobs or trigger sync', async () => {
    assert.strictEqual((await request(app).post('/api/jobs').set(auth).send({ role: 'X', company: 'Y' })).status, 403);
    assert.strictEqual((await request(app).post('/api/jobs/sync-source').set(auth).send({})).status, 403);
    assert.strictEqual((await request(app).post('/api/v1/jobs/sync').set(auth).send({})).status, 403);
  });
  it('candidate cannot apply/track as another candidate (IDOR)', async () => {
    const other = 'someone-elses-candidate-id';
    assert.strictEqual((await request(app).post('/api/applications/apply-internal').set(auth).send({ candidateId: other, jobId: 'j1' })).status, 403);
    assert.strictEqual((await request(app).post('/api/applications/track-external').set(auth).send({ candidateId: other, jobId: 'j1', action: 'CLICKED_LINK' })).status, 403);
  });
  it('extract-url rejects private/SSRF targets', async () => {
    const res = await request(app).post('/api/jobs/extract-url').set(auth).send({ url: 'http://169.254.169.254/latest/meta-data/' });
    assert.strictEqual(res.body?.success, false);
    assert.strictEqual(res.body?.fallbackRequired, true);
  });
});

describe('P0: draft jobs are not candidate-visible', () => {
  it('visibility predicate', () => {
    assert.strictEqual(isCandidateVisibleJob({ status: 'ACTIVE' as any, organizationJobStatus: null }), true);
    assert.strictEqual(isCandidateVisibleJob({ status: 'ACTIVE' as any, organizationJobStatus: 'PUBLISHED' as any }), true);
    assert.strictEqual(isCandidateVisibleJob({ status: 'ACTIVE' as any, organizationJobStatus: 'DRAFT' as any }), false);
    assert.strictEqual(isCandidateVisibleJob({ status: 'ACTIVE' as any, organizationJobStatus: 'PAUSED' as any }), false);
    assert.strictEqual(isCandidateVisibleJob({ status: 'CLOSED' as any, organizationJobStatus: 'PUBLISHED' as any }), false);
    assert.strictEqual(isCandidateVisibleJob({ status: 'EXPIRED' as any, organizationJobStatus: null }), false);
  });
});
