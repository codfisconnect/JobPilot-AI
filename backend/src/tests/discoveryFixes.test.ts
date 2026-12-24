import { test } from 'node:test';
import assert from 'node:assert';
import {
  cleanCompanyTitle,
  identityDomain,
  isSharedAtsDomain,
  prettifySlug,
  resolveCompanyName
} from '../universalDiscovery/companyName.js';
import {
  parseWorkdayBoard,
  locationFromExternalPath,
  reqIdFromExternalPath
} from '../universalDiscovery/adapters/workday.adapter.js';
import { mapRmkJob, rmkPathPrefix, extractRmkSearchHtml } from '../universalDiscovery/adapters/successfactors.adapter.js';
import { tenantFromIcimsHost, extractIcimsJobs } from '../universalDiscovery/adapters/icims.adapter.js';
import { namesCompatible } from '../repositories/company.repository.js';
import { FieldMapperService } from '../services/fieldMapper.service.js';
import { JobNormalizationService } from '../services/jobNormalization.service.js';
import { LocationFilterService } from '../services/locationFilter.service.js';

test('company naming: slug prettifying fixes batch-1 ugly names', () => {
  assert.strictEqual(prettifySlug('temenos3'), 'Temenos');
  assert.strictEqual(prettifySlug('ihcltata'), 'IHCL');
  assert.strictEqual(prettifySlug('jiostar'), 'JioStar');
  assert.strictEqual(prettifySlug('AspireSystems1'), 'Aspire Systems');
  assert.strictEqual(prettifySlug('RHG'), 'Radisson Hotel Group');
  assert.strictEqual(prettifySlug('SWIGGY'), 'Swiggy');
  assert.strictEqual(prettifySlug('alliancewd'), 'Renault Group');
  assert.strictEqual(prettifySlug('cat'), 'Caterpillar');
  assert.strictEqual(prettifySlug('wf'), 'Wells Fargo');
  assert.strictEqual(prettifySlug('flextronics'), 'Flex');
});

test('company naming: title cleaning rejects generic titles', () => {
  assert.strictEqual(cleanCompanyTitle('Search Jobs | Marriott International Careers'), 'Marriott');
  assert.strictEqual(cleanCompanyTitle('India | Accor'), 'Accor');
  assert.strictEqual(cleanCompanyTitle('EXL Talent Acquisition Team'), 'EXL');
  assert.strictEqual(cleanCompanyTitle('Firstsource Solutions Jobs in India'), 'Firstsource Solutions');
  assert.strictEqual(cleanCompanyTitle('India'), '');
  assert.strictEqual(cleanCompanyTitle('Search Jobs'), '');
  assert.strictEqual(
    resolveCompanyName({ title: 'Chennai Tech Centre | Kuehne+Nagel', slug: 'kuehne-nagel' }),
    'Kuehne+Nagel'
  );
});

test('company identity: shared ATS domains are tenant-qualified, never reused', () => {
  assert.strictEqual(isSharedAtsDomain('smartrecruiters.com'), true);
  assert.strictEqual(isSharedAtsDomain('careers.smartrecruiters.com'), true);
  assert.strictEqual(isSharedAtsDomain('wipro.com'), false);
  assert.strictEqual(
    identityDomain('careers.smartrecruiters.com', 'AspireSystems1'),
    'aspiresystems1.smartrecruiters.com'
  );
  assert.strictEqual(identityDomain('jobs.smartrecruiters.com', 'RHG'), 'rhg.smartrecruiters.com');
  assert.strictEqual(identityDomain('smartrecruiters.com', ''), undefined);
  assert.strictEqual(identityDomain('careers.wipro.com', 'wipro'), 'careers.wipro.com');
  // Aspire must never resolve to the Freshworks company record.
  assert.strictEqual(namesCompatible('Freshworks', 'Aspire Systems'), false);
  assert.strictEqual(namesCompatible('SWIGGY', 'Radisson Hotel Group'), false);
  assert.strictEqual(namesCompatible('Wipro', 'Wipro Limited'), true);
});

test('workday board parsing: locale, impl and myworkdaysite shapes', () => {
  assert.deepStrictEqual(
    parseWorkdayBoard('https://kone.wd3.myworkdayjobs.com/en-US/Careers'),
    { tenant: 'kone', site: 'Careers', host: 'kone.wd3.myworkdayjobs.com' }
  );
  assert.deepStrictEqual(
    parseWorkdayBoard('https://wd1.myworkdaysite.com/recruiting/wf/WellsFargoJobs'),
    { tenant: 'wf', site: 'WellsFargoJobs', host: 'wd1.myworkdaysite.com' }
  );
  assert.strictEqual(
    parseWorkdayBoard('https://temenos3.impl-wd103.myworkdayjobs.com/Temenoscareers')?.tenant,
    'temenos3'
  );
  assert.strictEqual(
    parseWorkdayBoard('https://alliancewd.wd3.myworkdayjobs.com/renault-group-careers')?.site,
    'renault-group-careers'
  );
});

