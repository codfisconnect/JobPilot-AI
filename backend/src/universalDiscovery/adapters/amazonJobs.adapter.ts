import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { fetchJson, stripHtml, parseDateSafe, joinLocation } from './adapterUtils.js';

/**
 * Amazon Jobs (amazon.jobs). Public search JSON verified live
 * 24 Dec 2026: GET /en/search.json?country=IND&result_limit=100&offset=N
 * -> { hits: 1987, jobs: [{id_icims, title, city, state, country_code,
 * location, posted_date, job_path, description, ...}] }.
 * Country/loc_query are taken from the source URL when present so an
 * India-scoped source stays India-scoped; default country=IND because
 * Pilot Mama ingestion is India-wide (downstream filter still applies).
 */
export function mapAmazonJob(item: any): DiscoveredJobRaw | null {
  if (!item?.title) return null;
  const id = item.id_icims || item.id;
  return {
    externalJobId: id != null ? String(id) : undefined,
    title: item.title,
    location: joinLocation([item.city, item.state, item.country_code]) || item.location || undefined,
    city: item.city || undefined,
    stateProvince: item.state || undefined,
    country: item.country_code || undefined,
    department: item.business_category || item.job_category || undefined,
    employmentType: item.job_schedule_type || undefined,
    description: stripHtml(item.description) || stripHtml(item.description_short) || item.title,
    applicationUrl: item.job_path ? `https://www.amazon.jobs${item.job_path}` : undefined,
    postedAt: parseDateSafe(item.posted_date),
    rawPayload: item
  };
}

export class AmazonJobsAdapter implements IJobSourceStrategy {
  public readonly name = 'AMAZON_JOBS_ADAPTER';
  public readonly priority = 13;

  public canHandle(context: StrategyContext): boolean {
    return /(^|\.)amazon\.jobs$/i.test(context.normalizedUrl.domain);
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl } = context;
    const params = normalizedUrl.searchParams;
    const country = params.country || 'IND';
    const locQuery = params.loc_query || '';
    const pageSize = 100;
    const maxJobs = 2000;
    const jobs: DiscoveredJobRaw[] = [];
    let total: number | null = null;
    let endpoint = '';

    for (let offset = 0; offset < maxJobs; offset += pageSize) {
      const qs = new URLSearchParams({
        base_query: params.base_query || '',
        loc_query: locQuery,
        country,
        result_limit: String(pageSize),
        offset: String(offset),
        sort: 'recent'
      });
      endpoint = `https://www.amazon.jobs/en/search.json?${qs.toString()}`;
      const { status, data } = await fetchJson(endpoint, { timeoutMs: 30000 });
      if (status !== 200 || !data || !Array.isArray(data.jobs)) {
        if (offset === 0) {
          return { matched: false, error: `Amazon Jobs search.json HTTP ${status}` } as any;
        }
        break;
      }
      total = typeof data.hits === 'number' ? data.hits : total;
      if (data.jobs.length === 0) break;
      for (const item of data.jobs) {
        const mapped = mapAmazonJob(item);
        if (mapped) jobs.push(mapped);
      }
      logger.info(`[AmazonJobsAdapter] offset ${offset}: ${jobs.length}/${total ?? '?'}`);
      if (total !== null && jobs.length >= Math.min(total, maxJobs)) break;
      if (data.jobs.length < pageSize) break;
    }

    const completeness = CompletenessEstimatorService.evaluate(jobs.length, total);
    return {
      matched: jobs.length > 0,
      strategyName: this.name,
      sourceType: 'AMAZON_JOBS',
      atsType: 'AMAZON_JOBS',
      jobsEndpoint: endpoint,
      httpMethod: 'GET',
      companyName: 'Amazon',
      officialDomain: 'amazon.jobs',
      jobs,
      expectedJobCount: total,
      completeness: completeness.completeness,
      paginationSupported: true,
      mappingConfig: { externalJobIdField: 'id_icims', titleField: 'title', locationField: 'city', countryField: 'country_code' }
    };
  }
}
