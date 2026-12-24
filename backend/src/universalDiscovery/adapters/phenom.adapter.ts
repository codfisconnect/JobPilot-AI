import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { safeFetchUrl } from '../../utils/safeFetch.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { JobSourceDiscoveryService } from '../../services/jobSourceDiscovery.service.js';
import * as cheerio from 'cheerio';
import { prettifySlug, resolveCompanyName } from '../companyName.js';

export class PhenomAdapter implements IJobSourceStrategy {
  public readonly name = 'PHENOM_ADAPTER';
  public readonly priority = 12; // High priority specialized ATS accelerator

  public canHandle(context: StrategyContext): boolean {
    const { normalizedUrl, initialHtml } = context;
    if (context.fingerprint.atsVendor === 'PHENOM') return true;
    if (normalizedUrl.domain.includes('phenompeople.com')) return true;
    if (initialHtml) {
      const lower = initialHtml.toLowerCase();
      if (
        lower.includes('phenom') ||
        lower.includes('phapp') ||
        lower.includes('eagerloadrefinesearch') ||
        lower.includes('refinesearch')
      ) {
        return true;
      }
    }
    return false;
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    if (!initialHtml) return { matched: false } as any;

    const meta = JobSourceDiscoveryService.extractCompanyMetadata(normalizedUrl.normalizedUrl, initialHtml);
    const domain = meta.domain;
    const brandLabel = ['careers', 'jobs', 'career', 'www'].includes(domain.split('.')[0])
      ? domain.split('.')[1] : domain.split('.')[0];
    const companyName = resolveCompanyName({ title: meta.companyName, slug: brandLabel, fallback: prettifySlug(brandLabel) });

    // Determine Phenom search-results endpoint URL
    // Standard Phenom URLs:
    // https://www.virtusa.com/careers/job-search/global/en
    // Search results URL: https://www.virtusa.com/careers/job-search/global/en/search-results
    // Phenom search lives at /{country}/{lang}/search-results. Landing
    // pages (e.g. Kuehne+Nagel /global/en/chennai-tech-centre) are NOT
    // parents of search-results; appending produced a dead URL in batch 1.
    let searchResultsUrl = normalizedUrl.normalizedUrl;
    if (!searchResultsUrl.includes('/search-results')) {
      const u = new URL(searchResultsUrl);
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && /^[a-z]{2}$/i.test(parts[1])) {
        u.pathname = `/${parts[0]}/${parts[1]}/search-results`;
      } else if (parts.length >= 1 && /^[a-z]{2}[-_][a-z]{2}$/i.test(parts[0])) {
        u.pathname = `/${parts[0]}/search-results`;
      } else {
        u.pathname = u.pathname.replace(/\/+$/, '') + '/search-results';
      }
      u.search = '';
      searchResultsUrl = u.toString();
    }

    // Extract first page from initial HTML if it already contains phApp.ddo.eagerLoadRefineSearch
    let totalHits: number | null = null;
    const allJobs: DiscoveredJobRaw[] = [];
    const seenJobIds = new Set<string>();

    const firstPageDdo = this.extractDdo(initialHtml);
    if (firstPageDdo?.eagerLoadRefineSearch) {
      totalHits = firstPageDdo.eagerLoadRefineSearch.totalHits || null;
      const initialJobs = firstPageDdo.eagerLoadRefineSearch.data?.jobs || [];
      for (const item of initialJobs) {
        const parsed = this.mapPhenomJob(item, normalizedUrl.baseUrl);
        const jobId = parsed?.externalJobId || parsed?.title;
        if (parsed && jobId && !seenJobIds.has(jobId)) {
          seenJobIds.add(jobId);
          allJobs.push(parsed);
        }
      }
    }

    if (totalHits === null) {
      totalHits = CompletenessEstimatorService.extractReportedTotalFromHtml(initialHtml);
    }

    logger.info(`[PhenomAdapter] Initial page yielded ${allJobs.length} jobs, reported total: ${totalHits}`);

    // If initial HTML did not yield totalHits or jobs, fetch the search-results page
    if (totalHits === null || allJobs.length === 0) {
      try {
        const firstRes = await safeFetchUrl(`${searchResultsUrl}?from=0&s=1`, { timeoutMs: 30000 });
        if (firstRes.status === 200) {
          const ddo = this.extractDdo(firstRes.text);
          if (ddo?.eagerLoadRefineSearch) {
            totalHits = ddo.eagerLoadRefineSearch.totalHits || null;
            const jobs = ddo.eagerLoadRefineSearch.data?.jobs || [];
            for (const item of jobs) {
              const parsed = this.mapPhenomJob(item, normalizedUrl.baseUrl);
              const jobId = parsed?.externalJobId || parsed?.title;
              if (parsed && jobId && !seenJobIds.has(jobId)) {
                seenJobIds.add(jobId);
                allJobs.push(parsed);
              }
            }
          }
        }
      } catch (err: any) {
        logger.warn(`[PhenomAdapter] Error fetching first search-results page: ${err.message}`);
      }
    }

