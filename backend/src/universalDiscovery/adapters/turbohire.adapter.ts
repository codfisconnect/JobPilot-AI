import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { identityDomain, prettifySlug } from '../companyName.js';
import { fetchJson, stripHtml, parseDateSafe, joinLocation } from './adapterUtils.js';

/**
 * TurboHire career pages ({tenant}.turbohire.co). Flow reverse-engineered
 * from the public bundle 24 Dec 2026:
 *   GET  {api}/api/token/noauth            (needs Origin/Referer of the
 *                                           tenant page; verified live)
 *   POST {api}/api/careerpagev2/filteredjobs?orgId={guid}&pageType=6
 *        Authorization: Bearer {access_token}, body = filter object,
 *        response { Result: [...] }
 * orgId GUID appears in page HTML (company logo blob path
 * company/{guid}/...). Verified live 24 Dec 2026 via this adapter:
 * Saint-Gobain 124 jobs, all India. (Raw curl to the data endpoint
 * hung from the dev VM; the adapter's fetch path works.)
 */
const TURBOHIRE_API = 'https://thapi-stage2.azurewebsites.net';

export function extractTurbohireOrgId(html?: string): string | null {
  if (!html) return null;
  const m =
    html.match(/company\/([0-9a-f]{8}-[0-9a-f-]{27,})\//i) ||
    html.match(/orgId["'=:\s]+([0-9a-f]{8}-[0-9a-f-]{27,})/i);
  return m ? m[1] : null;
}

export function mapTurbohireJob(item: any, host: string): DiscoveredJobRaw | null {
  const title = item?.JobTitle || item?.jobTitle || item?.Title || item?.title || item?.Name;
  if (!title) return null;
  const id = item.JobId || item.jobId || item.Id || item.id || item.JobRefId;
  let locations = item.Locations || item.locations || item.Location || item.location;
  // Saint-Gobain live shape: Locations is a JSON string
  // '[{"Address":"MUMBAI,MAHARASHTRA,INDIA",...}]'
  if (typeof locations === 'string' && locations.trim().startsWith('[')) {
    try { locations = JSON.parse(locations); } catch { /* keep string */ }
  }
  const locationText = Array.isArray(locations)
    ? locations
        .map((l: any) =>
          typeof l === 'string'
            ? l
            : l.Address || l.address || joinLocation([l.City || l.city, l.State || l.state, l.Country || l.country])
        )
        .filter(Boolean)
        .join('; ')
    : typeof locations === 'string'
      ? locations
      : joinLocation([item.City || item.city, item.State || item.state, item.Country || item.country]);
  return {
    externalJobId: id != null ? String(id) : undefined,
    title,
    location: locationText || undefined,
    city: item.City || item.city || undefined,
    country: item.Country || item.country || undefined,
    department: item.Department || item.department || item.DepartmentName || undefined,
    employmentType: item.JobType || item.jobType || item.EmploymentType || undefined,
    experience: item.Experience || item.experience || undefined,
    description: stripHtml(item.JobDescription || item.description || item.Description) || title,
    applicationUrl: id != null ? `https://${host}/job/${id}` : `https://${host}/`,
    postedAt: parseDateSafe(item.PostedDate || item.postedDate || item.CreatedDate || item.PublishedDate),
    rawPayload: item
  };
}

export class TurbohireAdapter implements IJobSourceStrategy {
  public readonly name = 'TURBOHIRE_ADAPTER';
  public readonly priority = 13;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'TURBOHIRE') return true;
    if (/(^|\.)turbohire\.co$/i.test(context.normalizedUrl.domain)) return true;
    return /turbohire\.co/i.test(context.initialHtml || '');
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    const host = new URL(normalizedUrl.normalizedUrl).hostname.toLowerCase();
    const tenant = host.split('.')[0];
    const orgId = extractTurbohireOrgId(initialHtml);
    if (!orgId) {
      return { matched: false, error: `TurboHire orgId not found in page HTML for ${host}` } as any;
    }
    const originHeaders = { Origin: `https://${host}`, Referer: `https://${host}/` };

    const tokenRes = await fetchJson(`${TURBOHIRE_API}/api/token/noauth`, {
      headers: originHeaders,
      timeoutMs: 20000
    });
    const token = tokenRes.data?.access_token;
    if (tokenRes.status !== 200 || !token) {
      return { matched: false, error: `TurboHire noauth token HTTP ${tokenRes.status} for ${host}` } as any;
    }

    const endpoint = `${TURBOHIRE_API}/api/careerpagev2/filteredjobs?orgId=${orgId}&pageType=6`;
    logger.info(`[TurbohireAdapter] Querying filteredjobs for ${host}`);
    const { status, data } = await fetchJson(endpoint, {
      method: 'POST',
      headers: { ...originHeaders, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      timeoutMs: 30000
    });
    const rows = Array.isArray(data?.Result) ? data.Result : Array.isArray(data) ? data : null;
    if (status !== 200 || !rows) {
      return { matched: false, error: `TurboHire filteredjobs HTTP ${status} for ${host}` } as any;
    }
    const jobs = rows.map((item: any) => mapTurbohireJob(item, host)).filter(Boolean) as DiscoveredJobRaw[];
    const completeness = CompletenessEstimatorService.evaluate(jobs.length, jobs.length || null);
    return {
      matched: jobs.length > 0,
      strategyName: this.name,
      sourceType: 'TURBOHIRE',
      atsType: 'TURBOHIRE',
      jobsEndpoint: endpoint,
      httpMethod: 'POST',
      companyName: prettifySlug(tenant),
      officialDomain: identityDomain(host, tenant) || host,
      jobs,
      expectedJobCount: jobs.length || null,
      completeness: completeness.completeness,
      paginationSupported: false,
      mappingConfig: { externalJobIdField: 'JobId', titleField: 'JobTitle', locationField: 'Locations' }
    };
  }
}
