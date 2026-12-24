import * as cheerio from 'cheerio';
import { safeFetchUrl } from '../utils/safeFetch.js';
import { FieldMapperService, DiscoveredFieldMapping } from './fieldMapper.service.js';
import { AiFieldMapperService } from './aiFieldMapper.service.js';
import { CompanyRepository } from '../repositories/company.repository.js';
import { JobRepositoryV1, decideReconciliation } from '../repositories/job.repository.js';
import { JobNormalizationService } from './jobNormalization.service.js';
import { LocationFilterService } from './locationFilter.service.js';
import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';
import { SourceHealth } from '@prisma/client';
import { HtmlJobDiscoveryService } from './htmlJobDiscovery.service.js';
import { EmbeddedDataDiscoveryService } from './embeddedDataDiscovery.service.js';

import { UniversalDiscoveryOrchestrator } from '../universalDiscovery/universalDiscoveryOrchestrator.js';
import { CompletenessStatus } from '../universalDiscovery/types.js';
import { CompletenessEstimatorService } from '../universalDiscovery/completenessEstimator.service.js';
import { GenericBrowserDiscoveryService } from '../universalDiscovery/services/genericBrowserDiscovery.service.js';
import { safeParseJson } from '../utils/safeJson.js';
import { cleanCompanyTitle, prettifySlug } from '../universalDiscovery/companyName.js';

export interface DiscoveryResult {
  detectedType: 'DIRECT_JSON' | 'JSON_API' | 'HTML' | 'EMBEDDED_DATA' | 'JSON_LD' | 'DYNAMIC_API' | 'SPECIALIZED_ATS' | string;
  sourceType?: string;
  atsType?: string;
  strategy?: string;
  sourceUrl: string;
  jobsEndpoint: string;
  companyName: string;
  officialDomain: string;
  jobCount: number;
  expectedJobCount?: number | null;
  completeness?: CompletenessStatus;
  paginationSupported?: boolean;
  paginationConfig?: any;
  mappingConfig: DiscoveredFieldMapping;
  sampleJobs: any[];
  allDiscoveredJobs?: any[];
  rawRecords?: number;
  uniqueRecords?: number;
  duplicatesRemoved?: number;
  pagesFetched?: number;
  pagesFailed?: number;
  lastPageReached?: boolean;
  warnings?: string[];
}

export interface SyncOutcome {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  expired?: number;
  /** Jobs dropped by the ingestion location filter (Chennai focus). */
  filteredOut?: number;
}

/**
 * Source types produced by a universal-discovery ATS adapter. Their stored
 * jobsEndpoint is NOT a plain fetchable job list: it needs the adapter's
 * headers, pagination and payload unwrapping (Infosys gateway, Oracle
 * requisitionList, Workday CXS, SuccessFactors RMK, ...). A sync that
 * rebuilds DiscoveryResult from the stored config therefore has to re-run
 * discovery instead of fetching jobsEndpoint directly — the naive fetch
 * returned the 1-item Oracle `items` wrapper for EXL/DP World and, with the
 * stale pre-fix mappingConfig stored at onboarding, skipped every one of
 * Infosys' 1,003 jobs (no titleField -> mapRecord null -> skipped).
 */
export const ADAPTER_BACKED_SOURCE_TYPES = new Set([
  'SPECIALIZED_ATS',
  'ATS_JOB_BOARD',
  'ORACLE_RECRUITING',
  'WORKDAY',
  'SAP_SUCCESSFACTORS',
  'SMARTRECRUITERS',
  'GREENHOUSE',
  'LEVER',
  'ASHBY',
  'ICIMS',
  'ZOHO_RECRUIT',
  'KEKA',
  'CSOD',
  'AMAZON_JOBS',
  'TURBOHIRE'
]);

export function needsAdapterRediscovery(discovery: DiscoveryResult): boolean {
  if (discovery.allDiscoveredJobs && discovery.allDiscoveredJobs.length > 0) return false;
  return (
    ADAPTER_BACKED_SOURCE_TYPES.has(discovery.detectedType) ||
    (!!discovery.sourceType && ADAPTER_BACKED_SOURCE_TYPES.has(discovery.sourceType))
  );
}

/**
 * Folds a fresh adapter discovery into the stored-config DiscoveryResult
 * used for sync. Jobs, completeness and the (possibly stale) mappingConfig
 * are refreshed; company identity and detectedType stay as stored so a
 * re-sync never creates a duplicate company under a new adapter name.
 * Returns the discovered jobs, or [] when rediscovery found nothing.
 */
export function mergeRediscoveryIntoDiscovery(
  discovery: DiscoveryResult,
  universal: {
    allDiscoveredJobs?: any[];
    expectedJobCount?: number | null;
    completeness?: CompletenessStatus;
    mappingConfig?: DiscoveredFieldMapping;
    jobsEndpoint?: string;
  } | null | undefined
): any[] {
  if (!universal || !universal.allDiscoveredJobs || universal.allDiscoveredJobs.length === 0) {
    return [];
  }
  discovery.expectedJobCount = universal.expectedJobCount;
  discovery.completeness = universal.completeness;
  if (universal.mappingConfig?.titleField) {
    discovery.mappingConfig = universal.mappingConfig;
  }
  if (universal.jobsEndpoint) {
    discovery.jobsEndpoint = universal.jobsEndpoint;
  }
  return universal.allDiscoveredJobs;
}

