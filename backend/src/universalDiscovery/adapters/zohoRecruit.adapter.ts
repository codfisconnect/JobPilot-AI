import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { identityDomain, prettifySlug } from '../companyName.js';
import { fetchJson, stripHtml, parseDateSafe, joinLocation } from './adapterUtils.js';

/**
 * Zoho Recruit career sites ({tenant}.zohorecruit.com/.in/.eu, plus
 * Zoho's own careers.zohocorp.com). Public endpoint verified live
 * 24 Dec 2026 (Agilisium 4 jobs, Yubi 275, Zoho Corp 2):
 *   GET https://{host}/recruit/v2/public/Job_Openings?pagename={page}
 * Returns { code:'success', data:[{id, Posting_Title, City, State,
 * Country, Job_Type, Date_Opened, Job_Description, $url, ...}] }.
 * Batch-2A failed Agilisium/Yubi/Zoho via generic HTML (1.8MB JS shell).
 */
export function parseZohoRecruitBoard(rawUrl: string): { host: string; tenant: string; pageName: string } | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const isZohoRecruit = /(^|\.)zohorecruit\.(com|in|eu)$/.test(host) || host === 'careers.zohocorp.com';
  if (!isZohoRecruit) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const jobsIdx = parts.findIndex(p => p.toLowerCase() === 'jobs');
  const pageName = jobsIdx >= 0 && parts[jobsIdx + 1] ? decodeURIComponent(parts[jobsIdx + 1]) : 'Careers';
  const tenant = host === 'careers.zohocorp.com' ? 'zoho' : host.split('.')[0];
  return { host, tenant, pageName };
}

export function mapZohoRecruitJob(item: any, host: string, pageName: string): DiscoveredJobRaw | null {
  const title = item?.Posting_Title || item?.Job_Opening_Name;
  if (!title) return null;
  const id = String(item.id || '');
  const remote = item.Remote_Job === true || /remote/i.test(String(item.Remote_Job || ''));
  return {
    externalJobId: id || undefined,
    title,
    location: joinLocation([item.City, item.State, item.Country || item.Country1]) || (remote ? 'Remote' : undefined),
    city: item.City || undefined,
    stateProvince: item.State || undefined,
    country: item.Country || item.Country1 || undefined,
    workMode: remote ? 'REMOTE' : undefined,
    department: item.Industry || undefined,
    employmentType: item.Job_Type || undefined,
    experience: item.Work_Experience || undefined,
    description: stripHtml(item.Job_Description) || title,
    applicationUrl:
      item.$url || (id ? `https://${host}/jobs/${pageName}/${id}?source=CareerSite` : undefined),
    postedAt: parseDateSafe(item.Date_Opened),
    rawPayload: item
  };
}

export class ZohoRecruitAdapter implements IJobSourceStrategy {
  public readonly name = 'ZOHO_RECRUIT_ADAPTER';
  public readonly priority = 13;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'ZOHO_RECRUIT') return true;
    if (parseZohoRecruitBoard(context.normalizedUrl.normalizedUrl)) return true;
    // zoho.com/careers pages link to careers.zohocorp.com/jobs/Careers
    const html = context.initialHtml || '';
    return /zohorecruit\.(com|in|eu)|careers\.zohocorp\.com\/jobs/i.test(html);
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    // Candidate boards: the URL itself, else every Zoho Recruit link in
    // the page (zoho.com/careers links careers.zohorecruit.com/rss AND
    // careers.zohocorp.com/jobs/Careers; only the latter serves jobs).
    const candidates: Array<{ host: string; tenant: string; pageName: string }> = [];
    const direct = parseZohoRecruitBoard(normalizedUrl.normalizedUrl);
    if (direct) candidates.push(direct);
    if (initialHtml) {
      const seen = new Set(candidates.map(c => c.host));
      for (const m of initialHtml.matchAll(/https?:\/\/([a-z0-9.-]+(?:zohorecruit\.(?:com|in|eu)|zohocorp\.com))\/jobs\/([A-Za-z0-9_-]+)/gi)) {
        const b = parseZohoRecruitBoard(`https://${m[1]}/jobs/${m[2]}`);
        if (b && !seen.has(b.host)) { seen.add(b.host); candidates.push(b); }
      }
    }
    if (candidates.length === 0) return { matched: false } as any;

    let board = candidates[0];
    let endpoint = '';
    let data: any = null;
    let lastStatus = 0;
    for (const candidate of candidates) {
      board = candidate;
      endpoint = `https://${board.host}/recruit/v2/public/Job_Openings?pagename=${encodeURIComponent(board.pageName)}`;
      logger.info(`[ZohoRecruitAdapter] Querying ${endpoint}`);
      const res = await fetchJson(endpoint, { timeoutMs: 30000 });
      lastStatus = res.status;
      if (res.status === 200 && res.data?.code === 'success' && Array.isArray(res.data.data)) {
        data = res.data;
        break;
      }
    }
    if (!data) {
      return {
        matched: false,
        error: `Zoho Recruit public API HTTP ${lastStatus} for ${candidates.map(c => c.host).join(', ')}`
      } as any;
    }
    const jobs = data.data
      .map((item: any) => mapZohoRecruitJob(item, board!.host, board!.pageName))
      .filter(Boolean) as DiscoveredJobRaw[];
    const completeness = CompletenessEstimatorService.evaluate(jobs.length, jobs.length || null);
    return {
      matched: jobs.length > 0,
      strategyName: this.name,
      sourceType: 'ZOHO_RECRUIT',
      atsType: 'ZOHO_RECRUIT',
      jobsEndpoint: endpoint,
      httpMethod: 'GET',
      companyName: board.tenant === 'zoho' ? 'Zoho' : prettifySlug(board.tenant.replace(/^go-/, '')),
      officialDomain: identityDomain(board.host, board.tenant) || board.host,
      jobs,
      expectedJobCount: jobs.length || null,
      completeness: completeness.completeness,
      paginationSupported: false,
      mappingConfig: { externalJobIdField: 'id', titleField: 'Posting_Title', locationField: 'City', countryField: 'Country' }
    };
  }
}
