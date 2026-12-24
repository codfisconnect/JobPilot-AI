import { prisma } from '../database/prisma.js';
import { Job, JobStatus, EmployerJobStatus, RemoteType, EmploymentType, Prisma } from '@prisma/client';
import { NormalizedJobData } from '../services/jobNormalization.service.js';
import { logger } from '../utils/logger.js';
import { withApplicationType } from '../utils/applicationType.js';
import { env } from '../config/env.js';

export interface JobSuggestionItem {
  label: string;
  value: string;
  category: 'SKILL' | 'TECHNOLOGY' | 'ROLE' | 'LOCATION' | 'COMPANY';
  id?: string;
  metadata?: any;
}

export interface JobFilterParams {
  query?: string;
  q?: string;
  title?: string;
  companyId?: string;
  companyName?: string;
  skill?: string;
  skills?: string[];
  roles?: string[];
  locations?: string[];
  companies?: string[];
  technologies?: string[];
  location?: string;
  country?: string;
  city?: string;
  remoteType?: RemoteType;
  employmentType?: EmploymentType;
  experienceMin?: number;
  experienceMax?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  postedAfter?: Date;
  postedBefore?: Date;
  sourceType?: string;
  status?: JobStatus;
  sortBy?: 'latest' | 'oldest' | 'salary' | 'relevance' | 'company' | 'location';
  page?: number;
  pageSize?: number;
  lightweight?: boolean;
}

/**
 * Candidate-visible jobs: ACTIVE and not an unpublished employer job.
 * Ingested jobs have organizationJobStatus=null; employer jobs are visible
 * only when PUBLISHED (DRAFT/PAUSED/CLOSED must never leak to candidates,
 * including legacy rows created ACTIVE while still DRAFT).
 */
export const candidateVisibleJobWhere: Prisma.JobWhereInput = {
  status: JobStatus.ACTIVE,
  OR: [
    { organizationJobStatus: null },
    { organizationJobStatus: EmployerJobStatus.PUBLISHED }
  ]
};

export function isCandidateVisibleJob(job: { status: JobStatus; organizationJobStatus?: EmployerJobStatus | null }): boolean {
  return job.status === JobStatus.ACTIVE &&
    (job.organizationJobStatus == null || job.organizationJobStatus === EmployerJobStatus.PUBLISHED);
}

/** Pure predicate (unit-testable): only ingested jobs from the given source expire. */
export function shouldExpireForSource(
  job: { status: JobStatus; createdVia?: string | null; jobSourceId?: string | null },
  jobSourceId: string
): boolean {
  return job.status === JobStatus.ACTIVE && job.createdVia === 'INGESTED' && job.jobSourceId === jobSourceId;
}

/** Pure predicate: stale expiry applies only to ingested jobs, never employer/staff postings. */
export function isStaleIngestedJob(
  job: { status: JobStatus; createdVia?: string | null; lastSeenAt: Date },
  cutoff: Date
): boolean {
  return job.status === JobStatus.ACTIVE && job.createdVia === 'INGESTED' && job.lastSeenAt < cutoff;
}

/** Slim list select: never ship full description/arrays/screening/contentHash in lists. */
export const jobListSelect = {
  id: true, companyId: true, title: true, location: true, country: true, city: true,
  stateProvince: true, remoteType: true, employmentType: true,
  salaryMin: true, salaryMax: true, salaryCurrency: true,
  experienceMin: true, experienceMax: true, education: true,
  sourceType: true, sourceName: true, sourceUrl: true, applicationUrl: true, externalJobId: true,
  status: true, organizationId: true, organizationJobStatus: true,
  createdVia: true, postedAt: true, sourcePublishedAt: true,
  firstDiscoveredAt: true, firstSeenAt: true, lastSeenAt: true,
  createdAt: true, updatedAt: true,
  company: { select: { id: true, name: true, officialDomain: true, careersUrl: true, logoUrl: true, industry: true } },
  skills: { select: { skill: { select: { id: true, name: true } } } }
} as const;

