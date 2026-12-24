import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { safeFetchUrl } from '../../utils/safeFetch.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { safeParseJson } from '../../utils/safeJson.js';
import { identityDomain, prettifySlug, resolveCompanyName } from '../companyName.js';
import * as cheerio from 'cheerio';

/**
 * SAP SuccessFactors discovery, three generations of portal:
 *  1. RMK career sites (careers.wipro.com, careers.vestas.com,
 *     jobs.cmacgm-group.com/CMACGM, careers.firstsource.com...):
 *     public JSON API POST {base}/services/recruiting/v1/jobs
 *     {locale,pageNumber,keywords,location,facetFilters,...}
 *     -> {totalJobs, jobSearchResult:[{response:{...}}]} (25/page).
 *     Some RMK sites 401 that API (Firstsource) but server-render
 *     /search/?q=&locationsearch= HTML with /job/{slug}/{id}/ links.
 *  2. Legacy RCM portals: /career?company=X&career_ns=job_listing_summary
 *     HTML with career_job_req_id links.
 * Batch-1 failed all of these: the old adapter only knew (2) and
 * required a company= parameter RMK sites do not have.
 */
export class SuccessFactorsAdapter implements IJobSourceStrategy {
  public readonly name = 'SUCCESSFACTORS_ADAPTER';
  public readonly priority = 14;

