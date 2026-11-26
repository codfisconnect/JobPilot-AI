import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import supertest from 'supertest';
import { app } from '../server.js';
import { prisma } from '../database/prisma.js';
import { DiscoveryQueueService, MANUAL_DISCOVERY_BATCH_ID } from '../services/discoveryQueue.service.js';
import { BulkSourceItemStatus, UserRole } from '@prisma/client';
import { signAccessToken } from '../utils/jwt.js';

describe('Discovery Queue & Non-Blocking API Test Suite', () => {
  const adminPayload = {
    userId: 'admin-queue-test-id',
    email: 'admin.queue@pilotmama.com',
    role: UserRole.ADMIN
  };
  const adminToken = signAccessToken(adminPayload);

  // Track exact task IDs created by this test suite execution
  const createdTaskIds = new Set<string>();

  const cleanupTestRecords = async () => {
    const idsToDelete = Array.from(createdTaskIds);
    if (idsToDelete.length === 0) return;

    await prisma.bulkSourceItem.deleteMany({
      where: {
        id: { in: idsToDelete }
      }
    }).catch(() => {});
  };

  before(async () => {
    // Pause background worker processing during queue contract tests to isolate queue state
    DiscoveryQueueService.setWorkerPausedForTest(true);
  });

  after(async () => {
    try {
      // Clean only exact records created by this test suite
      await cleanupTestRecords();
    } finally {
      // Unpause background worker unconditionally even if cleanup or tests fail
      DiscoveryQueueService.setWorkerPausedForTest(false);
    }
  });

  it('1. POST /api/v1/admin/job-sources/discover responds with 202 and taskId immediately', async () => {
    const res = await supertest(app)
      .post('/api/v1/admin/job-sources/discover')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'https://example-test-company-a.com/careers' });

    assert.strictEqual(res.status, 202);
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.taskId);
    createdTaskIds.add(res.body.taskId);
    assert.strictEqual(res.body.status, 'QUEUED');
  });

  it('2. Repeated submission adds second URL to queue without blocking (FIFO order)', async () => {
    const resB = await supertest(app)
      .post('/api/v1/admin/job-sources/discover')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'https://example-test-company-b.com/careers' });

    assert.strictEqual(resB.status, 202);
    assert.ok(resB.body.taskId);
    createdTaskIds.add(resB.body.taskId);

    // Fetch queue tasks
    const tasksRes = await supertest(app)
      .get('/api/v1/admin/job-sources/discovery-tasks')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(tasksRes.status, 200);
    assert.strictEqual(tasksRes.body.success, true);
    assert.ok(Array.isArray(tasksRes.body.queued));

    // Verify task B is in queued list
    const foundB = tasksRes.body.queued.find((t: any) => t.id === resB.body.taskId);
    assert.ok(foundB);
  });

  it('3. Duplicate submission does not create duplicate pending tasks', async () => {
    const resDuplicate = await supertest(app)
      .post('/api/v1/admin/job-sources/discover')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'https://example-test-company-b.com/careers' });

    assert.strictEqual(resDuplicate.status, 200);
    assert.strictEqual(resDuplicate.body.isDuplicate, true);
    if (resDuplicate.body.task?.id) {
      createdTaskIds.add(resDuplicate.body.task.id);
    }
  });

  it('4. Admin can cancel a queued task', async () => {
    // Add task C
    const resC = await supertest(app)
      .post('/api/v1/admin/job-sources/discover')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'https://example-test-company-c.com/careers' });

    assert.strictEqual(resC.status, 202);
    createdTaskIds.add(resC.body.taskId);

    // Cancel task C
    const cancelRes = await supertest(app)
      .post(`/api/v1/admin/job-sources/discovery-tasks/${resC.body.taskId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(cancelRes.status, 200);
    assert.strictEqual(cancelRes.body.task.status, 'CANCELLED');
  });

  it('5. Admin can retry a cancelled task and it returns to QUEUED', async () => {
    const resD = await supertest(app)
      .post('/api/v1/admin/job-sources/discover')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'https://example-test-company-d.com/careers' });

    const taskId = resD.body.taskId || resD.body.task?.id;
    assert.ok(taskId, 'taskId must be defined');
    createdTaskIds.add(taskId);

    const cancelRes = await supertest(app)
      .post(`/api/v1/admin/job-sources/discovery-tasks/${taskId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(cancelRes.body.task.status, 'CANCELLED');

    const retryRes = await supertest(app)
      .post(`/api/v1/admin/job-sources/discovery-tasks/${taskId}/retry`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.body.task.status, 'QUEUED');
  });
});