export interface FullOnboardResult {
  success: boolean;
  sourceConfigurationId: string;
  companyId: string;
  companyName: string;
  discovery: DiscoveryResult;
  sync: SyncOutcome;
  error?: string;
}

export class JobSourceDiscoveryService {
  /**
   * Resolves company name and official domain from URL and HTML metadata.
   */
  public static extractCompanyMetadata(
    pageUrl: string,
    html?: string,
    jsonPayload?: any
  ): { companyName: string; domain: string } {
    const parsed = new URL(pageUrl);
    let domain = parsed.hostname.toLowerCase();
    if (domain.startsWith('www.')) {
      domain = domain.slice(4);
    }

    const hostParts = domain.split('.');
    let baseBrand = hostParts[0];
    if (['careers', 'jobs', 'career', 'job', 'work'].includes(baseBrand.toLowerCase()) && hostParts.length > 2) {
      baseBrand = hostParts[1];
    }
    let companyName = prettifySlug(baseBrand);

    if (html) {
      try {
        const $ = cheerio.load(html);

        // 1. JSON-LD Organization or JobPosting
        $('script[type="application/ld+json"]').each((_, el) => {
          try {
            const parsedLd = JSON.parse($(el).html() || '{}');
            if (parsedLd['@type'] === 'Organization' && parsedLd.name) {
              companyName = parsedLd.name;
            } else if (parsedLd.hiringOrganization && parsedLd.hiringOrganization.name) {
              companyName = parsedLd.hiringOrganization.name;
            }
          } catch {}
        });

        // 2. OpenGraph site name or title
        const ogSiteName = $('meta[property="og:site_name"]').attr('content');
        const cleanedOg = ogSiteName ? cleanCompanyTitle(ogSiteName) : '';
        if (cleanedOg) {
          companyName = cleanedOg;
        } else {
          const ogTitle = $('meta[property="og:title"]').attr('content');
          if (ogTitle) {
            companyName = this.cleanCompanyCandidate(ogTitle, companyName);
          }
        }

        // 3. Document <title>
        const titleText = $('title').text().trim();
        if (titleText) {
          const cleanedFromTitle = this.cleanCompanyCandidate(titleText, companyName);
          if (cleanedFromTitle && cleanedFromTitle !== titleText) {
            companyName = cleanedFromTitle;
          } else if (!ogSiteName && (!companyName || companyName === domain.split('.')[0])) {
            companyName = cleanedFromTitle || companyName;
          }
        }
      } catch (err: any) {
        logger.warn(`[JobSourceDiscoveryService] HTML metadata extraction error: ${err.message}`);
      }
    }

    // Specific domain enhancements
    if (domain === 'codfis.com' && !companyName.toLowerCase().includes('technologies')) {
      companyName = 'Codfis Technologies';
    }

    return { companyName, domain };
  }

  /**
   * Cleans raw title or OG strings to extract a reliable company name.
   */
  private static cleanCompanyCandidate(raw: string, fallback: string): string {
    if (!raw) return fallback;
    let clean = raw.trim();

    // Check for "Careers at [Company]" or "Jobs at [Company]"
    const atMatch = clean.match(/(?:careers|jobs|working|openings)\s+at\s+([^|\-—:]+)/i);
    if (atMatch && atMatch[1]?.trim()) {
      return atMatch[1].trim();
    }

    // Split on delimiters
    const parts = clean.split(/[|\-—:]/).map(p => p.trim()).filter(Boolean);
    const genericSlogans = [
      'careers', 'jobs', 'openings', 'positions', 'join us',
      'do the work that matters', 'make an impact', 'explore opportunities',
      'work with us', 'future of work', 'grow with us', 'home',
      'career opportunities', 'job search', 'search jobs'
    ];

    for (const part of parts) {
      const lower = part.toLowerCase().trim();
      // Skip parts that match generic slogans or terms
      if (
        genericSlogans.some(s => lower === s || lower.startsWith(s + ' ') || lower.endsWith(' ' + s)) ||
        lower.includes('jobs & culture') || lower.includes('culture & jobs')
      ) {
        continue;
      }
      if (part.length >= 2 && part.length <= 40) {
        // If part contains underscores or hyphens with no spaces (e.g. "raintech_software" or "acme-solutions")
        // clean into Title Case words: "Raintech Software"
        if ((part.includes('_') || part.includes('-')) && !part.includes(' ')) {
          return part
            .split(/[-_]/)
            .filter(Boolean)
            .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ');
        }
        return part;
      }
    }

    return fallback;
  }

