import { describe, it } from 'node:test';
import assert from 'node:assert';
import { UniversalDiscoveryOrchestrator } from '../../universalDiscovery/universalDiscoveryOrchestrator.js';

describe('Live Connector External Smoke Tests (Run outside normal CI)', () => {
  it('Live Smoke: Bahwan CyberTek on RippleHire live endpoint', async () => {
    const url = 'https://bahwancybertek.ripplehire.com/candidate/?token=ncskoGgjoqYnuqre7tUl&source=CAREERSITE#list';
    const result = await UniversalDiscoveryOrchestrator.discover(url);

    assert.strictEqual(result.atsType, 'RIPPLEHIRE');
    assert.strictEqual(result.strategy, 'RIPPLEHIRE_ADAPTER');
    assert.ok(result.discoveredJobCount > 0, `Expected live discovered jobs, got: ${result.discoveredJobCount}`);
  });

  it('Live Smoke: Synechron live careers website', async () => {
    const url = 'https://www.synechron.com/careers';
    const result = await UniversalDiscoveryOrchestrator.discover(url);

    assert.ok(result.discoveredJobCount > 0, `Expected live jobs for Synechron, got: ${result.discoveredJobCount}`);
  });

  it('Live Smoke: Publicis Sapient live careers website', async () => {
    const url = 'https://careers.publicissapient.com/job-search';
    const result = await UniversalDiscoveryOrchestrator.discover(url);

    assert.ok(result.discoveredJobCount >= 100, `Expected live jobs for Publicis Sapient, got: ${result.discoveredJobCount}`);
  });

  it('Live Smoke: Raintech Software live careers portal', async () => {
    const url = 'https://raintechsoftware.com/careers#openings';
    const result = await UniversalDiscoveryOrchestrator.discover(url);

    assert.strictEqual(result.officialDomain, 'raintechsoftware.com');
    assert.ok(result.discoveredJobCount >= 1, `Expected live jobs for Raintech, got: ${result.discoveredJobCount}`);
  });
});