export function descriptionExcerpt(description?: string | null, max = 200): string {
  if (!description) return '';
  const clean = description.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

export class JobRepositoryV1 {
  /**
   * Find job by content hash (deduplication check)
   */
  public static async findByContentHash(contentHash: string): Promise<Job | null> {
    return prisma.job.findUnique({
      where: { contentHash },
      include: {
        company: true,
        skills: { include: { skill: true } }
      }
    });
  }

  /**
   * Find job by externalJobId and sourceType
   */
  public static async findByExternalId(sourceType: string, externalJobId: string): Promise<Job | null> {
    return prisma.job.findFirst({
      where: {
        sourceType: sourceType.toUpperCase(),
        externalJobId
      },
      include: {
        company: true,
        skills: { include: { skill: true } }
      }
    });
  }

  /**
   * Upsert job:
   * 1. Check if job with (sourceType, externalJobId) exists -> update freshness & attributes
   * 2. Else check if job with same contentHash exists -> update freshness
   * 3. Else insert new Job with associated JobSkill records
   */
  public static async upsertNormalizedJob(
    companyId: string,
    data: NormalizedJobData,
    jobSourceId?: string | null
  ): Promise<{ job: Job; isNew: boolean }> {
    let existing: Job | null = null;

    if (data.externalJobId) {
      existing = await prisma.job.findFirst({
        where: {
          sourceType: data.sourceType,
          externalJobId: data.externalJobId
        }
      });
    }

    if (!existing) {
      existing = await prisma.job.findUnique({
        where: { contentHash: data.contentHash }
      });
    }

    if (existing) {
      // Update freshness timestamps and sync mutable fields without overwriting verified publication dates or firstDiscoveredAt
      const updateData: any = {
        lastSeenAt: new Date(),
        lastCheckedAt: new Date(),
        status: JobStatus.ACTIVE,
        applicationUrl: data.applicationUrl || existing.applicationUrl,
        sourceUrl: data.sourceUrl || existing.sourceUrl,
        title: data.title,
        description: data.description,
        location: data.location || existing.location,
        country: data.country || existing.country,
        city: data.city || existing.city,
        stateProvince: data.stateProvince || existing.stateProvince,
        remoteType: data.remoteType,
        employmentType: data.employmentType,
        salaryMin: data.salaryMin !== undefined ? data.salaryMin : existing.salaryMin,
        salaryMax: data.salaryMax !== undefined ? data.salaryMax : existing.salaryMax,
        salaryCurrency: data.salaryCurrency || existing.salaryCurrency,
        experienceMin: data.experienceMin !== undefined ? data.experienceMin : existing.experienceMin,
        experienceMax: data.experienceMax !== undefined ? data.experienceMax : existing.experienceMax,
        // Link to the ingesting source when known; never unlink on a
        // source-less re-ingest, and never steal employer/staff jobs.
        ...(jobSourceId && (existing as any).createdVia === 'INGESTED' ? { jobSourceId } : {})
      };

      // Only update sourcePublishedAt if existing had no date and new verified date is found
      if ((existing as any).sourcePublishedAt === null && data.sourcePublishedAt) {
        updateData.sourcePublishedAt = data.sourcePublishedAt;
        updateData.postedAt = data.sourcePublishedAt;
        updateData.sourceDateField = data.sourceDateField;
        updateData.sourceDatePrecision = data.sourceDatePrecision;
        updateData.sourceTimezone = data.sourceTimezone;
        updateData.dateSourceType = data.dateSourceType;
        updateData.rawPostingDate = data.rawPostingDate;
      }

      const updated = await prisma.job.update({
        where: { id: existing.id },
        data: updateData
      });
      return { job: updated, isNew: false };
    }

    // Create new Job: DO NOT fabricate postedAt or substitute new Date()!
    const effectivePublishedAt = data.sourcePublishedAt || (data.postedAt ? new Date(data.postedAt) : null);
    const effectiveDiscoveredAt = data.firstDiscoveredAt || new Date();

    const created = await prisma.job.create({
      data: {
        companyId,
        externalJobId: data.externalJobId,
        sourceType: data.sourceType,
        sourceName: data.sourceName,
        sourceUrl: data.sourceUrl,
        applicationUrl: data.applicationUrl,
        title: data.title,
        description: data.description,
        responsibilities: data.responsibilities,
        requirements: data.requirements,
        preferredQualifications: data.preferredQualifications,
        location: data.location,
        country: data.country,
        city: data.city,
        stateProvince: data.stateProvince,
        remoteType: data.remoteType,
        employmentType: data.employmentType,
        salaryMin: data.salaryMin,
        salaryMax: data.salaryMax,
        salaryCurrency: data.salaryCurrency,
        experienceMin: data.experienceMin,
        experienceMax: data.experienceMax,
        education: data.education,
        postedAt: effectivePublishedAt,
        sourcePublishedAt: effectivePublishedAt,
        firstDiscoveredAt: effectiveDiscoveredAt,
        sourceDateField: data.sourceDateField || null,
        sourceDatePrecision: data.sourceDatePrecision || (effectivePublishedAt ? 'EXACT_TIMESTAMP' : 'UNAVAILABLE'),
        sourceTimezone: data.sourceTimezone || null,
        dateSourceType: data.dateSourceType || 'ATS_API',
        rawPostingDate: data.rawPostingDate || null,
        firstSeenAt: effectiveDiscoveredAt,
        lastSeenAt: effectiveDiscoveredAt,
        lastCheckedAt: new Date(),
        contentHash: data.contentHash,
        status: JobStatus.ACTIVE,
        // Cast: generated client may lag schema in offline sandboxes; CI regenerates.
        ...({ jobSourceId: jobSourceId || null } as any)
      }
    });

    // Link skills
    if (data.skills && data.skills.length > 0) {
      for (const skillItem of data.skills) {
        try {
          const canonicalSkill = await prisma.skill.upsert({
            where: { name: skillItem.name },
            create: { name: skillItem.name, category: 'TECHNICAL' },
            update: {}
          });

          await prisma.jobSkill.upsert({
            where: {
              jobId_skillId: {
                jobId: created.id,
                skillId: canonicalSkill.id
              }
            },
            create: {
              jobId: created.id,
              skillId: canonicalSkill.id,
              skillType: skillItem.type
            },
            update: {
              skillType: skillItem.type
            }
          });
        } catch {
          // Ignore individual skill conflict during concurrent insertion
        }
      }
    }

    // Trigger asynchronous job alert relevance evaluation for genuinely new job
    import('../services/jobAlert.service.js')
      .then(({ JobAlertService }) => JobAlertService.evaluateAndEnqueue(created))
      .catch(err => {
        logger.warn(`[JobRepository] Background job alert evaluation skipped: ${err.message}`);
      });

    return { job: created, isNew: true };
  }

  /**
   * Find job by ID with full details (excluding sensitive internals)
   */
  public static async findById(id: string) {
    return prisma.job.findUnique({
      where: { id },
      include: {
        company: {
          select: {
            id: true,
            name: true,
            officialDomain: true,
            careersUrl: true,
            industry: true,
            country: true,
            description: true,
            logoUrl: true
          }
        },
        skills: {
          include: {
            skill: {
              select: {
                id: true,
                name: true,
                category: true
              }
            }
          }
        }
      }
    });
  }

  /**
   * Search and filter jobs using PostgreSQL indexes and pagination
   */
  /**
   * Fast autocomplete suggestions across Skills, Roles, Locations, and Companies
   */
  public static async getSuggestions(query: string, categories?: string[]): Promise<JobSuggestionItem[]> {
    const q = query.trim();
    if (!q || q.length < 2) return [];

    const cats = categories && categories.length > 0 ? categories.map(c => c.toUpperCase()) : ['SKILL', 'TECHNOLOGY', 'ROLE', 'LOCATION', 'COMPANY'];
    const results: JobSuggestionItem[] = [];
    const seenValues = new Set<string>();
    const promises: Promise<void>[] = [];

    // 1. SKILLS & TECHNOLOGIES
    if (cats.includes('SKILL') || cats.includes('TECHNOLOGY')) {
      promises.push(
        prisma.skill.findMany({
          where: { name: { contains: q, mode: 'insensitive' } },
          select: { id: true, name: true, category: true },
          take: 8
        }).then(skills => {
          for (const s of skills) {
            const key = `skill:${s.name.toLowerCase()}`;
            if (!seenValues.has(key)) {
              seenValues.add(key);
              const isTech = s.category === 'TOOL';
              results.push({
                label: s.name,
                value: s.name,
                category: isTech ? 'TECHNOLOGY' : 'SKILL',
                id: s.id
              });
            }
          }
        }).catch(() => {})
      );
    }

    // 2. ROLES / TITLES
    if (cats.includes('ROLE')) {
      promises.push(
        prisma.job.findMany({
          where: {
            title: { contains: q, mode: 'insensitive' },
            ...candidateVisibleJobWhere
          },
          select: { title: true },
          distinct: ['title'],
          take: 6
        }).then(jobs => {
          for (const j of jobs) {
            const key = `role:${j.title.toLowerCase()}`;
            if (!seenValues.has(key)) {
              seenValues.add(key);
              results.push({
                label: j.title,
                value: j.title,
                category: 'ROLE'
              });
            }
          }
        }).catch(() => {})
      );
    }

    // 3. LOCATIONS
    if (cats.includes('LOCATION')) {
      promises.push(
        prisma.job.findMany({
          where: {
            OR: [
              { location: { contains: q, mode: 'insensitive' } },
              { city: { contains: q, mode: 'insensitive' } }
            ],
            ...candidateVisibleJobWhere
          },
          select: { location: true, city: true },
          distinct: ['location'],
          take: 6
        }).then(jobs => {
          for (const j of jobs) {
            const loc = j.location?.trim() || j.city?.trim();
            if (loc) {
              const key = `loc:${loc.toLowerCase()}`;
              if (!seenValues.has(key)) {
                seenValues.add(key);
                results.push({
                  label: loc,
                  value: loc,
                  category: 'LOCATION'
                });
              }
            }
          }
        }).catch(() => {})
      );
    }

    // 4. COMPANIES
    if (cats.includes('COMPANY')) {
      promises.push(
        prisma.company.findMany({
          where: { name: { contains: q, mode: 'insensitive' } },
          select: { id: true, name: true },
          take: 5
        }).then(companies => {
          for (const c of companies) {
            const key = `comp:${c.name.toLowerCase()}`;
            if (!seenValues.has(key)) {
              seenValues.add(key);
              results.push({
                label: c.name,
                value: c.name,
                category: 'COMPANY',
                id: c.id
              });
            }
          }
        }).catch(() => {})
      );
    }

    await Promise.all(promises);
    return results.slice(0, 15);
  }

  public static async searchJobs(params: JobFilterParams) {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize || 20));
    const skip = (page - 1) * pageSize;

    // Candidate search is always restricted to candidate-visible jobs;
    // params.status cannot widen it to drafts/paused/closed/expired.
    const where: Prisma.JobWhereInput = { ...candidateVisibleJobWhere };

    const andConditions: Prisma.JobWhereInput[] = [];

    // Structured Skills/Technologies filter (OR within same category)
    const allSkills = [...(params.skills || []), ...(params.technologies || [])].filter(Boolean);
    if (allSkills.length > 0) {
      andConditions.push({
        OR: allSkills.map(sk => ({
          OR: [
            { skills: { some: { skill: { name: { contains: sk.trim(), mode: 'insensitive' } } } } },
            { title: { contains: sk.trim(), mode: 'insensitive' } }
          ]
        }))
      });
    }

    // Structured Roles filter (OR within same category)
    if (params.roles && params.roles.length > 0) {
      andConditions.push({
        OR: params.roles.map(r => ({
          title: { contains: r.trim(), mode: 'insensitive' }
        }))
      });
    }

    // Structured Locations filter (OR within same category)
    if (params.locations && params.locations.length > 0) {
      andConditions.push({
        OR: params.locations.map(loc => ({
          OR: [
            { location: { contains: loc.trim(), mode: 'insensitive' } },
            { city: { contains: loc.trim(), mode: 'insensitive' } },
            { stateProvince: { contains: loc.trim(), mode: 'insensitive' } },
            { country: { contains: loc.trim(), mode: 'insensitive' } }
          ]
        }))
      });
    }

    // Structured Companies filter (OR within same category)
    if (params.companies && params.companies.length > 0) {
      andConditions.push({
        OR: params.companies.map(c => ({
          company: { name: { contains: c.trim(), mode: 'insensitive' } }
        }))
      });
    }

    // Free text search fallback (OR across fields)
    const freeText = (params.q || params.query)?.trim();
    if (freeText) {
      andConditions.push({
        OR: [
          // P2: no description ILIKE scan by default (seq-scan on multi-KB
          // text); title/company/skills/location are trigram-indexed.
          { title: { contains: freeText, mode: 'insensitive' } },
          { location: { contains: freeText, mode: 'insensitive' } },
          { company: { name: { contains: freeText, mode: 'insensitive' } } },
          { skills: { some: { skill: { name: { contains: freeText, mode: 'insensitive' } } } } }
        ]
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    if (params.title) {
      where.title = { contains: params.title.trim(), mode: 'insensitive' };
    }

    if (params.companyId) {
      where.companyId = params.companyId;
    }

    if (params.companyName) {
      where.company = { name: { contains: params.companyName.trim(), mode: 'insensitive' } };
    }

    if (params.country) {
      where.country = { contains: params.country.trim(), mode: 'insensitive' };
    }

    if (params.city) {
      where.city = { contains: params.city.trim(), mode: 'insensitive' };
    }

    if (params.location) {
      where.location = { contains: params.location.trim(), mode: 'insensitive' };
    }

    if (params.remoteType) {
      where.remoteType = params.remoteType;
    }

    if (params.employmentType) {
      where.employmentType = params.employmentType;
    }

    if (params.sourceType) {
      where.sourceType = params.sourceType.toUpperCase();
    }

    if (params.salaryCurrency) {
      where.salaryCurrency = params.salaryCurrency.toUpperCase();
    }

    if (params.experienceMin !== undefined) {
      where.experienceMin = { gte: params.experienceMin };
    }

    if (params.experienceMax !== undefined) {
      where.experienceMax = { lte: params.experienceMax };
    }

    if (params.salaryMin !== undefined) {
      where.salaryMin = { gte: params.salaryMin };
    }

    if (params.salaryMax !== undefined) {
      where.salaryMax = { lte: params.salaryMax };
    }

    if (params.postedAfter) {
      where.postedAt = { gte: params.postedAfter };
    }

    if (params.skill) {
      where.skills = {
        some: {
          skill: {
            name: { contains: params.skill.trim(), mode: 'insensitive' }
          }
        }
      };
    }

    // Determine sorting: Default is Authoritative Newest-First
    // Order by sourcePublishedAt / postedAt (newest first, with jobs having verified publication timestamps first),
    // falling back to firstDiscoveredAt, then createdAt and id for deterministic tie-breaking.
    let orderBy: Prisma.JobOrderByWithRelationInput[] = [
      { sourcePublishedAt: { sort: 'desc', nulls: 'last' } },
      { firstDiscoveredAt: 'desc' },
      { postedAt: { sort: 'desc', nulls: 'last' } },
      { createdAt: 'desc' },
      { id: 'desc' }
    ];
    if (params.sortBy === 'oldest') {
      orderBy = [
        { sourcePublishedAt: { sort: 'asc', nulls: 'last' } },
        { firstDiscoveredAt: 'asc' },
        { postedAt: { sort: 'asc', nulls: 'last' } },
        { createdAt: 'asc' },
        { id: 'asc' }
      ];
    } else if (params.sortBy === 'salary') {
      orderBy = [
        { salaryMax: { sort: 'desc', nulls: 'last' } },
        { sourcePublishedAt: { sort: 'desc', nulls: 'last' } },
        { firstDiscoveredAt: 'desc' },
        { id: 'desc' }
      ];
    } else if (params.sortBy === 'company') {
      orderBy = [
        { company: { name: 'asc' } },
        { sourcePublishedAt: { sort: 'desc', nulls: 'last' } },
        { firstDiscoveredAt: 'desc' },
        { id: 'desc' }
      ];
    } else if (params.sortBy === 'location') {
      orderBy = [
        { location: { sort: 'asc', nulls: 'last' } },
        { sourcePublishedAt: { sort: 'desc', nulls: 'last' } },
        { firstDiscoveredAt: 'desc' },
        { id: 'desc' }
      ];
    }

    const [total, rawItems] = await Promise.all([
      prisma.job.count({ where }),
      prisma.job.findMany({
        where,
        skip,
        take: pageSize,
        orderBy,
        // Slim list payload by default (detail endpoint returns full text).
        // description is selected only to build a short excerpt, then stripped.
        select: { ...jobListSelect, description: true }
      })
    ]);

    const items = rawItems.map((j: any) => {
      const { description, ...rest } = j as any;
      const excerpt = descriptionExcerpt(description);
      return withApplicationType({
        ...rest,
        description: excerpt,
        descriptionExcerpt: excerpt,
        responsibilities: [],
        requirements: [],
        preferredQualifications: [],
        screeningQuestions: []
      });
    });

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize)
      }
    };
  }

  /**
   * Mark jobs as EXPIRED if not seen within the grace period (e.g. 14 days)
   */
  public static async expireStaleJobs(thresholdDays: number = env.JOB_EXPIRY_GRACE_DAYS): Promise<number> {
    const cutoffDate = new Date(Date.now() - thresholdDays * 24 * 60 * 60 * 1000);
    const result = await prisma.job.updateMany({
      where: {
        status: JobStatus.ACTIVE,
        // Only ingested jobs go stale; employer/staff postings never expire here.
        createdVia: 'INGESTED',
        lastSeenAt: { lt: cutoffDate }
      },
      data: {
        status: JobStatus.EXPIRED
      }
    });
    return result.count;
  }

  /** Expire exactly the ingested jobs linked to a source (disable/delete). */
  public static async expireJobsForSource(jobSourceId: string): Promise<number> {
    const result = await (prisma.job as any).updateMany({
      where: { status: JobStatus.ACTIVE, createdVia: 'INGESTED', jobSourceId },
      data: { status: JobStatus.EXPIRED }
    });
    return result.count;
  }

  /**
   * Reconciles missing jobs specifically for a company and sourceType.
   * NEVER expires jobs from other companies or sources.
   * Expire only if lastSeenAt is older than thresholdDays.
   */
  public static async reconcileSourceJobs(
    companyId: string,
    sourceType: string,
    seenJobIds: string[],
    thresholdDays = 14
  ): Promise<{ activeCount: number; expiredCount: number }> {
    // 1. Find all ACTIVE jobs belonging to this company and sourceType
    const activeJobs = await prisma.job.findMany({
      where: {
        companyId,
        sourceType: sourceType.toUpperCase(),
        status: JobStatus.ACTIVE
      },
      select: {
        id: true,
        externalJobId: true,
        lastSeenAt: true
      }
    });

    const seenSet = new Set(seenJobIds);
    const cutoffDate = new Date(Date.now() - thresholdDays * 24 * 60 * 60 * 1000);
    let expiredCount = 0;

    for (const job of activeJobs) {
      const isSeen = seenSet.has(job.id);
      if (!isSeen) {
        // Missing from current sync! Update lastCheckedAt
        await prisma.job.update({
          where: { id: job.id },
          data: { lastCheckedAt: new Date() }
        });

        // If lastSeenAt exceeds stale threshold, mark EXPIRED
        if (job.lastSeenAt < cutoffDate) {
          await prisma.job.update({
            where: { id: job.id },
            data: { status: JobStatus.EXPIRED }
          });
          expiredCount++;
        }
      }
    }

    const currentActiveCount = await prisma.job.count({
      where: {
        companyId,
        sourceType: sourceType.toUpperCase(),
        status: JobStatus.ACTIVE
      }
    });

    return { activeCount: currentActiveCount, expiredCount };
  }
}
