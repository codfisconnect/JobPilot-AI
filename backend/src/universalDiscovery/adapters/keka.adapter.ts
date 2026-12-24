import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { identityDomain, prettifySlug } from '../companyName.js';
import { fetchJson, stripHtml, parseDateSafe, joinLocation } from './adapterUtils.js';

/**
 * Keka career portals ({tenant}.keka.com/careers). The page is a JS
 * shell that embeds a portal GUID; public endpoint verified live
 * 24 Dec 2026 (SurveySparrow, 14 jobs):
 *   GET https://{host}/careers/api/embedjobs/default/active/{guid}
 * GUID appears in initial HTML as
 *   fetch('/ats/documents/{guid}/careerportal/...html') or
 *   /careers/api/embedjobs/js/{guid}
 */
export function extractKekaGuid(html?: string): string | null {
  if (!html) return null;
  const m =
    html.match(/\/ats\/documents\/([0-9a-f]{8}-[0-9a-f-]{27,})\//i) ||
    html.match(/embedjobs\/js\/([0-9a-f]{8}-[0-9a-f-]{27,})/i);
  return m ? m[1] : null;
}

/** Many Keka jobs have no jobLocations; description often starts "Location - Chennai". */
export function locationFromKekaDescription(descriptionHtml?: string): string | undefined {
  const text = stripHtml(descriptionHtml || '');
  const m = text.match(/location\s*[-:]\s*([A-Za-z][A-Za-z .'-]{1,40}?)(?:\(|,|\n|experience|shift|$)/i);
  if (!m) return undefined;
  const city = m[1].trim().replace(/\s+/g, ' ');
  return city.length >= 3 ? city : undefined;
}

export function mapKekaJob(item: any, host: string): DiscoveredJobRaw | null {
  if (!item?.title) return null;
  const locs = Array.isArray(item.jobLocations) ? item.jobLocations : [];
  const first = locs[0];
  const location =
    joinLocation([first?.city || first?.name, first?.state, first?.countryName]) ||
    locationFromKekaDescription(item.description);
  const exp = item.experience;
  return {
    externalJobId: item.id != null ? String(item.id) : undefined,
    title: item.title,
    location,
    city: first?.city || undefined,
    stateProvince: first?.state || undefined,
    country: first?.countryName || undefined,
    department: item.departmentName || undefined,
    employmentType: item.jobType || undefined,
    experience:
      exp && (exp.min != null || exp.max != null)
        ? `${exp.min ?? 0}-${exp.max ?? ''} years`.replace('- years', '+ years')
        : undefined,
    description: stripHtml(item.description) || stripHtml(item.excerpt) || item.title,
    skills: Array.isArray(item.skillNames) ? item.skillNames : undefined,
    applicationUrl: item.id != null ? `https://${host}/careers/jobdetails/${item.id}` : undefined,
    postedAt: parseDateSafe(item.publishedOn),
    rawPayload: item
  };
}

export class KekaAdapter implements IJobSourceStrategy {
  public readonly name = 'KEKA_ADAPTER';
  public readonly priority = 13;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'KEKA') return true;
    if (/(^|\.)keka\.com$/i.test(context.normalizedUrl.domain)) return true;
    return /keka\.com\/careers|embedjobs/i.test(context.initialHtml || '');
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    const host = new URL(normalizedUrl.normalizedUrl).hostname.toLowerCase();
    const tenant = host.split('.')[0];
    const guid = extractKekaGuid(initialHtml);
    if (!guid) {
      return { matched: false, error: `Keka portal GUID not found in page HTML for ${host}` } as any;
    }
    const endpoint = `https://${host}/careers/api/embedjobs/default/active/${guid}`;
    logger.info(`[KekaAdapter] Querying ${endpoint}`);
    const { status, data } = await fetchJson(endpoint, { timeoutMs: 30000 });
    if (status !== 200 || !Array.isArray(data)) {
      return { matched: false, error: `Keka embedjobs API HTTP ${status} for ${host}` } as any;
    }
    const jobs = data.map((item: any) => mapKekaJob(item, host)).filter(Boolean) as DiscoveredJobRaw[];
    const completeness = CompletenessEstimatorService.evaluate(jobs.length, jobs.length || null);
    return {
      matched: jobs.length > 0,
      strategyName: this.name,
      sourceType: 'KEKA',
      atsType: 'KEKA',
      jobsEndpoint: endpoint,
      httpMethod: 'GET',
      companyName: prettifySlug(tenant),
      officialDomain: identityDomain(host, tenant) || host,
      jobs,
      expectedJobCount: jobs.length || null,
      completeness: completeness.completeness,
      paginationSupported: false,
      mappingConfig: { externalJobIdField: 'id', titleField: 'title', locationField: 'jobLocations' }
    };
  }
}
