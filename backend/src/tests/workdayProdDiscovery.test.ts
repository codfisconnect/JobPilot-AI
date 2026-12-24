import { test } from 'node:test';
import assert from 'node:assert';
import { WorkdayAdapter } from '../universalDiscovery/adapters/workday.adapter.js';
import { UrlNormalizationService } from '../universalDiscovery/urlNormalization.service.js';
import { SourceFingerprintService } from '../universalDiscovery/sourceFingerprint.service.js';

// Production bulk import failed every *.myworkdayjobs.com board while the
// same adapter worked from a dev VM (WAF/rate-limit signature). The adapter
// must retry transient 403/429/5xx and surface the real HTTP status.
process.env.DISCOVERY_RETRY_BACKOFF_MS = '1';

function contextFor(url: string) {
  const normalizedUrl = UrlNormalizationService.normalize(url);
  return {
    normalizedUrl,
    fingerprint: SourceFingerprintService.fingerprint(normalizedUrl, ''),
    initialHtml: '',
    initialResponseHeaders: {}
  } as any;
}

const okBody = JSON.stringify({
  total: 1,
  jobPostings: [
    {
      title: 'Engineer',
      locationsText: 'Chennai, Tamil Nadu, India',
      externalPath: '/job/Chennai/Engineer_JR123',
      bulletFields: ['JR123']
    }
  ]
});

test('workday: retries 403 then succeeds', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls < 3) {
      return new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/html' } });
    }
    return new Response(okBody, { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  try {
    const result = await new WorkdayAdapter().execute(
      contextFor('https://kone.wd3.myworkdayjobs.com/en-US/Careers')
    );
    assert.strictEqual(calls, 3);
    assert.strictEqual(result.matched, true);
    assert.strictEqual(result.jobs.length, 1);
    assert.strictEqual(result.error, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('workday: persistent 403 surfaces HTTP status in result.error', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response('Access Denied', { status: 403, headers: { 'content-type': 'text/html' } });
  }) as any;
  try {
    const result = await new WorkdayAdapter().execute(
      contextFor('https://cat.wd5.myworkdayjobs.com/CaterpillarCareers')
    );
    assert.strictEqual(calls, 3); // retried, not one-shot
    assert.strictEqual(result.matched, false);
    assert.match(result.error || '', /HTTP 403/);
    assert.match(result.error || '', /cat\/CaterpillarCareers/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
