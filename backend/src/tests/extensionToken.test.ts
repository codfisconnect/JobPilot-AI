import { describe, it } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../server.js';
import { env } from '../config/env.js';
import {
  signAccessToken,
  signExtensionToken,
  verifyAccessToken,
  EXTENSION_TOKEN_SCOPE,
  EXTENSION_APPLY_SCOPE,
  EXTENSION_TOKEN_SCOPES
} from '../utils/jwt.js';
import { authenticateJwt, authenticateJwtOrScope } from '../middleware/auth.middleware.js';

const user = { userId: 'user-ext-1', email: 'cand@example.com', role: 'CANDIDATE' as const };

function runMiddleware(mw: any, token?: string) {
  const req: any = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  let nextErr: any = null;
  let nextCalled = false;
  try {
    mw(req, {}, (err?: any) => {
      nextCalled = true;
      nextErr = err || null;
    });
  } catch (err) {
    nextErr = err;
  }
  return { req, nextCalled, nextErr };
}

describe('P3: extension scoped token', () => {
  it('signs a 7-day token carrying parse + apply-packet scopes', () => {
    const token = signExtensionToken(user);
    const payload: any = verifyAccessToken(token);
    assert.strictEqual(payload.scope, EXTENSION_TOKEN_SCOPES.join(' '));
    assert.strictEqual(payload.typ, 'extension');
    assert.strictEqual(payload.userId, user.userId);
    assert.strictEqual(payload.exp - payload.iat, 7 * 24 * 60 * 60);
  });

  it('general auth rejects the scoped token', () => {
    const { nextErr } = runMiddleware(authenticateJwt, signExtensionToken(user));
    assert.ok(nextErr, 'expected authenticateJwt to reject scoped token');
    assert.match(String(nextErr.message), /Scoped token/);
  });

  it('parse-scope middleware accepts the scoped token and full tokens, rejects other scopes', () => {
    const mw = authenticateJwtOrScope(EXTENSION_TOKEN_SCOPE);
    assert.strictEqual(runMiddleware(mw, signExtensionToken(user)).nextErr, null);
    // Backward compatible: a full session access token still works.
    assert.strictEqual(runMiddleware(mw, signAccessToken(user)).nextErr, null);
    const wrongScope = jwt.sign(
      { ...user, scope: 'extension:other', typ: 'extension' },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', expiresIn: '1h', issuer: 'pilot-mama-auth' }
    );
    assert.ok(runMiddleware(mw, wrongScope).nextErr);
    // Same token also accepted for the assisted-apply packet scope.
    const applyMw = authenticateJwtOrScope(EXTENSION_APPLY_SCOPE);
    assert.strictEqual(runMiddleware(applyMw, signExtensionToken(user)).nextErr, null);
    assert.ok(runMiddleware(applyMw, wrongScope).nextErr);
  });

  it('expired extension token is rejected', () => {
    const expired = jwt.sign(
      { ...user, scope: EXTENSION_TOKEN_SCOPE, typ: 'extension' },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', expiresIn: '-10s', issuer: 'pilot-mama-auth' }
    );
    const { nextErr } = runMiddleware(authenticateJwtOrScope(EXTENSION_TOKEN_SCOPE), expired);
    assert.ok(nextErr);
    assert.match(String(nextErr.message), /expired/i);
  });

  it('POST /auth/extension-token issues a scoped token to a session, and only to a session', async () => {
    const session = signAccessToken(user);
    const res = await request(app)
      .post('/api/v1/auth/extension-token')
      .set('Authorization', `Bearer ${session}`)
      .send({});
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.scope, EXTENSION_TOKEN_SCOPES.join(' '));
    assert.strictEqual(res.body.data.tokenType, 'extension');
    assert.ok(res.body.data.expiresAt);
    const payload: any = verifyAccessToken(res.body.data.token);
    assert.strictEqual(payload.scope, EXTENSION_TOKEN_SCOPES.join(' '));

    // Unauthenticated cannot mint.
    const anon = await request(app).post('/api/v1/auth/extension-token').send({});
    assert.strictEqual(anon.status, 401);

    // An extension token cannot mint further tokens or act as a session.
    const ext = res.body.data.token;
    const remint = await request(app)
      .post('/api/v1/auth/extension-token')
      .set('Authorization', `Bearer ${ext}`)
      .send({});
    assert.strictEqual(remint.status, 403);
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${ext}`);
    assert.strictEqual(me.status, 403);
  });
});
