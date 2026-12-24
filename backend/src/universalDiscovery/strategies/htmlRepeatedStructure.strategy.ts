import { IJobSourceStrategy, StrategyContext, StrategyExecutionResult } from '../strategy.interface.js';
import { HtmlJobDiscoveryService } from '../../services/htmlJobDiscovery.service.js';
import { CompletenessEstimatorService } from '../completenessEstimator.service.js';
import { DiscoveredJobRaw } from '../types.js';
import { logger } from '../../utils/logger.js';
import { JobSourceDiscoveryService } from '../../services/jobSourceDiscovery.service.js';
import { safeFetchUrl } from '../../utils/safeFetch.js';
import { nextPageUrl } from '../adapters/adapterUtils.js';


export class HtmlRepeatedStructureStrategy implements IJobSourceStrategy {
  public readonly name = 'HTML_REPEATED_STRUCTURE_STRATEGY';
  public readonly priority = 40;

  public canHandle(context: StrategyContext): boolean {
    return Boolean(context.initialHtml);
  }

  public async execute(context: StrategyContext): Promise<StrategyExecutionResult> {
    const { normalizedUrl, initialHtml } = context;
    if (!initialHtml) return { matched: false } as any;

    try {
      const htmlResult = await HtmlJobDiscoveryService.extractJobsFromHtml(normalizedUrl.normalizedUrl, initialHtml);
      if (htmlResult && htmlResult.jobs.length > 0) {
        const { companyName, domain } = JobSourceDiscoveryService.extractCompanyMetadata(normalizedUrl.normalizedUrl, initialHtml);
        
        const rawJobs: DiscoveredJobRaw[] = htmlResult.jobs.map(j => ({
          externalJobId: j.externalJobId,
          title: j.title,
          department: j.department,
          location: j.location,
          workMode: j.workMode,
          employmentType: j.employmentType,
          experience: j.experience,
          salary: j.salary,
          qualification: j.qualification,
          summary: j.summary,
          description: j.description || j.title,
          responsibilities: j.responsibilities,
          requirements: j.requirements,
          skills: j.skills,
          openingCount: j.openingCount,
          applicationUrl: j.applicationUrl || j.detailUrl,
          postedAt: j.postedAt ? new Date(j.postedAt) : undefined,
          rawPayload: j
        }));

        // Follow ?page=/?pg= pagination while new jobs keep appearing.
        const reportedTotal = CompletenessEstimatorService.extractReportedTotalFromHtml(initialHtml);
        const seenKeys = new Set(rawJobs.map(j => j.applicationUrl || j.externalJobId || j.title));
        const maxPages = Number(process.env.HTML_DISCOVERY_MAX_PAGES) || 10;
        let pagesFetched = 1;
        for (let page = 2; page <= maxPages; page++) {
          if (reportedTotal !== null && rawJobs.length >= reportedTotal) break;
          const url = nextPageUrl(normalizedUrl.normalizedUrl, page);
          if (!url) break;
          try {
            const res = await safeFetchUrl(url, { timeoutMs: 20000 });
            if (res.status !== 200 || !res.text) break;
            const pageResult = await HtmlJobDiscoveryService.extractJobsFromHtml(url, res.text);
            const fresh = (pageResult?.jobs || []).filter(
              (j: any) => !seenKeys.has(j.applicationUrl || j.detailUrl || j.externalJobId || j.title)
            );
            if (fresh.length === 0) break;
            pagesFetched++;
            for (const j of fresh) {
              seenKeys.add(j.applicationUrl || j.detailUrl || j.externalJobId || j.title);
              rawJobs.push({
                externalJobId: j.externalJobId,
                title: j.title,
                department: j.department,
                location: j.location,
                workMode: j.workMode,
                employmentType: j.employmentType,
                experience: j.experience,
                salary: j.salary,
                qualification: j.qualification,
                summary: j.summary,
                description: j.description || j.title,
                responsibilities: j.responsibilities,
                requirements: j.requirements,
                skills: j.skills,
                openingCount: j.openingCount,
                applicationUrl: j.applicationUrl || j.detailUrl,
                postedAt: j.postedAt ? new Date(j.postedAt) : undefined,
                rawPayload: j
              });
            }
          } catch (pageErr: any) {
            logger.warn(`[HtmlRepeatedStructureStrategy] Page ${page} failed: ${pageErr.message}`);
            break;
          }
        }
        if (pagesFetched > 1) {
          logger.info(`[HtmlRepeatedStructureStrategy] Paginated ${pagesFetched} pages -> ${rawJobs.length} jobs`);
        }
        const completeness = CompletenessEstimatorService.evaluate(rawJobs.length, reportedTotal);

        return {
          matched: true,
          strategyName: this.name,
          sourceType: 'HTML',
          jobsEndpoint: normalizedUrl.normalizedUrl,
          httpMethod: 'GET',
          companyName,
          officialDomain: domain,
          jobs: rawJobs,
          expectedJobCount: reportedTotal,
          completeness: completeness.completeness,
          paginationSupported: reportedTotal !== null && reportedTotal > rawJobs.length,
          paginationConfig: { pagesFetched, pagesFailed: 0, lastPageReached: reportedTotal !== null && rawJobs.length >= reportedTotal },
          mappingConfig: {
            titleField: 'title',
            locationField: 'location',
            descriptionField: 'description'
          }
        };
      }
    } catch (err: any) {
      logger.warn(`[HtmlRepeatedStructureStrategy] Error: ${err.message}`);
    }

    return { matched: false } as any;
  }
}
