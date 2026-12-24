import { test } from 'node:test';
import assert from 'node:assert';
import { parseZohoRecruitBoard, mapZohoRecruitJob } from '../universalDiscovery/adapters/zohoRecruit.adapter.js';
import { extractKekaGuid, mapKekaJob, locationFromKekaDescription } from '../universalDiscovery/adapters/keka.adapter.js';
import { parseCsodBoard, mapCsodJob } from '../universalDiscovery/adapters/csod.adapter.js';
import { mapAmazonJob } from '../universalDiscovery/adapters/amazonJobs.adapter.js';
import { extractTurbohireOrgId, mapTurbohireJob } from '../universalDiscovery/adapters/turbohire.adapter.js';
import { extractWorkdayBoardFromHtml, knownWorkdayBoardForDomain } from '../universalDiscovery/adapters/workday.adapter.js';
import { nextPageUrl } from '../universalDiscovery/adapters/adapterUtils.js';
import { withTimeout } from '../utils/withTimeout.js';
import { ADAPTER_BACKED_SOURCE_TYPES } from '../services/jobSourceDiscovery.service.js';
import { identityDomain } from '../universalDiscovery/companyName.js';
import { LocationFilterService } from '../services/locationFilter.service.js';

test('zoho recruit: board parse + job map (batch-2A Agilisium/Yubi shapes)', () => {
  assert.deepStrictEqual(parseZohoRecruitBoard('https://agilisium.zohorecruit.com/jobs/Careers'), {
    host: 'agilisium.zohorecruit.com', tenant: 'agilisium', pageName: 'Careers'
  });
  assert.strictEqual(parseZohoRecruitBoard('https://go-yubi.zohorecruit.in/jobs/Careers')?.tenant, 'go-yubi');
  assert.strictEqual(parseZohoRecruitBoard('https://careers.zohocorp.com/jobs/Careers')?.tenant, 'zoho');
  assert.strictEqual(parseZohoRecruitBoard('https://example.com/jobs/Careers'), null);

  const job = mapZohoRecruitJob(
    { id: '66789000018379001', Posting_Title: 'Senior Software Engineer-Frontend', City: 'Chennai', Country: 'India', Job_Type: 'Full time', $url: 'https://go-yubi.zohorecruit.in/jobs/Careers/66789000018379001/x?source=CareerSite' },
    'go-yubi.zohorecruit.in', 'Careers'
  );
  assert.strictEqual(job?.title, 'Senior Software Engineer-Frontend');
  assert.strictEqual(job?.location, 'Chennai, India');
  assert.strictEqual(
    LocationFilterService.evaluate({ location: job?.location, city: job?.city, country: job?.country }, 'india').keep,
    true
  );
  const dubai = mapZohoRecruitJob({ id: '1', Posting_Title: 'X', City: 'Dubai', Country: 'United Arab Emirates' }, 'h', 'Careers');
  assert.strictEqual(
    LocationFilterService.evaluate({ location: dubai?.location, city: dubai?.city, country: dubai?.country }, 'india').keep,
    false
  );
});

test('keka: GUID extraction + location fallback from description', () => {
  const html = `fetch('/ats/documents/ffab7c1d-4cc3-4518-b0a7-7e0b9ebb461e/careerportal/abc.html')`;
  assert.strictEqual(extractKekaGuid(html), 'ffab7c1d-4cc3-4518-b0a7-7e0b9ebb461e');
  assert.strictEqual(extractKekaGuid('<html></html>'), null);
  assert.strictEqual(
    locationFromKekaDescription('<h3>Location - Chennai (Work from office)</h3><h3>Experience - 1-3 years</h3>'),
    'Chennai'
  );
  const job = mapKekaJob(
    { id: 100035, title: 'Channel Sales Executive', description: '<h3>Location - Chennai (Work from office)</h3>', departmentName: 'Partnership', publishedOn: '2026-12-10T10:09:49.773Z' },
    'surveysparrow.keka.com'
  );
  assert.strictEqual(job?.location, 'Chennai');
  assert.strictEqual(job?.applicationUrl, 'https://surveysparrow.keka.com/careers/jobdetails/100035');
  const located = mapKekaJob(
    { id: 1, title: 'Dev', jobLocations: [{ city: 'Chennai', state: 'TN', countryName: 'India' }] },
    'surveysparrow.keka.com'
  );
  assert.strictEqual(located?.location, 'Chennai, TN, India');
});

test('csod: board parse needs corp+token; job map', () => {
  const html = 'csod.context={"corp":"apollotyres","endpoints":{"cloud":"https://uk.api.csod.com/"},"token":"abc.def"}';
  const board = parseCsodBoard('https://apollotyres.csod.com/ux/ats/careersite/1/home?c=apollotyres', html);
  assert.strictEqual(board?.corp, 'apollotyres');
  assert.strictEqual(board?.careerSiteId, 1);
  assert.strictEqual(board?.cloudBase, 'https://uk.api.csod.com');
  assert.strictEqual(parseCsodBoard('https://apollotyres.csod.com/ux/ats/careersite/1/home?c=apollotyres', '<html/>'), null);

  const job = mapCsodJob(
    { requisitionId: 2503, displayJobTitle: 'Planner', locations: [{ state: 'GA', country: 'US' }], externalDescription: '<p>Hello</p>', postingEffectiveDate: '12/24/2026' },
    'apollotyres', 1
  );
  assert.strictEqual(job?.location, 'GA, US');
  assert.strictEqual(job?.description, 'Hello');
  assert.strictEqual(
    LocationFilterService.evaluate({ location: job?.location, country: job?.country }, 'india').keep,
    false
  );
});