  public canHandle(context: StrategyContext): boolean {
    const { normalizedUrl, initialHtml, fingerprint } = context;
    if (fingerprint.atsVendor === 'SUCCESSFACTORS') return true;
    if (normalizedUrl.domain.includes('sapsf.com') || normalizedUrl.domain.includes('successfactors.')) return true;
    if (initialHtml) {
      const lower = initialHtml.toLowerCase();
      if (
        lower.includes('successfactors') ||
        lower.includes('career_job_req_id') ||
        lower.includes('careerform') ||
        lower.includes('rcmcareer')
      ) {
        return true;
      }
    }
    return false;
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    const baseUrl = normalizedUrl.baseUrl;
    // RMK sites may live under a path prefix (jobs.cmacgm-group.com/CMACGM).
    const pathPrefix = rmkPathPrefix(normalizedUrl.normalizedUrl);
    const rmkBase = baseUrl + pathPrefix;

    const hostLabel = normalizedUrl.domain.split('.')[0];
    const brandLabel = ['careers', 'jobs', 'career'].includes(hostLabel)
      ? normalizedUrl.domain.split('.')[1] || hostLabel
      : hostLabel;
    let title = '';
    if (initialHtml) {
      try {
        title = cheerio.load(initialHtml)('title').text().trim();
      } catch {}
    }
    const companyName = resolveCompanyName({
      title,
      slug: pathPrefix ? pathPrefix.slice(1) : brandLabel,
      fallback: prettifySlug(brandLabel)
    });

    const allJobs: DiscoveredJobRaw[] = [];
    const seen = new Set<string>();
    let expectedCount: number | null = null;
    let endpoint = `${rmkBase}/services/recruiting/v1/jobs`;
    let pagesFetched = 0;
    let pagesFailed = 0;

    const addJobs = (jobs: DiscoveredJobRaw[]) => {
      for (const j of jobs) {
        const key = j.externalJobId || j.applicationUrl || j.title;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        allJobs.push(j);
      }
    };

    // 1) RMK JSON API (paginate; 25 jobs/page, parallel batches).
    try {
      const first = await this.fetchRmkPage(rmkBase, 0);
      if (first) {
        pagesFetched++;
        expectedCount = first.total;
        addJobs(first.jobs.map(r => mapRmkJob(r, rmkBase, companyName)).filter(Boolean) as DiscoveredJobRaw[]);
        const pageSize = Math.max(first.jobs.length, 1);
        const target = Math.min(expectedCount ?? allJobs.length, 10000);
        const pages: number[] = [];
        for (let p = 1; p * pageSize < target; p++) pages.push(p);
        const concurrency = 10;
        for (let i = 0; i < pages.length; i += concurrency) {
          const results = await Promise.allSettled(
            pages.slice(i, i + concurrency).map(p => this.fetchRmkPage(rmkBase, p))
          );
          for (const r of results) {
            if (r.status === 'fulfilled' && r.value) {
              pagesFetched++;
              addJobs(r.value.jobs.map(x => mapRmkJob(x, rmkBase, companyName)).filter(Boolean) as DiscoveredJobRaw[]);
            } else {
              pagesFailed++;
            }
          }
        }
      }
    } catch (err: any) {
      logger.warn(`[SuccessFactorsAdapter] RMK API probe failed: ${err.message}`);
    }

    // 2) RMK server-rendered search HTML (Firstsource-style, API 401s).
    if (allJobs.length === 0) {
      endpoint = `${rmkBase}/search/`;
      try {
        for (let page = 0; page < 40; page++) {
          const url = `${rmkBase}/search/?q=&sortColumn=referencedate&sortDirection=desc&startrow=${page * 25}`;
          const res = await safeFetchUrl(url, { timeoutMs: 30000 });
          if (res.status !== 200 || !res.text) break;
          pagesFetched++;
          const before: number = allJobs.length;
          addJobs(extractRmkSearchHtml(res.text, rmkBase, companyName));
          if (allJobs.length === before) break;
          if (expectedCount === null) {
            expectedCount = CompletenessEstimatorService.extractReportedTotalFromHtml(res.text) || null;
          }
        }
      } catch (err: any) {
        logger.warn(`[SuccessFactorsAdapter] RMK search HTML failed: ${err.message}`);
      }
    }

    // 3) Legacy RCM portal (company= parameter).
    if (allJobs.length === 0) {
      const legacy = await this.tryLegacyPortal(context, companyName);
      if (legacy.jobs.length > 0) {
        endpoint = legacy.endpoint;
        expectedCount = legacy.expectedCount;
        addJobs(legacy.jobs);
      }
    }

    if (allJobs.length === 0) return { matched: false } as any;

    const completeness = CompletenessEstimatorService.evaluate(allJobs.length, expectedCount);
    return {
      matched: true,
      strategyName: this.name,
      sourceType: 'SAP_SUCCESSFACTORS',
      atsType: 'SUCCESSFACTORS',
      jobsEndpoint: endpoint,
      httpMethod: endpoint.includes('/services/') ? 'POST' : 'GET',
      companyName,
      officialDomain: identityDomain(normalizedUrl.domain, brandLabel) || normalizedUrl.domain,
      jobs: allJobs,
      expectedJobCount: expectedCount,
      completeness: pagesFailed > 0 && completeness.completeness === 'COMPLETE' ? 'PARTIAL' : completeness.completeness,
      paginationSupported: true,
      paginationConfig: { pagesFetched, pagesFailed },
      mappingConfig: {
        titleField: 'unifiedStandardTitle',
        locationField: 'jobLocationShort',
        externalJobIdField: 'id'
      }
    };
  }

