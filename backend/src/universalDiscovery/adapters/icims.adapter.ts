import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { safeFetchUrl } from '../../utils/safeFetch.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { identityDomain, prettifySlug } from '../companyName.js';
import * as cheerio from 'cheerio';

/**
 * iCIMS discovery. Employer career pages (careers.prodapt.com) usually
 * embed/link the hosted portal ({tenant}.icims.com, e.g.
 * careersind-prodapt.icims.com); the hosted search page
 * /jobs/search?ss=1&pr={page} server-renders job rows.
 * Batch-1 Prodapt failed because the adapter only scraped the landing
 * page it was given and never followed the hosted-portal link.
 */
export class IcimsAdapter implements IJobSourceStrategy {
  public readonly name = 'ICIMS_ADAPTER';
  public readonly priority = 16;

  public canHandle(context: StrategyContext): boolean {
    if (context.fingerprint.atsVendor === 'ICIMS') return true;
    if (context.normalizedUrl.domain.includes('icims.com')) return true;
    if (context.fingerprint.iframeSources.some(src => src.includes('icims.com'))) return true;
    if (context.initialHtml && context.initialHtml.toLowerCase().includes('icims.com')) return true;
    // Blocked employer page (no HTML): allow tenant-host probing.
    if (!context.initialHtml && /^(careers|jobs)\./.test(context.normalizedUrl.domain)) return true;
    return false;
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml, fingerprint } = context;

    // Resolve hosted portal base: direct icims host, iframe, or any
    // *.icims.com link embedded in the employer page.
    let portalBase = '';
    if (normalizedUrl.domain.includes('icims.com')) {
      portalBase = normalizedUrl.baseUrl;
    } else {
      const iframe = fingerprint.iframeSources.find(src => src.includes('icims.com'));
      const linkMatch = initialHtml?.match(/https?:\/\/([a-z0-9-]+\.icims\.com)/i);
      const host = iframe ? new URL(iframe).hostname : linkMatch?.[1];
      if (host) portalBase = `https://${host}`;
    }
    if (!portalBase) {
      // Employer page unreachable/blocked (Prodapt disconnects bots, so
      // no HTML to mine for the hosted link): probe the standard iCIMS
      // tenant host patterns for the brand and accept only a portal
      // whose page actually mentions the brand.
      const brand = normalizedUrl.domain.split('.').filter(x => !['careers', 'jobs', 'career', 'www'].includes(x))[0];
      if (brand) {
        for (const host of [`careersind-${brand}.icims.com`, `careers-${brand}.icims.com`, `${brand}.icims.com`]) {
          try {
            const probe = await safeFetchUrl(`https://${host}/jobs/search?ss=1`, { timeoutMs: 20000 });
            if (probe.status === 200 && probe.text.toLowerCase().includes(brand.toLowerCase())) {
              portalBase = `https://${host}`;
              break;
            }
          } catch {}
        }
      }
    }
    if (!portalBase) return { matched: false } as any;

    const tenant = tenantFromIcimsHost(new URL(portalBase).hostname);
    const companyName = prettifySlug(tenant) || prettifySlug(normalizedUrl.domain.split('.')[0]);
    logger.info(`[IcimsAdapter] Probing iCIMS portal at ${portalBase}`);

    const allJobs: DiscoveredJobRaw[] = [];
    const seen = new Set<string>();
    let expectedCount: number | null = null;

    for (let page = 0; page < 60; page++) {
      const url = `${portalBase}/jobs/search?ss=1&pr=${page}`;
      let html = '';
      try {
        const res = await safeFetchUrl(url, { timeoutMs: 30000 });
        if (res.status !== 200 || !res.text) break;
        html = res.text;
      } catch (err: any) {
        logger.warn(`[IcimsAdapter] Portal page ${page} failed: ${err.message}`);
        break;
      }
      if (expectedCount === null) {
        const totalMatch = html.match(/(\d+)\s+results?/i);
        if (totalMatch) expectedCount = parseInt(totalMatch[1], 10);
      }
      const before = allJobs.length;
      for (const job of extractIcimsJobs(html, portalBase, companyName)) {
        const key = job.externalJobId || job.applicationUrl || job.title;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        allJobs.push(job);
      }
      if (allJobs.length === before) break;
      if (expectedCount !== null && allJobs.length >= expectedCount) break;
    }