test('workday externalPath: req id and location slug (Renault bulletFields trap)', () => {
  assert.strictEqual(
    reqIdFromExternalPath('/job/Chennai/Process-Analyst_JOBREQ_50292628'),
    'JOBREQ_50292628'
  );
  assert.strictEqual(reqIdFromExternalPath('/job/Chennai/Title_JR10034943'), 'JR10034943');
  assert.strictEqual(locationFromExternalPath('/job/SHELL-CENTRE--CHENNAI/Title_R216196-1'), 'SHELL CENTRE CHENNAI');
});

test('successfactors RMK: path prefix and job mapping incl. custom fields', () => {
  assert.strictEqual(rmkPathPrefix('https://jobs.cmacgm-group.com/CMACGM/'), '/CMACGM');
  assert.strictEqual(rmkPathPrefix('https://careers.wipro.com/'), '');
  assert.strictEqual(rmkPathPrefix('https://careers.firstsource.com/India/go/India-Jobs/655444/'), '');

  const wipro = mapRmkJob(
    {
      id: '40585',
      unifiedStandardTitle: 'Configurator - L4',
      urlTitle: 'Configurator-L4',
      sfstd_jobLocation_obj: ['Chennai'],
      jobLocationState: ['Tamil Nadu'],
      jobLocationCountry: ['India']
    },
    'https://careers.wipro.com',
    'Wipro'
  );
  assert.strictEqual(wipro?.location, 'Chennai, Tamil Nadu, India');
  assert.strictEqual(wipro?.applicationUrl, 'https://careers.wipro.com/job/Configurator-L4/40585/');

  const hcl = mapRmkJob(
    { id: '205438', unifiedStandardTitle: 'Senior Technical Lead', urlTitle: 'Senior-Technical-Lead', custprimecity: 'Chennai', custCountryRegion: ['India'] },
    'https://careers.hcltech.com',
    'HCLTech'
  );
  assert.strictEqual(hcl?.city, 'Chennai');
  assert.strictEqual(hcl?.country, 'India');
});

test('successfactors RMK search HTML: job links with locations', () => {
  const html = `<table><tr><td><a href="/job/Chennai-Coordinator-Finance/62281444/">Coordinator - Finance</a></td>
    <td class="jobLocation">Chennai, IN</td></tr></table>`;
  const jobs = extractRmkSearchHtml(html, 'https://careers.firstsource.com', 'Firstsource');
  assert.strictEqual(jobs.length, 1);
  assert.strictEqual(jobs[0].externalJobId, '62281444');
  assert.strictEqual(jobs[0].location, 'Chennai, IN');
});

test('icims: tenant from hosted host and row extraction', () => {
  assert.strictEqual(tenantFromIcimsHost('careersind-prodapt.icims.com'), 'prodapt');
  assert.strictEqual(tenantFromIcimsHost('careers-acme.icims.com'), 'acme');
  const html = `<div class="iCIMS_JobsTable"><div class="row">
    <span class="title"><a href="/jobs/1234/engineer/job">Engineer</a></span>
    <span class="iCIMS_JobLocation">Chennai, India</span></div></div>`;
  const jobs = extractIcimsJobs(html, 'https://careersind-prodapt.icims.com', 'Prodapt');
  assert.strictEqual(jobs.length, 1);
  assert.strictEqual(jobs[0].location, 'Chennai, India');
});

test('mapping guards: undefined mappingConfig / description no longer crash sync', () => {
  const mapped = FieldMapperService.mapRecord(
    { postingTitle: 'Dev' },
    undefined as any,
    { companyName: 'Infosys', careersUrl: 'https://career.infosys.com', sourceType: 'ATS', sourceName: 'Infosys' }
  );
  assert.strictEqual(mapped, null); // no title field mapped -> invalid, not a throw

  const normalized = JobNormalizationService.normalize({
    title: 'Dev',
    location: 'CHENNAI',
    country: 'India'
  } as any);
  assert.strictEqual(normalized.title, 'Dev');
  assert.strictEqual(normalized.description, 'Dev');
});

test('location filter: TN with India context keeps, bare TN drops', () => {
  const keep = (input: any) => LocationFilterService.evaluate(input, 'chennai').keep;
  assert.strictEqual(keep({ location: 'Chennai, TN, India' }), true);
  assert.strictEqual(keep({ location: 'Madurai, TN', country: 'IN' }), true);
  assert.strictEqual(keep({ location: 'Nashville, TN' }), false);
  assert.strictEqual(keep({ location: 'SHELL CENTRE CHENNAI' }), true);
});
