import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { safeFetchUrl } from '../../utils/safeFetch.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { safeParseJson } from '../../utils/safeJson.js';
import { DateExtractionService } from '../dateExtraction.service.js';
import { identityDomain, prettifySlug, resolveCompanyName } from '../companyName.js';
import * as cheerio from 'cheerio';

export interface WorkdayBoardRef {
  tenant: string;
  site: string;
  host: string;
}

const LOCALE_SEGMENT = /^[a-z]{2}[-_][A-Z]{2}$/;

/**
 * Parse tenant/site from the Workday URL shapes seen in production:
 *  - https://{tenant}.wd3.myworkdayjobs.com/{Site}
 *  - https://{tenant}.wd3.myworkdayjobs.com/en-US/{Site}   (locale first!)
 *  - https://{tenant}.impl-wd103.myworkdayjobs.com/{Site}
 *  - https://wd1.myworkdaysite.com/recruiting/{tenant}/{Site}
 * Batch-1 failures: en-US was taken as the site (KONE/Flex/AstraZeneca),
 * and myworkdaysite tenant/site were read as wd1/recruiting (Wells Fargo).
 */
export function parseWorkdayBoard(rawUrl: string): WorkdayBoardRef | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const pathParts = url.pathname.split('/').filter(Boolean).map(p => decodeURIComponent(p));

  if (host.endsWith('.myworkdaysite.com') || host === 'myworkdaysite.com') {
    const idx = pathParts.findIndex(p => p.toLowerCase() === 'recruiting');
    const rest = idx >= 0 ? pathParts.slice(idx + 1) : pathParts;
    if (rest.length >= 2) return { tenant: rest[0], site: rest[1], host };
    return null;
  }

  if (!host.includes('myworkdayjobs.com') && !host.includes('workday.com')) return null;
  const tenant = host.split('.')[0];
  const siteParts = pathParts.filter(p => !LOCALE_SEGMENT.test(p));
  const site = siteParts[0] || 'External';
  return { tenant, site, host };
}