    const completeness = CompletenessEstimatorService.evaluate(allJobs.length, expectedCount);
    return {
      matched: allJobs.length > 0,
      strategyName: this.name,
      sourceType: 'ICIMS',
      atsType: 'ICIMS',
      jobsEndpoint: `${portalBase}/jobs/search?ss=1`,
      httpMethod: 'GET',
      companyName,
      officialDomain: identityDomain(new URL(portalBase).hostname, tenant) || normalizedUrl.domain,
      jobs: allJobs,
      expectedJobCount: expectedCount,
      completeness: completeness.completeness,
      paginationSupported: true,
      mappingConfig: {
        titleField: 'title',
        locationField: 'location',
        applicationUrlField: 'applicationUrl'
      }
    };
  }
}

/** careersind-prodapt.icims.com -> prodapt; careers-acme.icims.com -> acme. */
export function tenantFromIcimsHost(host: string): string {
  const label = host.toLowerCase().split('.')[0];
  const parts = label.split('-').filter(Boolean);
  const prefixes = new Set(['careers', 'careersind', 'career', 'jobs', 'job', 'external', 'internal']);
  const rest = parts.filter(p => !prefixes.has(p));
  return (rest.length ? rest : parts).join('-');
}

export function extractIcimsJobs(html: string, portalBase: string, companyName: string): DiscoveredJobRaw[] {
  const $ = cheerio.load(html);
  const jobs: DiscoveredJobRaw[] = [];

  // JSON-LD JobPosting blocks (newer iCIMS portals).
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).html() || '{}');
      const items = Array.isArray(parsed) ? parsed : parsed['@graph'] || [parsed];
      for (const item of items) {
        if (item?.['@type'] !== 'JobPosting' || !item.title) continue;
        const loc = item.jobLocation?.address;
        jobs.push({
          title: String(item.title).trim(),
          location: [loc?.addressLocality, loc?.addressRegion, loc?.addressCountry].filter(Boolean).join(', ') || undefined,
          city: loc?.addressLocality || undefined,
          description: item.description || `${item.title} opportunity at ${companyName}.`,
          applicationUrl: item.url || undefined,
          url: item.url || undefined
        });
      }
    } catch {}
  });
  if (jobs.length > 0) return jobs;

  // Classic iCIMS table/card rows + generic /jobs/{id}/ links.
  const rowSelectors = '.iCIMS_JobsTable .row, .iCIMS_JobListItem, tr.iCIMS_TableRow, .iCIMS_JobCard, li[class*="job"]';
  const rows = $(rowSelectors);
  const parseRow = (el: any) => {
    const $el = $(el);
    const titleEl = $el.find('.title a, .iCIMS_JobTitle a, a[href*="/jobs/"]').first();
    const title = titleEl.text().replace(/\s+/g, ' ').trim();
    const href = titleEl.attr('href');
    if (!title || title.length < 3 || !href) return;
    const idMatch = href.match(/\/jobs\/(\d+)\//);
    const location = $el
      .find('.iCIMS_JobLocation, .location, [class*="location"]')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim();
    const snippet = $el.find('.description, .snippet, .iCIMS_JobSummary, .iCIMS_JobDescription').text().trim();
    const appUrl = new URL(href, portalBase).toString();
    jobs.push({
      externalJobId: idMatch?.[1],
      title,
      location: location || undefined,
      description: snippet && snippet.toLowerCase() !== title.toLowerCase()
        ? snippet
        : `${title} opportunity at ${companyName}.${location ? ` Location: ${location}.` : ''} Apply via the employer career portal.`,
      applicationUrl: appUrl,
      url: appUrl
    });
  };
  if (rows.length > 0) {
    rows.each((_, el) => parseRow(el));
  } else {
    $('a[href*="/jobs/"]').each((_, el) => parseRow($(el).closest('tr, li, div').get(0) || el));
  }
  return jobs;
}