    // Pagination: Phenom paginates by `from` offset (10 results per page).
    // Fetch pages in parallel batches — sequential paging of a 1,100-job
    // board (Kuehne+Nagel) took minutes and timed out bulk import.
    const pageSize = 10;
    // Virtusa hung DISCOVERING >1h in batch 2A: a global board reports
    // thousands of hits and each search-results page is a full HTML
    // document; 500 pages x slow responses never finished. Cap pages
    // and wall-clock; partial results beat a hung batch item (the
    // India filter downstream only needs India jobs, and re-syncs
    // refresh). Env-tunable for large boards.
    const maxPages = Number(process.env.PHENOM_MAX_PAGES) || 120;
    const budgetMs = Number(process.env.PHENOM_BUDGET_MS) || 150000;
    const startedAt = Date.now();
    const targetTotal = Math.min(totalHits || allJobs.length, 5000, maxPages * pageSize);
    const offsets: number[] = [];
    for (let o = Math.floor(allJobs.length / pageSize) * pageSize; o < targetTotal; o += pageSize) {
      if (o === 0 && allJobs.length > 0) continue;
      offsets.push(o);
    }
    const concurrency = 8;
    let pagesFetched = 0;
    let pagesFailed = 0;
    for (let i = 0; i < offsets.length; i += concurrency) {
      if (Date.now() - startedAt > budgetMs) {
        logger.warn(`[PhenomAdapter] Time budget ${budgetMs}ms reached with ${allJobs.length} jobs; stopping pagination`);
        break;
      }
      const batch = offsets.slice(i, i + concurrency);
      const results = await Promise.allSettled(
        batch.map(async (from) => {
          const pageRes = await safeFetchUrl(`${searchResultsUrl}?from=${from}&s=1`, { timeoutMs: 20000 });
          if (pageRes.status !== 200) throw new Error(`status ${pageRes.status}`);
          const ddo = this.extractDdo(pageRes.text);
          return ddo?.eagerLoadRefineSearch?.data?.jobs || [];
        })
      );
      for (const r of results) {
        if (r.status !== 'fulfilled') { pagesFailed++; continue; }
        pagesFetched++;
        for (const item of r.value) {
          const parsed = this.mapPhenomJob(item, normalizedUrl.baseUrl);
          const jobId = parsed?.externalJobId || parsed?.title;
          if (parsed && jobId && !seenJobIds.has(jobId)) {
            seenJobIds.add(jobId);
            allJobs.push(parsed);
          }
        }
      }
    }

    const evaluation = CompletenessEstimatorService.evaluate(allJobs.length, totalHits);

    return {
      matched: allJobs.length > 0,
      strategyName: this.name,
      sourceType: 'ATS_JOB_BOARD',
      atsType: 'PHENOM',
      jobsEndpoint: searchResultsUrl,
      httpMethod: 'GET',
      companyName,
      officialDomain: normalizedUrl.domain,
      jobs: allJobs,
      expectedJobCount: totalHits,
      completeness: evaluation.completeness,
      paginationSupported: true,
      paginationConfig: { pagesFetched, pagesFailed, pageSize, lastPageReached: totalHits !== null && allJobs.length >= totalHits },
      mappingConfig: {
        externalJobIdField: 'jobId',
        titleField: 'title',
        locationField: 'city',
        countryField: 'country'
      }
    };
  }

  private extractDdo(html: string): any | null {
    if (!html) return null;
    const match = html.match(/phApp\.ddo\s*=\s*(\{[\s\S]*?\});/);
    if (!match || !match[1]) return null;
    try {
      return JSON.parse(match[1]);
    } catch {
      return null;
    }
  }

  private mapPhenomJob(item: any, baseUrl: string): DiscoveredJobRaw | null {
    if (!item) return null;
    const id = String(item.jobId || item.jobSeqNo || '');
    const title = item.title || item.jobTitle || item.name;
    if (!title) return null;

    let location = '';
    if (Array.isArray(item.multi_location) && item.multi_location.length > 0) {
      location = item.multi_location.join(', ');
    } else if (item.city || item.country) {
      location = [item.city, item.state, item.country].filter(Boolean).join(', ');
    }

    const description =
      item.ml_job_parser?.descriptionTeaser ||
      item.descriptionTeaser ||
      item.description ||
      item.jobDescription ||
      title;

    // Build application / view link
    let appUrl = item.applyUrl || item.externalApplyUrl || item.url;
    if (!appUrl && item.jobSeqNo) {
      appUrl = `${baseUrl.replace(/\/+$/, '')}/job/${item.jobSeqNo}`;
    }

    return {
      externalJobId: id,
      title,
      location: location || undefined,
      city: item.city || undefined,
      stateProvince: item.state || undefined,
      country: item.country || undefined,
      description,
      employmentType: item.type || undefined,
      applicationUrl: appUrl || undefined,
      postedAt: item.postedDate ? new Date(item.postedDate) : undefined,
      rawPayload: item
    };
  }
}
