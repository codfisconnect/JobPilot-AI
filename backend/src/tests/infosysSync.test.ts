import { test } from 'node:test';
import assert from 'node:assert';
import {
  DiscoveryResult,
  mergeRediscoveryIntoDiscovery,
  needsAdapterRediscovery
} from '../services/jobSourceDiscovery.service.js';
import { FieldMapperService } from '../services/fieldMapper.service.js';
import { JobNormalizationService } from '../services/jobNormalization.service.js';
import { LocationFilterService } from '../services/locationFilter.service.js';

// Regression tests for the 24 Dec 2026 sync bugs:
// - Infosys manual sync: 0 created / 0 updated / 1,003 skipped. The source
//   was onboarded before its adapter declared a mappingConfig, so the
//   stored config mapping was empty; stored-config sync fetched the
//   gateway JSON directly and mapRecord returned null (no titleField)
//   for every record.
// - EXL / DP World manual sync discovered 1 job each: stored-config sync
//   fetched the Oracle endpoint bare and extractJobsArray returned the
//   1-item `items` search wrapper instead of requisitionList.
// Fix: adapter-backed source types re-run universal discovery on sync
// (mergeRediscoveryIntoDiscovery refreshes jobs + mapping), and
// extractJobsArray unwraps Oracle requisitionList as a fallback.

const defaults = {
  companyName: 'Infosys',
  companyDomain: 'infosys.com',
  careersUrl: 'https://career.infosys.com/jobs?location=CHENNAI',
  sourceType: 'ATS_JOB_BOARD',
  sourceName: 'Infosys'
};

// Shape of one Infosys gateway record (intapgateway getCareerSearchJobs).
const infosysRecord = {
  referenceCode: 'INFSYS-EXTERNAL-258115',
  postingId: 256137,
  requisitionId: 258115,
  postingTitle: 'Senior Associate Consultant',
  roleDesignation: 'Senior Associate Consultant',
  location: 'CHENNAI',
  country: 'India',
  postingDescription: 'NA',
  technicalRequirement: 'Java, Spring Boot',
  rolesResponsibilities: 'Build services',
  unit: 'DNA',
  functionalArea: 'Engineering',
  minExperienceLevel: 3,
  maxExperienceLevel: 5,
  sourceId: 1,
  createdOn: '2026-12-23T12:35:21.143235',
  skills: null
};

const infosysAdapterMapping = {
  externalJobIdField: 'referenceCode',
  titleField: 'postingTitle',
  locationField: 'location',
  countryField: 'country',
  descriptionField: 'postingDescription'
};

function storedDiscovery(overrides: Partial<DiscoveryResult>): DiscoveryResult {
  return {
    detectedType: 'ATS_JOB_BOARD',
    sourceUrl: 'https://career.infosys.com/jobs?location=CHENNAI',
    jobsEndpoint:
      'https://intapgateway.infosysapps.com/careersci/search/intapjbsrch/getCareerSearchJobs?sourceId=1,21&searchText=ALL',
    companyName: 'Infosys',
    officialDomain: 'infosys.com',
    jobCount: 1003,
    mappingConfig: {},
    sampleJobs: [],
    ...overrides
  };
}

test('adapter-backed stored sources re-run discovery on sync; generic ones do not', () => {
  for (const detectedType of [
    'ATS_JOB_BOARD', // Infosys, Phenom
    'ORACLE_RECRUITING', // EXL, DP World, Marriott
    'WORKDAY',
    'SAP_SUCCESSFACTORS',
    'SMARTRECRUITERS',
    'GREENHOUSE',
    'LEVER',
    'ASHBY',
    'ICIMS',
    'SPECIALIZED_ATS'
  ]) {
    assert.strictEqual(
      needsAdapterRediscovery(storedDiscovery({ detectedType })),
      true,
      detectedType
    );
  }
  for (const detectedType of ['JSON_API', 'DIRECT_JSON', 'HTML', 'EMBEDDED_DATA', 'JSON_LD', 'BROWSER_RENDERED']) {
    assert.strictEqual(
      needsAdapterRediscovery(storedDiscovery({ detectedType })),
      false,
      detectedType
    );
  }
  // Onboarding already carries adapter jobs: no second discovery.
  assert.strictEqual(
    needsAdapterRediscovery(storedDiscovery({ allDiscoveredJobs: [{ title: 'X' }] })),
    false
  );
});