  /**
   * Discovers and parses endpoints from HTML scripts, fetch calls, or links.
   */
  public static extractEndpointCandidatesFromHtml(pageUrl: string, html: string): string[] {
    const candidates: Set<string> = new Set();
    const baseUrl = new URL(pageUrl);

    // Regex for fetch, axios, XMLHttpRequest, or quoted API endpoints
    const apiRegex = /(?:fetch|axios(?:\.get)?|url|endpoint)\s*\(\s*['"`]([^'"`]+)['"`]/gi;
    let match: RegExpExecArray | null;
    while ((match = apiRegex.exec(html)) !== null) {
      const candidatePath = match[1].trim();
      if (candidatePath && !candidatePath.startsWith('data:') && !candidatePath.endsWith('.js') && !candidatePath.endsWith('.css')) {
        try {
          const resolved = new URL(candidatePath, baseUrl.origin).toString();
          candidates.add(resolved);
        } catch {}
      }
    }

    // Look for string literals containing /jobs or /careers or /api or /bin
    const literalRegex = /['"`](\/(?:api|bin\/[a-z0-9\-_]+)?\/(?:jobs|careers|openings|positions|careers[a-zA-Z0-9_\-]+)(?:\.[a-z]+)?)['"`]/gi;
    while ((match = literalRegex.exec(html)) !== null) {
      const candidatePath = match[1].trim();
      try {
        const resolved = new URL(candidatePath, baseUrl.origin).toString();
        candidates.add(resolved);
      } catch {}
    }

    // Look for searchApiEndpoint / apiUrl in HTML/props
    const propApiRegex = /(?:searchApiEndpoint|apiEndpoint|apiUrl|endpoint)["']?\s*:\s*["']([^"']+)["']/gi;
    while ((match = propApiRegex.exec(html)) !== null) {
      const candidatePath = match[1].trim();
      try {
        const resolved = new URL(candidatePath, baseUrl.origin).toString();
        candidates.add(resolved);
      } catch {}
    }

    return Array.from(candidates);
  }

  /**
   * Main discovery entrypoint: executes Universal Discovery Engine V2.
   */
  public static async discoverSource(rawUrl: string): Promise<DiscoveryResult> {
    logger.info(`[JobSourceDiscoveryService] Starting universal discovery for: ${rawUrl}`);

    const universal = await UniversalDiscoveryOrchestrator.discover(rawUrl);

    return {
      detectedType: universal.detectedType as any,
      sourceType: universal.sourceType,
      atsType: universal.atsType,
      strategy: universal.strategy,
      sourceUrl: universal.sourceUrl,
      jobsEndpoint: universal.jobsEndpoint,
      companyName: universal.companyName,
      officialDomain: universal.officialDomain,
      jobCount: universal.discoveredJobCount,
      expectedJobCount: universal.expectedJobCount,
      completeness: universal.completeness,
      paginationSupported: universal.paginationSupported,
      paginationConfig: universal.paginationConfig,
      mappingConfig: universal.mappingConfig,
      sampleJobs: universal.sampleJobs,
      allDiscoveredJobs: universal.allDiscoveredJobs,
      rawRecords: universal.rawRecords,
      uniqueRecords: universal.uniqueRecords,
      duplicatesRemoved: universal.duplicatesRemoved,
      pagesFetched: universal.pagesFetched,
      pagesFailed: universal.pagesFailed,
      lastPageReached: universal.lastPageReached,
      warnings: universal.warnings
    };
  }

  /**
   * Syncs jobs using an existing JobSourceConfiguration record or direct discovery result.
   */
  public static async syncDiscoveredSource(
    configId: string,
    discovery: DiscoveryResult
  ): Promise<SyncOutcome> {
    const outcome: SyncOutcome = { created: 0, updated: 0, skipped: 0, failed: 0, filteredOut: 0 };

    let rawRecords: any[] = [];
    let rediscoveredViaAdapter = false;
    if (discovery.allDiscoveredJobs && discovery.allDiscoveredJobs.length > 0) {
      // Use jobs discovered through universal orchestrator / adapters (e.g. RippleHire, Workday, etc.)
      rawRecords = discovery.allDiscoveredJobs;
    } else {
      if (needsAdapterRediscovery(discovery)) {
        // Stored-config sync (manual/scheduler) has no adapter jobs and
        // possibly a stale mappingConfig. Re-run the adapter discovery
        // that onboarded this source; fetching jobsEndpoint directly
        // cannot reproduce its pagination/headers/payload shape.
        try {
          const universalRes = await UniversalDiscoveryOrchestrator.discover(discovery.sourceUrl);
          rawRecords = mergeRediscoveryIntoDiscovery(discovery, universalRes);
          rediscoveredViaAdapter = rawRecords.length > 0;
        } catch (atsErr: any) {
          logger.warn(`[JobSourceDiscoveryService] Adapter rediscovery for ${discovery.detectedType} warning: ${atsErr.message}`);
        }
      }
      if (rawRecords.length === 0) {
      // 1. Fetch live jobs payload with pagination support
      let endpointToFetch = discovery.jobsEndpoint;
      try {
        const u = new URL(endpointToFetch);
        const rowsParam = u.searchParams.get('rows');
        if (rowsParam && parseInt(rowsParam, 10) === 50) {
          u.searchParams.set('rows', '1000');
          endpointToFetch = u.toString();
        }
      } catch {}

      if (discovery.detectedType === 'BROWSER_RENDERED') {
        const browserRes = await GenericBrowserDiscoveryService.discoverRenderedJobs(
          discovery.sourceUrl || discovery.jobsEndpoint,
          discovery.companyName,
          { timeoutMs: 30000, maxPages: 10 }
        );
        rawRecords = browserRes.jobs;
        discovery.expectedJobCount = browserRes.sourceTotal;
        discovery.completeness = browserRes.completeness;
      } else {
        const res = await safeFetchUrl(endpointToFetch, { timeoutMs: 15000 });
        if (res.status !== 200) {
          throw new Error(`Endpoint returned status ${res.status}`);
        }

        if (discovery.detectedType === 'EMBEDDED_DATA') {
          const embeddedResult = EmbeddedDataDiscoveryService.extractEmbeddedJobsFromHtml(res.text);
          if (embeddedResult && embeddedResult.jobs.length > 0) {
            rawRecords = embeddedResult.jobs;
          }
        } else if (discovery.detectedType === 'HTML') {
          const htmlResult = await HtmlJobDiscoveryService.extractJobsFromHtml(discovery.jobsEndpoint, res.text);
          if (htmlResult && htmlResult.jobs.length > 0) {
            rawRecords = htmlResult.jobs;
          }
        } else if (discovery.detectedType === 'JSON_LD') {
          const $ = cheerio.load(res.text);
          $('script[type="application/ld+json"]').each((_, el) => {
            try {
              const parsed = JSON.parse($(el).html() || '{}');
              if (parsed['@type'] === 'JobPosting') rawRecords.push(parsed);
              else if (Array.isArray(parsed['@graph'])) {
                parsed['@graph'].forEach((item: any) => {
                  if (item['@type'] === 'JobPosting') rawRecords.push(item);
                });
              }
            } catch {}
          });
        } else {
          const jsonResult = safeParseJson(res.text, res.contentType || res.headers?.['content-type']);
          if (jsonResult.success && jsonResult.data) {
            const payload = jsonResult.data;
            const { jobs } = FieldMapperService.extractJobsArray(payload);
            rawRecords = [...jobs];

            // Universal pagination: Check if source reports more total jobs than returned in page 1
            const reportedTotal = CompletenessEstimatorService.extractReportedTotal(payload);
            if (reportedTotal !== null && reportedTotal !== undefined) {
              discovery.expectedJobCount = reportedTotal;
            }

            if (reportedTotal && reportedTotal > rawRecords.length) {
              try {
                const paginatedUrlObj = new URL(discovery.jobsEndpoint);
                const rowsParam = paginatedUrlObj.searchParams.get('rows');
                const pageSize = rowsParam ? parseInt(rowsParam, 10) : (jobs.length || 20);
                let currentOffset = rawRecords.length;
                let pageCount = 0;
                const maxPages = 50;

                while (rawRecords.length < reportedTotal && pageCount < maxPages) {
                  if (paginatedUrlObj.searchParams.has('start')) {
                    paginatedUrlObj.searchParams.set('start', String(currentOffset));
                  } else if (paginatedUrlObj.searchParams.has('offset')) {
                    paginatedUrlObj.searchParams.set('offset', String(currentOffset));
                  } else if (paginatedUrlObj.searchParams.has('page')) {
                    const currentPage = Math.floor(currentOffset / pageSize) + 1;
                    paginatedUrlObj.searchParams.set('page', String(currentPage));
                  } else {
                    paginatedUrlObj.searchParams.set('start', String(currentOffset));
                  }

                  const nextRes = await safeFetchUrl(paginatedUrlObj.toString(), { timeoutMs: 12000 });
                  if (nextRes.status !== 200 || !nextRes.text.trim()) break;
                  const nextJsonResult = safeParseJson(nextRes.text, nextRes.contentType || nextRes.headers?.['content-type']);
                  if (!nextJsonResult.success || !nextJsonResult.data) break;
                  const { jobs: nextJobs } = FieldMapperService.extractJobsArray(nextJsonResult.data);
                  if (!nextJobs || nextJobs.length === 0) break;
                  rawRecords.push(...nextJobs);
                  currentOffset += nextJobs.length;
                  pageCount++;
                }
              } catch (pageErr: any) {
                logger.warn(`[JobSourceDiscoveryService] Pagination loop encountered warning: ${pageErr.message}`);
              }
            }
          } else if (jsonResult.isHtml) {
            logger.info(`[JobSourceDiscoveryService] Endpoint returned HTML instead of expected JSON. Attempting HTML and embedded state extraction.`);
            const htmlResult = await HtmlJobDiscoveryService.extractJobsFromHtml(discovery.jobsEndpoint, res.text);
            if (htmlResult && htmlResult.jobs.length > 0) {
              rawRecords = htmlResult.jobs;
            } else {
              const embeddedResult = EmbeddedDataDiscoveryService.extractEmbeddedJobsFromHtml(res.text);
              if (embeddedResult && embeddedResult.jobs.length > 0) {
                rawRecords = embeddedResult.jobs;
              }
            }
          } else {
            logger.warn(`[JobSourceDiscoveryService] Failed to parse endpoint response safely: ${jsonResult.error}`);
          }
        }
      }
      }
    }

    if (rawRecords.length === 0) {
      logger.warn(`[JobSourceDiscoveryService] No job records extracted for ${discovery.companyName} at ${discovery.jobsEndpoint}`);
    }

    // 2. Resolve Canonical Company
    const company = await CompanyRepository.resolveOrCreate({
      name: discovery.companyName,
      officialDomain: discovery.officialDomain,
      careersUrl: discovery.sourceUrl,
      sourceType: discovery.detectedType
    });

    // 3. Register Canonical CompanySource
    const companySource = await CompanyRepository.registerSource({
      companyId: company.id,
      sourceType: discovery.detectedType,
      sourceName: discovery.companyName,
      sourceUrl: discovery.sourceUrl,
      externalIdentifier: discovery.jobsEndpoint
    });

    // 4. Ingest and persist jobs via canonical V1 architecture
    const defaults = {
      companyName: company.name,
      companyDomain: company.officialDomain || discovery.officialDomain,
      careersUrl: discovery.sourceUrl,
      sourceType: discovery.detectedType,
      sourceName: discovery.companyName
    };

    const seenJobIds: string[] = [];

    // Ingestion location filter: grandfathered pre-filter sources are OFF
    // (existing world jobs let be). For newer sources the env mode wins
    // over the baked-in discoveryMetadata.locationFilter (written back by
    // every sync), so switching INGESTION_LOCATION_FILTER chennai->india
    // widens already-connected sources on re-sync. A per-source mode
    // applies only when deliberately set with locationFilterOverride.
    let sourceLocationFilterOverride: unknown;
    let sourceLocationFilterOverrideExplicit = false;
    let sourceCreatedAt: Date | null = null;
    let existingDiscoveryMetadata: Record<string, unknown> = {};
    try {
      const existingConfig = await prisma.jobSourceConfiguration.findUnique({
        where: { id: configId },
        select: { discoveryMetadata: true, createdAt: true }
      });
      existingDiscoveryMetadata = (existingConfig?.discoveryMetadata as any) || {};
      sourceLocationFilterOverride = existingDiscoveryMetadata.locationFilter;
      sourceLocationFilterOverrideExplicit =
        existingDiscoveryMetadata.locationFilterOverride === true;
      sourceCreatedAt = existingConfig?.createdAt ?? null;
    } catch { /* fall back to global mode */ }
    const { mode: locationFilterMode, grandfathered: locationFilterGrandfathered } =
      LocationFilterService.resolveModeForSource({
        override: sourceLocationFilterOverride,
        overrideExplicit: sourceLocationFilterOverrideExplicit,
        sourceCreatedAt
      });
    // Inventory before this sync, for reconciliation sanity checks.
    const previousActiveCount = await JobRepositoryV1.countActiveIngestedJobs(
      company.id, discovery.detectedType, configId
    ).catch(() => 0);

    // Persist with bounded concurrency: sequential per-job upserts
    // (3+ DB round-trips each) blew the 480s bulk budget on Amazon's
    // ~1,987 India jobs in prod (25 Dec 2026) and lost the whole
    // source. Dedupe within the batch first so concurrent workers
    // never race the same externalJobId.
    const dedupedRecords: any[] = [];
    const batchKeys = new Set<string>();
    for (const r of rawRecords) {
      const key = r.externalJobId ? `ext:${r.externalJobId}` : r.applicationUrl || r.url ? `url:${r.applicationUrl || r.url}` : null;
      if (key && batchKeys.has(key)) continue;
      if (key) batchKeys.add(key);
      dedupedRecords.push(r);
    }
    const persistConcurrency = Math.max(
      1,
      Math.min(Number(process.env.INGEST_PERSIST_CONCURRENCY) || 8, 16)
    );
    let nextRecordIndex = 0;
    const persistWorker = async (): Promise<void> => {
      while (nextRecordIndex < dedupedRecords.length) {
        const rawItem = dedupedRecords[nextRecordIndex++];
      try {
        const itemToMap = rawItem.rawPayload || rawItem;
        let mapped = FieldMapperService.mapRecord(itemToMap, discovery.mappingConfig, defaults);
        if (!mapped || !mapped.title) {
          // If mapRecord on rawPayload didn't match (e.g. DiscoveredJobRaw fields), use DiscoveredJobRaw fields directly
          if (rawItem.title) {
            mapped = {
              externalJobId: rawItem.externalJobId,
              title: rawItem.title,
              department: rawItem.department,
              location: rawItem.location,
              country: rawItem.country,
              city: rawItem.city,
              stateProvince: rawItem.stateProvince,
              remoteType: rawItem.workMode,
              employmentType: rawItem.employmentType,
              experience: rawItem.experience,
              salary: rawItem.salary,
              descriptionHtml: rawItem.description,
              descriptionText: rawItem.description || rawItem.title,
              responsibilities: rawItem.responsibilities,
              requirements: rawItem.requirements,
              skills: rawItem.skills,
              preferredQualifications: rawItem.preferredSkills,
              sourceUrl: rawItem.url || rawItem.applicationUrl || defaults.careersUrl,
              applicationUrl: rawItem.applicationUrl || rawItem.url || defaults.careersUrl,
              postedAt: rawItem.postedAt,
              sourcePublishedAt: rawItem.sourcePublishedAt,
              firstDiscoveredAt: rawItem.firstDiscoveredAt,
              sourceDateField: rawItem.sourceDateField,
              sourceDatePrecision: rawItem.sourceDatePrecision,
              sourceTimezone: rawItem.sourceTimezone,
              dateSourceType: rawItem.dateSourceType,
              rawPostingDate: rawItem.rawPostingDate,
              rawPayload: rawItem.rawPayload || rawItem,
              companyName: defaults.companyName,
              sourceType: defaults.sourceType,
              sourceName: defaults.sourceName
            };
          } else {
            outcome.skipped++;
            continue;
          }
        }

        if (mapped && mapped.title) {
          if (!mapped.externalJobId && rawItem.externalJobId) mapped.externalJobId = rawItem.externalJobId;
          if (!mapped.country && (rawItem.country || rawItem.countryName || (rawItem.rawPayload && (rawItem.rawPayload.countryName || rawItem.rawPayload.country)))) {
            mapped.country = rawItem.country || rawItem.countryName || rawItem.rawPayload.countryName || rawItem.rawPayload.country;
          }
          if (!mapped.city && (rawItem.city || (rawItem.rawPayload && rawItem.rawPayload.city))) {
            mapped.city = rawItem.city || rawItem.rawPayload.city;
          }
          if ((!mapped.location || /^\d+\s+locations?$/i.test(mapped.location)) && (rawItem.location || rawItem.displayLocation || (rawItem.rawPayload && (rawItem.rawPayload.displayLocation || rawItem.rawPayload.location)))) {
            mapped.location = rawItem.location || rawItem.displayLocation || rawItem.rawPayload.displayLocation || rawItem.rawPayload.location;
          }
          // Exact application URL preservation: adapter-produced applicationUrl/jobUrl MUST take precedence over generic careersUrl
          const exactTargetUrl = rawItem.applicationUrl || rawItem.jobUrl || (rawItem.rawPayload && (rawItem.rawPayload.jobUrl || rawItem.rawPayload.applicationUrl));
          if (exactTargetUrl && (!mapped.applicationUrl || mapped.applicationUrl === defaults.careersUrl)) {
            mapped.applicationUrl = exactTargetUrl;
          }
          const exactSourceUrl = rawItem.sourceUrl || rawItem.url || exactTargetUrl;
          if (exactSourceUrl && (!mapped.sourceUrl || mapped.sourceUrl === defaults.careersUrl)) {
            mapped.sourceUrl = exactSourceUrl;
          }
          const richRawDesc = rawItem.description ||
            (rawItem.rawPayload && (rawItem.rawPayload.jobDesc || rawItem.rawPayload.jobDescription || rawItem.rawPayload.jobDescriptionHtml || rawItem.rawPayload.descriptionPlain || rawItem.rawPayload.content || rawItem.rawPayload.descriptionText || rawItem.rawPayload.details));
          if (richRawDesc && (!mapped.descriptionText || mapped.descriptionText === mapped.title || mapped.descriptionText.length < richRawDesc.length)) {
            mapped.descriptionText = richRawDesc;
          }
          if (rawItem.responsibilities && Array.isArray(rawItem.responsibilities) && rawItem.responsibilities.length > 0 && (!mapped.responsibilities || mapped.responsibilities.length === 0)) {
            mapped.responsibilities = rawItem.responsibilities;
          }
          if (rawItem.requirements && Array.isArray(rawItem.requirements) && rawItem.requirements.length > 0 && (!mapped.requirements || mapped.requirements.length === 0)) {
            mapped.requirements = rawItem.requirements;
          }
          if (rawItem.skills && Array.isArray(rawItem.skills) && rawItem.skills.length > 0 && (!mapped.skills || mapped.skills.length === 0)) {
            mapped.skills = rawItem.skills;
          }

          // If descriptionText is still equal to title, attempt to build from responsibilities/requirements
          if ((!mapped.descriptionText || mapped.descriptionText.trim().toLowerCase() === mapped.title.trim().toLowerCase()) &&
              ((mapped.responsibilities && mapped.responsibilities.length > 0) || (mapped.requirements && mapped.requirements.length > 0))) {
            const parts: string[] = [];
            if (mapped.responsibilities && mapped.responsibilities.length > 0) {
              parts.push(`Key Responsibilities:\n${mapped.responsibilities.map((r: string) => `• ${r}`).join('\n')}`);
            }
            if (mapped.requirements && mapped.requirements.length > 0) {
              parts.push(`Qualifications & Requirements:\n${mapped.requirements.map((req: string) => `• ${req}`).join('\n')}`);
            }
            mapped.descriptionText = parts.join('\n\n');
          }
        }

        const normalized = JobNormalizationService.normalize(mapped);

        // Location filter (new sources only; grandfathered sources
        // resolve to 'off' above): drop out-of-scope jobs before they are
        // stored. Filtered jobs are not in seenJobIds, so previously
        // ingested copies expire via source reconciliation. Widening
        // chennai->india keeps every previously kept job (subset), so a
        // re-sync after the switch cannot expire Chennai jobs.
        const locationDecision = LocationFilterService.evaluate(normalized, locationFilterMode);
        if (!locationDecision.keep) {
          outcome.filteredOut = (outcome.filteredOut || 0) + 1;
          continue;
        }

        const { job, isNew } = await JobRepositoryV1.upsertNormalizedJob(company.id, normalized, configId);
        seenJobIds.push(job.id);

        if (isNew) {
          outcome.created++;
        } else {
          outcome.updated++;
        }
      } catch (itemErr: any) {
        outcome.skipped++;
        logger.warn(`[JobSourceDiscoveryService] Skipped job record: ${itemErr.message}`);
      }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(persistConcurrency, dedupedRecords.length) }, () => persistWorker())
    );

    // 5. Source-Specific Job Reconciliation — active jobs only.
    // A job missing from a trustworthy, complete-enough sync has left the
    // career page, so it expires promptly (not after a 14-day grace).
    // A failed/empty/partial/suspiciously-small sync proves nothing and
    // must never wipe the source. See decideReconciliation.
    const reconciliation = decideReconciliation({
      completeness: discovery.completeness,
      rawCount: rawRecords.length,
      seenCount: seenJobIds.length,
      filteredOut: outcome.filteredOut || 0,
      expectedJobCount: discovery.expectedJobCount ?? null,
      previousActiveCount
    });
    if (reconciliation.mode === 'prompt') {
      const { expiredCount } = await JobRepositoryV1.reconcileSourceJobs(
        company.id,
        discovery.detectedType,
        seenJobIds,
        { jobSourceId: configId, mode: 'prompt' }
      );
      outcome.expired = expiredCount;
      logger.info(`[JobSourceDiscoveryService] Reconciliation (${reconciliation.reason}): expired ${expiredCount} missing jobs for ${discovery.companyName}.`);
    } else {
      outcome.expired = 0;
      logger.info(`[JobSourceDiscoveryService] Skipping expiration reconciliation (${reconciliation.reason}; completeness=${discovery.completeness || 'EMPTY'}, raw=${rawRecords.length}, seen=${seenJobIds.length}, previousActive=${previousActiveCount}) to protect existing inventory.`);
    }

    // 6. Update health and stats on CompanySource & JobSourceConfiguration
    await CompanyRepository.updateSourceHealth(companySource.id, true);

    const isPartial = discovery.completeness === 'PARTIAL' || (discovery.expectedJobCount && rawRecords.length < discovery.expectedJobCount);
    const resolvedCompleteness = isPartial ? 'PARTIAL' : (discovery.completeness || (discovery.expectedJobCount && rawRecords.length >= discovery.expectedJobCount ? 'COMPLETE' : 'UNKNOWN'));

    await prisma.jobSourceConfiguration.update({
      where: { id: configId },
      data: {
        companyId: company.id,
        companySourceId: companySource.id,
        // Heal stale stored mapping/endpoint (e.g. Infosys onboarded
        // before its adapter declared a mappingConfig) so the config
        // reflects what the adapter actually uses.
        ...(rediscoveredViaAdapter
          ? {
              mappingConfig: discovery.mappingConfig as any,
              jobsEndpoint: discovery.jobsEndpoint
            }
          : {}),
        healthStatus: isPartial ? SourceHealth.DEGRADED : SourceHealth.HEALTHY,
        lastSyncAt: new Date(),
        lastSuccessfulSyncAt: new Date(),
        lastSyncError: null,
        jobsFound: rawRecords.length,
        jobsCreated: outcome.created,
        jobsUpdated: outcome.updated,
        jobsExpired: outcome.expired || 0,
        syncInProgress: false,
        syncLockToken: null,
        discoveryMetadata: {
          ...existingDiscoveryMetadata,
          lastSyncAt: new Date().toISOString(),
          jobCount: rawRecords.length,
          expectedJobCount: discovery.expectedJobCount ?? null,
          completeness: resolvedCompleteness,
          detectedType: discovery.detectedType,
          atsType: discovery.atsType ?? null,
          strategy: discovery.strategy ?? null,
          locationFilter: locationFilterMode,
          // Preserve a deliberate per-source override; the baked
          // locationFilter value alone never pins the mode (env wins).
          locationFilterOverride: sourceLocationFilterOverrideExplicit,
          locationFilterGrandfathered,
          filteredOutByLocation: outcome.filteredOut || 0,
          reconciliation: reconciliation.reason,
          paginationSupported: discovery.paginationSupported ?? true,
          paginationConfig: discovery.paginationConfig ?? null
        }
      }
    });

    return outcome;
  }

  /**
   * Full admin onboarding pipeline:
   * URL -> Validate & Safe Fetch -> Discover -> Infer Schema -> Persist Configuration -> First Sync.
   */
  public static async discoverAndOnboard(url: string): Promise<FullOnboardResult> {
    try {
      // 1. Run discovery pipeline
      const discovery = await this.discoverSource(url);

      // 2. Resolve Canonical Company
      const company = await CompanyRepository.resolveOrCreate({
        name: discovery.companyName,
        officialDomain: discovery.officialDomain,
        careersUrl: discovery.sourceUrl,
        sourceType: discovery.detectedType
      });

      // 3. Persist or Update JobSourceConfiguration
      let config = await prisma.jobSourceConfiguration.findFirst({
        where: {
          companyId: company.id,
          OR: [
            { sourceUrl: discovery.sourceUrl },
            { jobsEndpoint: discovery.jobsEndpoint }
          ]
        }
      });

      if (config) {
        config = await prisma.jobSourceConfiguration.update({
          where: { id: config.id },
          data: {
            sourceUrl: discovery.sourceUrl,
            jobsEndpoint: discovery.jobsEndpoint,
            sourceType: discovery.detectedType,
            mappingConfig: discovery.mappingConfig as any,
            discoveryMetadata: {
              // Keep prior metadata (incl. a deliberate
              // locationFilterOverride) across re-discovery.
              ...((config.discoveryMetadata as any) || {}),
              discoveredAt: new Date().toISOString(),
              jobCount: discovery.jobCount,
              expectedJobCount: discovery.expectedJobCount ?? null,
              completeness: discovery.completeness ?? 'UNKNOWN',
              detectedType: discovery.detectedType,
              atsType: discovery.atsType ?? null,
              strategy: discovery.strategy ?? null,
              paginationSupported: discovery.paginationSupported ?? false,
              paginationConfig: discovery.paginationConfig ?? null
            },
            lastDiscoveryAt: new Date(),
            healthStatus: discovery.completeness === 'PARTIAL' ? SourceHealth.DEGRADED : SourceHealth.HEALTHY
          }
        });
      } else {
        config = await prisma.jobSourceConfiguration.create({
          data: {
            companyId: company.id,
            sourceUrl: discovery.sourceUrl,
            jobsEndpoint: discovery.jobsEndpoint,
            sourceType: discovery.detectedType,
            parserType: 'AUTO',
            httpMethod: 'GET',
            mappingConfig: discovery.mappingConfig as any,
            discoveryMetadata: {
              discoveredAt: new Date().toISOString(),
              jobCount: discovery.jobCount,
              expectedJobCount: discovery.expectedJobCount ?? null,
              completeness: discovery.completeness ?? 'UNKNOWN',
              detectedType: discovery.detectedType,
              atsType: discovery.atsType ?? null,
              strategy: discovery.strategy ?? null,
              paginationSupported: discovery.paginationSupported ?? false,
              paginationConfig: discovery.paginationConfig ?? null
            },
            lastDiscoveryAt: new Date(),
            healthStatus: discovery.completeness === 'PARTIAL' ? SourceHealth.DEGRADED : SourceHealth.HEALTHY
          }
        });
      }

      // 4. Run immediate first sync
      const syncOutcome = await this.syncDiscoveredSource(config.id, discovery);

      return {
        success: true,
        sourceConfigurationId: config.id,
        companyId: company.id,
        companyName: company.name,
        discovery,
        sync: syncOutcome
      };
    } catch (err: any) {
      logger.error(`[JobSourceDiscoveryService] Onboarding failed: ${err.message}`);
      return {
        success: false,
        sourceConfigurationId: '',
        companyId: '',
        companyName: '',
        discovery: {
          detectedType: 'HTML',
          sourceUrl: url,
          jobsEndpoint: '',
          companyName: '',
          officialDomain: '',
          jobCount: 0,
          mappingConfig: {},
          sampleJobs: []
        },
        sync: { created: 0, updated: 0, skipped: 0, failed: 1 },
        error: err.message
      };
    }
  }

  /**
   * Resync an existing configured job source by ID.
   */
  public static async resyncConfiguration(configId: string): Promise<{ success: boolean; sync: SyncOutcome; error?: string }> {
    const config = await prisma.jobSourceConfiguration.findUnique({
      where: { id: configId },
      include: { company: true }
    });

    if (!config) {
      throw new Error(`JobSourceConfiguration with id ${configId} not found.`);
    }

    try {
      let endpoint = config.jobsEndpoint || config.sourceUrl;
      try {
        const u = new URL(endpoint);
        if (u.searchParams.get('rows') === '50') {
          u.searchParams.set('rows', '1000');
          endpoint = u.toString();
        }
      } catch {}

      const meta = (config.discoveryMetadata as any) || {};

      const discovery: DiscoveryResult = {
        detectedType: config.sourceType as any,
        sourceUrl: config.sourceUrl,
        jobsEndpoint: endpoint,
        companyName: config.company.name,
        officialDomain: config.company.officialDomain || '',
        jobCount: config.jobsFound,
        expectedJobCount: meta.expectedJobCount ?? null,
        completeness: meta.completeness ?? 'UNKNOWN',
        paginationSupported: meta.paginationSupported ?? true,
        mappingConfig: (config.mappingConfig as any) || {},
        sampleJobs: []
      };

      const sync = await this.syncDiscoveredSource(config.id, discovery);
      return { success: true, sync };
    } catch (err: any) {
      await prisma.jobSourceConfiguration.update({
        where: { id: configId },
        data: {
          lastSyncAt: new Date(),
          lastSyncError: err.message,
          healthStatus: SourceHealth.FAILING
        }
      });

      if (config.companySourceId) {
        await CompanyRepository.updateSourceHealth(config.companySourceId, false, err.message);
      }

      return {
        success: false,
        sync: { created: 0, updated: 0, skipped: 0, failed: 1 },
        error: err.message
      };
    }
  }
}