test('amazon jobs: map + India keep', () => {
  const job = mapAmazonJob({
    id_icims: '10621750', title: 'Transportation Specialist I, Relay Ops', city: 'Hyderabad - Virtual',
    state: 'TS', country_code: 'IND', location: 'IN, TS, Hyderabad - Virtual',
    posted_date: 'December  7, 2026', job_path: '/en/jobs/10621750/x', description: 'Desc<br/>more'
  });
  assert.strictEqual(job?.applicationUrl, 'https://www.amazon.jobs/en/jobs/10621750/x');
  assert.strictEqual(job?.description, 'Desc\nmore');
  assert.strictEqual(
    LocationFilterService.evaluate({ location: job?.location, city: job?.city, country: job?.country }, 'india').keep,
    true
  );
});

test('turbohire: orgId extraction + defensive map', () => {
  const html = 'href="https://hiringsolutions.blob.core.windows.net/company/18b62a1d-bdb3-4bfc-a33b-be896e18431d/2025/logo.jpg"';
  assert.strictEqual(extractTurbohireOrgId(html), '18b62a1d-bdb3-4bfc-a33b-be896e18431d');
  const job = mapTurbohireJob(
    { JobId: 'abc', JobTitle: 'Engineer', Locations: [{ City: 'Chennai', Country: 'India' }], JobDescription: '<p>Work</p>' },
    'saintgobain.turbohire.co'
  );
  assert.strictEqual(job?.location, 'Chennai, India');
  assert.strictEqual(job?.title, 'Engineer');
});

test('workday: tenant/site extracted from landing-page job links (Concentrix)', () => {
  const html = [
    'https://cnx.wd1.myworkdayjobs.com/external_global/job/BEN-COTONOU/X_R1791762',
    'https://cnx.wd1.myworkdayjobs.com/external_global/job/BRA-Barueri/Y_R1792584',
    'https://other.wd3.myworkdayjobs.com/External/job/Z_R1'
  ].join(' ');
  const board = extractWorkdayBoardFromHtml(html);
  assert.strictEqual(board?.tenant, 'cnx');
  assert.strictEqual(board?.site, 'external_global');
  assert.strictEqual(board?.host, 'cnx.wd1.myworkdayjobs.com');
  assert.strictEqual(extractWorkdayBoardFromHtml('<html>no links</html>'), null);
});

test('html pagination: page/pg params only', () => {
  assert.strictEqual(
    nextPageUrl('https://www.capgemini.com/in-en/careers/join-capgemini/job-search/?page=1&size=11&country_code=in-en', 2),
    'https://www.capgemini.com/in-en/careers/join-capgemini/job-search/?page=2&size=11&country_code=in-en'
  );
  assert.ok(nextPageUrl('https://www.accenture.com/in-en/careers/jobsearch?jk=&sb=1&pg=1', 3)?.includes('pg=3'));
  assert.strictEqual(nextPageUrl('https://example.com/careers', 2), null);
});

test('withTimeout: hung discovery auto-fails instead of hanging the batch', async () => {
  await assert.rejects(
    withTimeout(new Promise(() => {}), 50, 'Discovery for https://example.com'),
    /timed out after 0s|timed out/
  );
  assert.strictEqual(await withTimeout(Promise.resolve(42), 1000, 'x'), 42);
});

test('round-3 source types re-sync via adapter rediscovery; tenant identity domains', () => {
  for (const t of ['ZOHO_RECRUIT', 'KEKA', 'CSOD', 'AMAZON_JOBS', 'TURBOHIRE']) {
    assert.ok(ADAPTER_BACKED_SOURCE_TYPES.has(t), t);
  }
  assert.strictEqual(identityDomain('agilisium.zohorecruit.com', 'agilisium'), 'agilisium.zohorecruit.com');
  assert.strictEqual(identityDomain('surveysparrow.keka.com', 'surveysparrow'), 'surveysparrow.keka.com');
  assert.strictEqual(identityDomain('apollotyres.csod.com', 'apollotyres'), 'apollotyres.csod.com');
});

test('concentrix: known landing board fallback + locale workday links', () => {
  assert.deepStrictEqual(knownWorkdayBoardForDomain('jobs.concentrix.com'), {
    tenant: 'cnx', site: 'external_global', host: 'cnx.wd1.myworkdayjobs.com', companyName: 'Concentrix'
  });
  assert.strictEqual(knownWorkdayBoardForDomain('example.com'), null);
  const html = '<a href="https://cnx.wd1.myworkdayjobs.com/en-US/external_global/job/Chennai/Role_R123">x</a>';
  assert.deepStrictEqual(extractWorkdayBoardFromHtml(html), {
    tenant: 'cnx', site: 'external_global', host: 'cnx.wd1.myworkdayjobs.com'
  });
});

test('amazon: rawPayload is slim (no duplicated description)', () => {
  const job = mapAmazonJob({
    id_icims: 123, title: 'SDE', city: 'Chennai', state: 'Tamil Nadu', country_code: 'IND',
    posted_date: '2026-12-24', job_path: '/en/jobs/123/sde',
    description: '<p>' + 'x'.repeat(5000) + '</p>'
  });
  assert.ok(job);
  assert.strictEqual((job!.rawPayload as any).description, undefined);
  assert.strictEqual((job!.rawPayload as any).id_icims, 123);
  assert.ok((job!.description || '').length > 1000);
});
