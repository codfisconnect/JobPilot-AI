import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { safeFetchUrl } from '../../utils/safeFetch.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { safeParseJson } from '../../utils/safeJson.js';
import { DateExtractionService } from '../dateExtraction.service.js';
import { identityDomain, prettifySlug } from '../companyName.js';

export class SmartRecruitersAdapter implements IJobSourceStrategy {
  public readonly name = 'SMARTRECRUITERS_ADAPTER';
  public readonly priority = 15;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'SMARTRECRUITERS') return true;
    if (context.normalizedUrl.domain.includes('smartrecruiters.com')) return true;
    if (context.initialHtml && context.initialHtml.includes('smartrecruiters.com')) return true;
    return false;
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl } = context;
    let companyIdentifier = '';

    const match = normalizedUrl.normalizedUrl.match(/smartrecruiters\.com\/([^/?#]+)/i);
    if (match && match[1]) {
      companyIdentifier = match[1];
    } else {
      companyIdentifier = normalizedUrl.domain.split('.')[0];
    }

    const endpoint = `https://api.smartrecruiters.com/v1/companies/${companyIdentifier}/postings`;
    logger.info(`[SmartRecruitersAdapter] Querying SmartRecruiters API at ${endpoint}`);

    const allJobs: DiscoveredJobRaw[] = [];
    let expectedCount: number | null = null;
    const companyName = prettifySlug(companyIdentifier);

    try {
     for (let offset = 0; offset < 5000; offset += 100) {
      const res = await safeFetchUrl(`${endpoint}?limit=100&offset=${offset}`, { timeoutMs: 30000 });
      if (res.status === 200 && res.text) {
        const jsonResult = safeParseJson(res.text, res.contentType || res.headers?.['content-type']);
        if (!jsonResult.success || !jsonResult.data) {
          logger.warn(`[SmartRecruitersAdapter] Non-JSON response received`);
          return { matched: false } as any;
        }
        const payload = jsonResult.data;
        expectedCount = payload.totalFound !== undefined ? payload.totalFound : (payload.content ? payload.content.length : null);
        const rawJobs = payload.content || [];
        if (rawJobs.length === 0) break;

        for (const item of rawJobs) {
          const loc = item.location ? `${item.location.city || ''}, ${item.location.country || ''}`.trim().replace(/^,\s*|,\s*$/g, '') : undefined;
          const dateResult = DateExtractionService.extractPublicationDate(item, 'releasedDate', 'ATS_API');

          allJobs.push({
            externalJobId: String(item.id || ''),
            title: item.name || 'Job Opening',
            location: loc || undefined,
            city: item.location?.city || undefined,
            country: item.location?.country || undefined,
            workMode: item.location?.remote ? 'REMOTE' : undefined,
            department: item.department?.label || undefined,
            employmentType: item.typeOfEmployment?.label || 'FULL_TIME',
            description: item.jobAd?.sections?.jobDescription?.text || undefined,
            applicationUrl: `https://jobs.smartrecruiters.com/${companyIdentifier}/${item.id}`,
            postedAt: dateResult.sourcePublishedAt || undefined,
            sourcePublishedAt: dateResult.sourcePublishedAt,
            firstDiscoveredAt: dateResult.firstDiscoveredAt,
            sourceDateField: dateResult.sourceDateField,
            sourceDatePrecision: dateResult.sourceDatePrecision,
            sourceTimezone: dateResult.sourceTimezone,
            dateSourceType: dateResult.dateSourceType,
            rawPostingDate: dateResult.rawPostingDate,
            rawPayload: item
          });
        }
        if (expectedCount !== null && allJobs.length >= expectedCount) break;
        if (rawJobs.length < 100) break;
      } else {
        break;
      }
     }
    } catch (err: any) {
      logger.warn(`[SmartRecruitersAdapter] Failed to fetch company ${companyIdentifier}: ${err.message}`);
    }

    const completeness = CompletenessEstimatorService.evaluate(allJobs.length, expectedCount);

    return {
      matched: allJobs.length > 0,
      strategyName: this.name,
      sourceType: 'SMARTRECRUITERS',
      atsType: 'SMARTRECRUITERS',
      jobsEndpoint: endpoint,
      httpMethod: 'GET',
      companyName,
      officialDomain: identityDomain(normalizedUrl.domain, companyIdentifier) || normalizedUrl.domain,
      jobs: allJobs,
      expectedJobCount: expectedCount,
      completeness: completeness.completeness,
      paginationSupported: true,
      mappingConfig: {
        externalJobIdField: 'id',
        titleField: 'name',
        locationField: 'location.city',
        applicationUrlField: 'ref'
      }
    };
  }
}