test('Infosys: stale empty mapping skips every record (the prod bug)', () => {
  const mapped = FieldMapperService.mapRecord(infosysRecord, {}, defaults);
  assert.strictEqual(mapped, null);
});

test('Infosys: rediscovery refreshes stale mapping and jobs map + pass location filter', () => {
  const discovery = storedDiscovery({});
  const adapterJob = {
    externalJobId: infosysRecord.referenceCode,
    title: infosysRecord.postingTitle,
    location: 'CHENNAI',
    country: 'India',
    city: 'CHENNAI',
    description: infosysRecord.technicalRequirement,
    applicationUrl:
      'https://career.infosys.com/jobdesc?jobReferenceCode=INFSYS-EXTERNAL-258115&sourceId=1',
    rawPayload: infosysRecord
  };
  const rawRecords = mergeRediscoveryIntoDiscovery(discovery, {
    allDiscoveredJobs: [adapterJob],
    expectedJobCount: 1003,
    completeness: 'COMPLETE',
    mappingConfig: infosysAdapterMapping,
    jobsEndpoint: discovery.jobsEndpoint
  });

  assert.strictEqual(rawRecords.length, 1);
  assert.strictEqual(discovery.mappingConfig.titleField, 'postingTitle');
  assert.strictEqual(discovery.expectedJobCount, 1003);
  // Company identity stays as stored (no duplicate company on re-sync).
  assert.strictEqual(discovery.companyName, 'Infosys');
  assert.strictEqual(discovery.detectedType, 'ATS_JOB_BOARD');

  // Same mapping step syncDiscoveredSource performs per record.
  const mapped = FieldMapperService.mapRecord(
    rawRecords[0].rawPayload,
    discovery.mappingConfig,
    defaults
  );
  assert.ok(mapped);
  assert.strictEqual(mapped.title, 'Senior Associate Consultant');
  assert.strictEqual(mapped.externalJobId, 'INFSYS-EXTERNAL-258115');
  assert.strictEqual(mapped.location, 'CHENNAI');
  assert.strictEqual(mapped.country, 'India');

  const normalized = JobNormalizationService.normalize(mapped);
  assert.strictEqual(LocationFilterService.evaluate(normalized, 'chennai').keep, true);
  assert.strictEqual(LocationFilterService.evaluate(normalized, 'india').keep, true);
});

test('rediscovery with no jobs leaves stored discovery untouched (fallback fetch)', () => {
  const discovery = storedDiscovery({});
  assert.deepStrictEqual(mergeRediscoveryIntoDiscovery(discovery, null), []);
  assert.deepStrictEqual(
    mergeRediscoveryIntoDiscovery(discovery, { allDiscoveredJobs: [] }),
    []
  );
  assert.deepStrictEqual(discovery.mappingConfig, {});
});

test('Oracle: extractJobsArray unwraps requisitionList, not the 1-item items wrapper', () => {
  const payload = {
    items: [
      {
        TotalJobsCount: 2347,
        requisitionList: [
          {
            Id: '12345',
            Title: 'Executive - Coding Auditor',
            PrimaryLocation: 'Chennai, Tamil Nadu, India',
            PrimaryLocationCountry: 'IN',
            ShortDescriptionStr: 'Audit coding'
          },
          {
            Id: '12346',
            Title: 'Assistant Manager - Operations',
            PrimaryLocation: 'Noida, Uttar Pradesh, India',
            PrimaryLocationCountry: 'IN',
            ShortDescriptionStr: 'Ops'
          }
        ]
      }
    ]
  };
  const { jobs, rootPath } = FieldMapperService.extractJobsArray(payload);
  assert.strictEqual(rootPath, 'items[0].requisitionList');
  assert.strictEqual(jobs.length, 2);

  const mapped = FieldMapperService.mapRecord(
    jobs[0],
    { titleField: 'Title', locationField: 'PrimaryLocation', externalJobIdField: 'Id' },
    { ...defaults, companyName: 'EXL', sourceType: 'ORACLE_RECRUITING', sourceName: 'EXL' }
  );
  assert.ok(mapped);
  assert.strictEqual(mapped.title, 'Executive - Coding Auditor');
  assert.strictEqual(mapped.externalJobId, '12345');
  assert.match(mapped.location, /Chennai/);
});