  private async fetchRmkPage(
    rmkBase: string,
    pageNumber: number
  ): Promise<{ total: number | null; jobs: any[] } | null> {
    const res = await safeFetchUrl(`${rmkBase}/services/recruiting/v1/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        locale: 'en_US',
        pageNumber,
        sortBy: '',
        keywords: '',
        location: '',
        facetFilters: {},
        brand: '',
        skills: [],
        categoryId: 0,
        alertId: '',
        rcmCandidateId: ''
      }),
      timeoutMs: 30000
    });
    if (res.status !== 200 || !res.text) return null;
    const json = safeParseJson(res.text, res.contentType || res.headers?.['content-type']);
    if (!json.success || !json.data || !Array.isArray(json.data.jobSearchResult)) return null;
    return {
      total: typeof json.data.totalJobs === 'number' ? json.data.totalJobs : null,
      jobs: json.data.jobSearchResult.map((r: any) => r.response || r)
    };
  }

  private async tryLegacyPortal(
    context: StrategyContext,
    companyName: string
  ): Promise<{ jobs: DiscoveredJobRaw[]; endpoint: string; expectedCount: number | null }> {
    const { normalizedUrl, initialHtml } = context;
    let companyParam =
      normalizedUrl.searchParams['company'] || normalizedUrl.searchParams['career_company'];
    if (!companyParam && initialHtml) {
      const m =
        initialHtml.match(/name="career_company"\s+value="([^"]+)"/i) ||
        initialHtml.match(/companyId:\s*"([^"]+)"/i) ||
        initialHtml.match(/[?&]company=([a-zA-Z0-9_\-]+)/i);
      if (m) companyParam = m[1];
    }
    if (!companyParam) return { jobs: [], endpoint: '', expectedCount: null };

    const baseUrl = normalizedUrl.baseUrl;
    const endpoint = `${baseUrl}/career?company=${encodeURIComponent(companyParam)}&career_ns=job_listing_summary&navBarLevel=JOB_SEARCH`;
    const jobs: DiscoveredJobRaw[] = [];
    const seen = new Set<string>();
    if (initialHtml) extractLegacySfHtml(initialHtml, baseUrl, companyParam, companyName, jobs, seen);
    if (jobs.length === 0) {
      try {
        const res = await safeFetchUrl(endpoint, { timeoutMs: 30000 });
        if (res.status === 200 && res.text) {
          extractLegacySfHtml(res.text, baseUrl, companyParam, companyName, jobs, seen);
        }
      } catch (err: any) {
        logger.warn(`[SuccessFactorsAdapter] Legacy portal fetch failed: ${err.message}`);
      }
    }
    return {
      jobs,
      endpoint,
      expectedCount: initialHtml
        ? CompletenessEstimatorService.extractReportedTotalFromHtml(initialHtml) || null
        : null
    };
  }
}

/** Path prefix for RMK sites hosted under /BRAND (e.g. /CMACGM), else ''. */
export function rmkPathPrefix(rawUrl: string): string {
  try {
    const parts = new URL(rawUrl).pathname.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    const first = parts[0];
    // Locale or known RMK routes are not brand prefixes.
    if (/^[a-z]{2}[-_][A-Z]{2}$/i.test(first)) return '';
    if (['search', 'job', 'jobs', 'career', 'careers', 'go', 'content', 'talentcommunity'].includes(first.toLowerCase())) {
      return '';
    }
    // Brand prefix only when the path is just /BRAND or /BRAND/{rmk-route}.
    // Category paths like Firstsource /India/go/India-Jobs/655444 are not.
    const second = (parts[1] || '').toLowerCase();
    if (parts.length === 1 || ['search', 'job', 'content', 'talentcommunity', 'go'].includes(second) && first === first.toUpperCase()) {
      return '/' + first;
    }
    return '';
  } catch {
    return '';
  }
}

export function mapRmkJob(r: any, rmkBase: string, companyName: string): DiscoveredJobRaw | null {
  if (!r) return null;
  const title = r.unifiedStandardTitle || r.title || r.jobTitle;
  if (!title) return null;
  const id = r.id ? String(r.id) : undefined;
  const locShort = Array.isArray(r.jobLocationShort) ? r.jobLocationShort[0] : r.jobLocationShort;
  // Custom RMK fields (HCLTech: custprimecity / custCountryRegion).
  const custCity = Object.entries(r).find(([k, v]) => /city/i.test(k) && typeof v === 'string' && v && v !== 'Others')?.[1] as string | undefined;
  const custCountry = Object.entries(r).find(([k]) => /country/i.test(k))?.[1];
  const city = (Array.isArray(r.sfstd_jobLocation_obj) ? r.sfstd_jobLocation_obj[0] : r.sfstd_jobLocation_obj) || custCity;
  const state = Array.isArray(r.jobLocationState) ? r.jobLocationState[0] : r.jobLocationState;
  const country = (Array.isArray(r.jobLocationCountry) ? r.jobLocationCountry[0] : r.jobLocationCountry) || (Array.isArray(custCountry) ? custCountry[0] : custCountry);
  const location =
    [city, state, country].filter(Boolean).join(', ') ||
    (locShort ? String(locShort).replace(/<br\s*\/?>/gi, '').trim() : undefined);
  const urlTitle = r.urlTitle || r.unifiedUrlTitle;
  const appUrl = id
    ? `${rmkBase}/job/${urlTitle ? encodeURIComponent(String(urlTitle)) + '/' : ''}${id}/`
    : undefined;
  return {
    externalJobId: id,
    title: String(title).trim(),
    location: location || undefined,
    city: city || undefined,
    stateProvince: state || undefined,
    country: country || undefined,
    department: r.department || undefined,
    description:
      r.jobDescription || r.description ||
      `${title} position at ${companyName}. Location: ${location || 'see posting'}. Apply via the official careers portal.`,
    applicationUrl: appUrl,
    url: appUrl,
    rawPayload: r
  };
}

/** Parse RMK /search/ HTML: /job/{slug}/{id}/ links + .jobLocation cells. */
export function extractRmkSearchHtml(html: string, rmkBase: string, companyName: string): DiscoveredJobRaw[] {
  const $ = cheerio.load(html);
  const jobs: DiscoveredJobRaw[] = [];
  const seen = new Set<string>();
  $('a[href*="/job/"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const m = href.match(/\/job\/([^/]+)\/(\d+)\/?/);
    if (!m) return;
    const id = m[2];
    if (seen.has(id)) return;
    const title = $(el).text().replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) return;
    seen.add(id);
    const row = $(el).closest('tr, li, div');
    const location = row.find('.jobLocation, [class*="location"]').first().text().replace(/\s+/g, ' ').trim();
    // Slug often starts with the city: /job/Chennai-Coordinator-Finance/123/
    const slugCity = decodeURIComponent(m[1]).split('-')[0];
    const appUrl = new URL(href, rmkBase).toString();
    jobs.push({
      externalJobId: id,
      title,
      location: location && location.toLowerCase() !== 'location' ? location : slugCity || undefined,
      description: `${title} position at ${companyName}. Apply via the official careers portal.`,
      applicationUrl: appUrl,
      url: appUrl
    });
  });
  return jobs;
}

function extractLegacySfHtml(
  html: string,
  baseUrl: string,
  company: string,
  companyName: string,
  allJobs: DiscoveredJobRaw[],
  seenIds: Set<string>
): void {
  const $ = cheerio.load(html);
  $('a[href*="career_job_req_id"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const reqMatch = href.match(/career_job_req_id=([0-9]+)/i);
    const title = $(el).text().replace(/\s+/g, ' ').trim();
    if (!reqMatch || !title || title.length < 3) return;
    const reqId = reqMatch[1];
    if (seenIds.has(reqId)) return;
    seenIds.add(reqId);
    let appUrl: string;
    try {
      appUrl = new URL(href, baseUrl).toString();
    } catch {
      appUrl = `${baseUrl}/career?company=${encodeURIComponent(company)}&career_job_req_id=${reqId}&career_ns=job_listing`;
    }
    const row = $(el).closest('tr, li, div');
    const location = row.find('.jobLocation, [class*="location"]').first().text().replace(/\s+/g, ' ').trim();
    allJobs.push({
      externalJobId: reqId,
      title,
      location: location || undefined,
      description: `${title} position at ${companyName}. Requisition ID: ${reqId}. Apply via the SAP SuccessFactors portal.`,
      applicationUrl: appUrl,
      url: appUrl
    });
  });
}