/** /job/Chennai-Tamil-Nadu/Title_JR123 -> "Chennai Tamil Nadu" (best effort). */
export function locationFromExternalPath(path?: string): string | undefined {
  if (!path) return undefined;
  const m = path.match(/\/job\/([^/]+)\//i);
  if (!m) return undefined;
  const slug = decodeURIComponent(m[1]).replace(/[-_]+/g, ' ').trim();
  return slug || undefined;
}

/**
 * Employer landing pages that link out to a Workday board
 * (e.g. jobs.concentrix.com -> cnx.wd1.myworkdayjobs.com/external_global,
 * batch-2A FAILED via generic HTML). Extract the most frequent
 * tenant/site pair from job links in the page HTML.
 */
export function extractWorkdayBoardFromHtml(html?: string): WorkdayBoardRef | null {
  if (!html) return null;
  const counts = new Map<string, { board: WorkdayBoardRef; n: number }>();
  // Optional locale segment: /en-US/{Site}/job/... must not read en-US
  // as the site (and previously did not match at all).
  const re = /https?:\/\/([a-z0-9.-]+\.myworkdayjobs\.com)\/(?:[a-z]{2}[-_][A-Z]{2}\/)?([A-Za-z0-9_-]+)\/job\//gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const board = parseWorkdayBoard(`https://${m[1]}/${m[2]}`);
    if (!board) continue;
    const key = `${board.host}/${board.site}`;
    const entry = counts.get(key) || { board, n: 0 };
    entry.n++;
    counts.set(key, entry);
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  return best ? best.board : null;
}

/**
 * Known employer landing domains -> Workday board, for when the
 * landing page itself cannot be fetched/parsed in production.
 * Concentrix: jobs.concentrix.com links to cnx.wd1.myworkdayjobs.com/
 * external_global (verified live 25 Dec 2026, 1,325 jobs); prod bulk
 * import failed DISCOVERY_FAILED while the same code worked from a
 * dev VM — the 1.25MB landing page fetched with a bot-identifying UA
 * is the fragile step, so do not depend on it for known boards.
 */
export const KNOWN_LANDING_WORKDAY_BOARDS: Record<string, WorkdayBoardRef & { companyName: string }> = {
  'concentrix.com': { tenant: 'cnx', site: 'external_global', host: 'cnx.wd1.myworkdayjobs.com', companyName: 'Concentrix' }
};

export function knownWorkdayBoardForDomain(domain?: string): (WorkdayBoardRef & { companyName: string }) | null {
  if (!domain) return null;
  const d = domain.toLowerCase().replace(/^www\./, '');
  for (const [suffix, board] of Object.entries(KNOWN_LANDING_WORKDAY_BOARDS)) {
    if (d === suffix || d.endsWith(`.${suffix}`)) return board;
  }
  return null;
}

export class WorkdayAdapter implements IJobSourceStrategy {
  public readonly name = 'WORKDAY_ADAPTER';
  public readonly priority = 11;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'WORKDAY') return true;
    const domain = context.normalizedUrl.domain;
    if (domain.includes('myworkdayjobs.com') || domain.includes('myworkdaysite.com') || domain.includes('workday.com')) return true;
    if (knownWorkdayBoardForDomain(domain)) return true;
    return extractWorkdayBoardFromHtml(context.initialHtml) !== null;
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    const knownBoard = knownWorkdayBoardForDomain(normalizedUrl.domain);
    const board =
      parseWorkdayBoard(normalizedUrl.normalizedUrl) ||
      extractWorkdayBoardFromHtml(initialHtml) ||
      knownBoard;
    if (!board) return { matched: false } as any;
    const { tenant, site } = board;
    const boardBaseUrl = `https://${board.host}`;
    const isLandingPage = !normalizedUrl.domain.includes('myworkdayjobs.com') &&
      !normalizedUrl.domain.includes('myworkdaysite.com');

    let title = '';
    if (initialHtml) {
      try {
        title = cheerio.load(initialHtml)('title').text().trim();
      } catch {}
    }
    const companyName =
      knownBoard && board.host === knownBoard.host
        ? knownBoard.companyName
        : resolveCompanyName({ title, slug: tenant, fallback: prettifySlug(site) });

    const endpoint = `${boardBaseUrl}/wday/cxs/${tenant}/${site}/jobs`;
    logger.info(`[WorkdayAdapter] Probing Workday CXS endpoint: ${endpoint}`);

    const pageSize = 20; // Workday CXS hard cap per request
    const maxJobs = 3000;
    // Production (Cloud Run egress) bulk import failed every
    // *.myworkdayjobs.com board while the same code succeeded from a dev
    // VM and Wells Fargo (myworkdaysite.com) succeeded in prod — the
    // signature of WAF/rate-limit responses (403/429) or slow first
    // answers under bulk concurrency, not a parsing bug. Retry transient
    // statuses/timeouts with backoff and send browser-like headers.
    const fetchPageOnce = async (offset: number): Promise<{ total: number | null; postings: any[] }> => {
      const res = await safeFetchUrl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: normalizedUrl.normalizedUrl,
          Origin: normalizedUrl.baseUrl
        },
        body: JSON.stringify({ appliedFacets: {}, limit: pageSize, offset, searchText: '' }),
        // Batch-1 boards routinely took >8s (the old timeout) to answer.
        timeoutMs: 30000
      });
      if (res.status !== 200 || !res.text) {
        const err: any = new Error(
          `Workday CXS returned HTTP ${res.status} for ${tenant}/${site} offset=${offset}` +
            (res.text ? `: ${res.text.slice(0, 160).replace(/\s+/g, ' ')}` : '')
        );
        err.httpStatus = res.status;
        throw err;
      }
      const jsonResult = safeParseJson(res.text, res.contentType || res.headers?.['content-type']);
      if (!jsonResult.success || !jsonResult.data) throw new Error('Workday CXS returned non-JSON');
      return {
        total: typeof jsonResult.data.total === 'number' ? jsonResult.data.total : null,
        postings: jsonResult.data.jobPostings || []
      };
    };
    const fetchPage = async (offset: number): Promise<{ total: number | null; postings: any[] }> => {
      let lastErr: any;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await fetchPageOnce(offset);
        } catch (err: any) {
          lastErr = err;
          const status = err?.httpStatus;
          const retryable =
            status === 403 || status === 429 || (status >= 500 && status < 600) ||
            /timed out|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(err?.message || '');
          if (!retryable || attempt === 2) throw err;
          const backoffBase = Number(process.env.DISCOVERY_RETRY_BACKOFF_MS) || 2000;
          const backoffMs = attempt === 0 ? backoffBase : backoffBase * 3;
          logger.warn(
            `[WorkdayAdapter] ${tenant}/${site} offset=${offset} attempt ${attempt + 1} failed (${err.message}); retrying in ${backoffMs}ms`
          );
          await new Promise(r => setTimeout(r, backoffMs));
        }
      }
      throw lastErr;
    };

    const allJobs: DiscoveredJobRaw[] = [];
    const seen = new Set<string>();
    let expectedCount: number | null = null;
    let pagesFetched = 0;
    let pagesFailed = 0;
    let probeError: string | undefined;

    const addPostings = (postings: any[]) => {
      for (const item of postings) {
        const key = item.externalPath || item.bulletFields?.[0] || item.title;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        const path = item.externalPath || '';
        const appUrl = path
          ? path.startsWith('http')
            ? path
            : board.host.includes('myworkdaysite.com')
              ? `${boardBaseUrl}/recruiting/${tenant}/${site}${path}`
              : `${boardBaseUrl}/${site}${path}`
          : undefined;
        let description = item.jobDescription || item.description;
        if (!description || description.trim().toLowerCase() === (item.title || '').trim().toLowerCase()) {
          description = [
            `${item.title || 'Role'} opportunity at ${companyName}.`,
            item.bulletFields?.length ? `Details: ${item.bulletFields.join(' • ')}.` : '',
            item.locationsText ? `Location: ${item.locationsText}.` : '',
            'Apply directly via the official Workday employer portal.'
          ].filter(Boolean).join(' ');
        }
        const dateResult = DateExtractionService.extractPublicationDate(item, 'postedOn', 'ATS_API');
        allJobs.push({
          // bulletFields[0] is NOT always a req id: Renault puts the
          // location there ("Chennai"), which deduped 403 jobs to 48.
          externalJobId: reqIdFromExternalPath(path) || item.jobReqId || item.id ||
            (item.bulletFields?.[0] && /\d/.test(item.bulletFields[0]) ? item.bulletFields[0] : undefined),
          title: item.title || 'Job Opening',
          // "2 Locations" carries no city; the externalPath slug usually does.
          location: item.locationsText && !/^\d+\s+locations?$/i.test(item.locationsText)
            ? item.locationsText
            : locationFromExternalPath(path) ||
              (item.bulletFields?.[0] && !/\d/.test(item.bulletFields[0]) ? item.bulletFields[0] : undefined) ||
              item.locationsText || undefined,
          postedAt: dateResult.sourcePublishedAt || undefined,
          sourcePublishedAt: dateResult.sourcePublishedAt,
          firstDiscoveredAt: dateResult.firstDiscoveredAt,
          sourceDateField: dateResult.sourceDateField,
          sourceDatePrecision: dateResult.sourceDatePrecision,
          sourceTimezone: dateResult.sourceTimezone,
          dateSourceType: dateResult.dateSourceType,
          rawPostingDate: dateResult.rawPostingDate,
          description,
          applicationUrl: appUrl,
          url: appUrl,
          rawPayload: item
        });
      }
    };

    try {
      const first = await fetchPage(0);
      pagesFetched++;
      expectedCount = first.total;
      addPostings(first.postings);

      // Paginate the whole board (old code stopped at page 1 = 20 jobs,
      // so Chennai jobs deeper in the board never reached the filter).
      const target = Math.min(expectedCount ?? allJobs.length, maxJobs);
      const offsets: number[] = [];
      for (let o = pageSize; o < target; o += pageSize) offsets.push(o);
      // 6 parallel CXS pages x bulk-import concurrency hammered boards
      // (and the small Cloud Run instance) in production; 3 is gentler.
      const concurrency = 3;
      for (let i = 0; i < offsets.length; i += concurrency) {
        const batch = offsets.slice(i, i + concurrency);
        const results = await Promise.allSettled(batch.map(fetchPage));
        for (const r of results) {
          if (r.status === 'fulfilled') {
            pagesFetched++;
            addPostings(r.value.postings);
          } else {
            pagesFailed++;
            logger.warn(`[WorkdayAdapter] Page fetch failed: ${(r.reason as any)?.message}`);
          }
        }
      }
    } catch (err: any) {
      // Keep the real cause: previously this was swallowed, so admin only
      // saw a generic DISCOVERY_FAILED with no HTTP status to act on.
      probeError = err.message;
      logger.warn(`[WorkdayAdapter] Workday CXS probe returned error: ${err.message}`);
    }

    const completeness = CompletenessEstimatorService.evaluate(allJobs.length, expectedCount);

    return {
      matched: allJobs.length > 0,
      strategyName: this.name,
      sourceType: 'WORKDAY',
      atsType: 'WORKDAY',
      jobsEndpoint: endpoint,
      httpMethod: 'POST',
      companyName,
      officialDomain: isLandingPage
        ? normalizedUrl.domain
        : identityDomain(normalizedUrl.domain, tenant) || normalizedUrl.domain,
      jobs: allJobs,
      expectedJobCount: expectedCount,
      completeness: pagesFailed > 0 && completeness.completeness === 'COMPLETE' ? 'PARTIAL' : completeness.completeness,
      paginationSupported: true,
      paginationConfig: {
        pagesFetched,
        pagesFailed,
        pageSize,
        lastPageReached: expectedCount !== null && allJobs.length >= Math.min(expectedCount, maxJobs)
      },
      error: probeError,
      mappingConfig: {
        externalJobIdField: 'bulletFields.0',
        titleField: 'title',
        locationField: 'locationsText',
        applicationUrlField: 'externalPath'
      }
    };
  }
}

/** .../Title_JOBREQ_50292628 or .../Title_JR10034943 -> req id token. */
export function reqIdFromExternalPath(path?: string): string | undefined {
  if (!path) return undefined;
  const m = path.match(/_([A-Za-z]+_\d[\w-]*|[A-Za-z]*\d[\w-]*)$/);
  return m ? m[1] : undefined;
}
