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
 * result_limit > 100 is rejected by the API ("Result limit cannot be
 * greater than 100", verified 25 Dec 2026), so India = ~20 pages.
 * Country/loc_query are taken from the source URL when present so an
 * India-scoped source stays India-scoped; default country=IND because
 * Pilot Mama ingestion is India-wide (downstream filter still applies).
 *
 * Prod failure 25 Dec 2026: bulk import hit DISCOVERY_TIMEOUT (480s)
 * and lost all ~1,987 jobs. Discovery alone is ~20s from a dev VM
 * (20 sequential ~700KB pages); in prod the sequential pages plus
 * sequential per-job DB upserts blew the budget. Fixes: fetch pages
 * concurrently after page 1 reveals `hits`, retry transient page
 * failures, slim rawPayload (full description was duplicated), and
 * return a PARTIAL result when the time budget runs out instead of
 * throwing away everything fetched so far.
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
    // Slim payload: the full item repeats the (large) HTML description
    // already mapped above; keeping it doubled memory/normalise cost
    // for ~2k jobs. Keep only identity/location fields mapping needs.
    rawPayload: {
      id_icims: item.id_icims,
      title: item.title,
      city: item.city,
      state: item.state,
      country_code: item.country_code,
      location: item.location,
      posted_date: item.posted_date,
      job_path: item.job_path,
      business_category: item.business_category,
      job_category: item.job_category,
      job_schedule_type: item.job_schedule_type
    }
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
    const pageSize = 100; // API hard cap (verified: >100 -> error payload)
    const maxJobs = 2000;
    const concurrency = Math.max(1, Math.min(Number(process.env.AMAZON_PAGE_CONCURRENCY) || 5, 10));
    // Budget-aware: stop starting new pages after this and return what
    // we have as PARTIAL rather than losing everything to the outer
    // strategy/source timeouts (240s / 480s).
    const budgetMs = Number(process.env.AMAZON_DISCOVERY_BUDGET_MS) || 150000;
    const startedAt = Date.now();
    const jobs: DiscoveredJobRaw[] = [];
    const seen = new Set<string>();
    let total: number | null = null;
    let pagesFetched = 0;
    let pagesFailed = 0;
    let budgetExhausted = false;

    const pageUrl = (offset: number) => {
      const qs = new URLSearchParams({
        base_query: params.base_query || '',
        loc_query: locQuery,
        country,
        result_limit: String(pageSize),
        offset: String(offset),
        sort: 'recent'
      });
      return `https://www.amazon.jobs/en/search.json?${qs.toString()}`;
    };
    const endpoint = pageUrl(0);

    const fetchPage = async (offset: number): Promise<any[] | null> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const { status, data } = await fetchJson(pageUrl(offset), { timeoutMs: 30000 });
          if (status === 200 && data && Array.isArray(data.jobs)) {
            if (typeof data.hits === 'number') total = data.hits;
            return data.jobs;
          }
          const retryable = status === 403 || status === 429 || status >= 500;
          if (!retryable || attempt === 2) {
            logger.warn(`[AmazonJobsAdapter] offset ${offset} HTTP ${status}`);
            return null;
          }
        } catch (err: any) {
          if (attempt === 2) {
            logger.warn(`[AmazonJobsAdapter] offset ${offset} failed: ${err.message}`);
            return null;
          }
        }
        await new Promise(r => setTimeout(r, attempt === 0 ? 1500 : 4000));
      }
      return null;
    };

    const addJobs = (items: any[]) => {
      for (const item of items) {
        const mapped = mapAmazonJob(item);
        if (!mapped) continue;
        const key = mapped.externalJobId || mapped.applicationUrl || mapped.title;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        jobs.push(mapped);
      }
    };

    const first = await fetchPage(0);
    if (first === null) {
      return { matched: false, error: 'Amazon Jobs search.json first page failed' } as any;
    }
    pagesFetched++;
    addJobs(first);

    const target = Math.min(total ?? jobs.length, maxJobs);
    const offsets: number[] = [];
    for (let o = pageSize; o < target; o += pageSize) offsets.push(o);

    for (let i = 0; i < offsets.length; i += concurrency) {
      if (Date.now() - startedAt > budgetMs) {
        budgetExhausted = true;
        logger.warn(
          `[AmazonJobsAdapter] Budget ${budgetMs}ms exhausted at ${jobs.length}/${total ?? '?'} jobs; returning PARTIAL`
        );
        break;
      }
      const batch = offsets.slice(i, i + concurrency);
      const results = await Promise.all(batch.map(fetchPage));
      for (const pageJobs of results) {
        if (pageJobs === null) {
          pagesFailed++;
        } else {
          pagesFetched++;
          addJobs(pageJobs);
        }
      }
      logger.info(`[AmazonJobsAdapter] ${jobs.length}/${total ?? '?'} jobs (${pagesFetched} pages)`);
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
      completeness:
        (budgetExhausted || pagesFailed > 0) && completeness.completeness === 'COMPLETE'
          ? 'PARTIAL'
          : completeness.completeness,
      paginationSupported: true,
      paginationConfig: {
        pagesFetched,
        pagesFailed,
        pageSize,
        lastPageReached: !budgetExhausted && pagesFailed === 0 && total !== null && jobs.length >= Math.min(total, maxJobs)
      },
      mappingConfig: { externalJobIdField: 'id_icims', titleField: 'title', locationField: 'city', countryField: 'country_code' }
    };
  }
}
