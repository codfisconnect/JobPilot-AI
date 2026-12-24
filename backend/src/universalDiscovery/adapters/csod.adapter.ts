import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { identityDomain, prettifySlug } from '../companyName.js';
import { fetchJson, stripHtml, parseDateSafe, joinLocation } from './adapterUtils.js';

/**
 * Cornerstone OnDemand (CSOD) career sites
 * ({corp}.csod.com/ux/ats/careersite/{siteId}/home?c={corp}).
 * The shell page embeds csod.context { corp, token, endpoints.cloud }.
 * Public search verified live 24 Dec 2026 (Apollo Tyres, 43 jobs):
 *   POST {cloud}/rec-job-search/external/jobs?c={corp}
 *   Authorization: Bearer {token from page}
 *   body { careerSiteId, careerSitePageId, pageNumber, pageSize, ... }
 * Response data { totalCount, requisitions:[{requisitionId,
 * displayJobTitle, locations:[{city?,state,country}],
 * externalDescription, postingEffectiveDate}] }.
 * Token is short-lived and re-read from the page on every discovery.
 */
export interface CsodBoardRef {
  corp: string;
  careerSiteId: number;
  cloudBase: string;
  token: string;
}

export function parseCsodBoard(rawUrl: string, html?: string): CsodBoardRef | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!/(^|\.)csod\.com$/.test(host) && !/csod\.com/i.test(html || '')) return null;
  const corp =
    url.searchParams.get('c') ||
    html?.match(/"corp"\s*:\s*"([^"]+)"/)?.[1] ||
    host.split('.')[0];
  const siteMatch = url.pathname.match(/careersite\/(\d+)/i);
  const careerSiteId = siteMatch ? parseInt(siteMatch[1], 10) : 1;
  const token = html?.match(/"token"\s*:\s*"([^"]+)"/)?.[1] || '';
  const cloud = html?.match(/"cloud"\s*:\s*"([^"]+)"/)?.[1] || 'https://us.api.csod.com/';
  if (!corp || !token) return null;
  return { corp, careerSiteId, cloudBase: cloud.replace(/\/+$/, ''), token };
}

export function mapCsodJob(item: any, corp: string, careerSiteId: number): DiscoveredJobRaw | null {
  const title = item?.displayJobTitle || item?.jobTitle;
  if (!title) return null;
  const locs = Array.isArray(item.locations) ? item.locations : [];
  const location = locs
    .map((l: any) => joinLocation([l.city, l.state, l.country]))
    .filter(Boolean)
    .join('; ');
  const id = item.requisitionId != null ? String(item.requisitionId) : undefined;
  return {
    externalJobId: id,
    title,
    location: location || undefined,
    city: locs[0]?.city || undefined,
    stateProvince: locs[0]?.state || undefined,
    country: locs[0]?.country || undefined,
    description: stripHtml(item.externalDescription) || title,
    applicationUrl: id
      ? `https://${corp}.csod.com/ux/ats/careersite/${careerSiteId}/home/requisition/${id}?c=${corp}`
      : undefined,
    postedAt: parseDateSafe(item.postingEffectiveDate),
    rawPayload: item
  };
}

export class CsodAdapter implements IJobSourceStrategy {
  public readonly name = 'CSOD_ADAPTER';
  public readonly priority = 13;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'CSOD') return true;
    if (/(^|\.)csod\.com$/i.test(context.normalizedUrl.domain)) return true;
    return /csod\.com\/ux\/ats/i.test(context.initialHtml || '');
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    const board = parseCsodBoard(normalizedUrl.normalizedUrl, initialHtml);
    if (!board) {
      return { matched: false, error: 'CSOD corp/token not found in career-site page' } as any;
    }
    const endpoint = `${board.cloudBase}/rec-job-search/external/jobs?c=${encodeURIComponent(board.corp)}`;
    const pageSize = 50;
    const maxJobs = 2000;
    const jobs: DiscoveredJobRaw[] = [];
    let total: number | null = null;

    for (let page = 1; jobs.length < maxJobs; page++) {
      const { status, data } = await fetchJson(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${board.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          careerSiteId: board.careerSiteId,
          careerSitePageId: board.careerSiteId,
          pageNumber: page,
          pageSize,
          cultureId: 1,
          searchText: '',
          cultureName: 'en-US',
          states: [],
          countryCodes: [],
          cities: [],
          placeID: '',
          radius: null,
          postingsWithinDays: null,
          customFieldCheckboxKeys: [],
          customFieldDropdowns: [],
          customFieldRadios: []
        }),
        timeoutMs: 30000
      });
      if (status !== 200 || !data?.data) {
        if (page === 1) {
          return { matched: false, error: `CSOD job search HTTP ${status} for ${board.corp}` } as any;
        }
        break;
      }
      total = typeof data.data.totalCount === 'number' ? data.data.totalCount : total;
      const reqs = Array.isArray(data.data.requisitions) ? data.data.requisitions : [];
      if (reqs.length === 0) break;
      for (const item of reqs) {
        const mapped = mapCsodJob(item, board.corp, board.careerSiteId);
        if (mapped) jobs.push(mapped);
      }
      logger.info(`[CsodAdapter] ${board.corp} page ${page}: ${jobs.length}/${total ?? '?'}`);
      if (total !== null && jobs.length >= total) break;
      if (reqs.length < pageSize) break;
    }

    const completeness = CompletenessEstimatorService.evaluate(jobs.length, total);
    return {
      matched: jobs.length > 0,
      strategyName: this.name,
      sourceType: 'CSOD',
      atsType: 'CSOD',
      jobsEndpoint: endpoint,
      httpMethod: 'POST',
      companyName: prettifySlug(board.corp),
      officialDomain: identityDomain(`${board.corp}.csod.com`, board.corp) || `${board.corp}.csod.com`,
      jobs,
      expectedJobCount: total,
      completeness: completeness.completeness,
      paginationSupported: true,
      mappingConfig: { externalJobIdField: 'requisitionId', titleField: 'displayJobTitle', locationField: 'locations' }
    };
  }
}
