import { prisma } from '../database/prisma.js';
import { Company, CompanySource, SourceHealth } from '@prisma/client';
import { isSharedAtsDomain } from '../universalDiscovery/companyName.js';

export interface CreateCompanyInput {
  name: string;
  officialDomain?: string;
  careersUrl?: string;
  industry?: string;
  country?: string;
  description?: string;
  logoUrl?: string;
  atsProvider?: string;
  atsIdentifier?: string;
  sourceType?: string;
}

export interface RegisterSourceInput {
  companyId: string;
  sourceType: string;
  sourceName: string;
  sourceUrl: string;
  externalIdentifier?: string;
}

export class CompanyRepository {
  /**
   * Find company by official domain (canonical resolution)
   */
  public static async findByDomain(domain: string): Promise<Company | null> {
    if (!domain) return null;
    return prisma.company.findUnique({
      where: { officialDomain: domain.toLowerCase() }
    });
  }

  /**
   * Find company by name (case insensitive)
   */
  public static async findByName(name: string): Promise<Company | null> {
    if (!name) return null;
    return prisma.company.findFirst({
      where: {
        name: {
          equals: name.trim(),
          mode: 'insensitive'
        }
      }
    });
  }

  /**
   * Resolve company: match by domain first, then exact canonical name, or create if non-existent
   */
  public static async resolveOrCreate(input: CreateCompanyInput): Promise<Company> {
    // Shared ATS domains (smartrecruiters.com, myworkdayjobs.com, ...)
    // are NOT company identity: matching on them reused the first
    // tenant's company for every later tenant (Aspire -> Freshworks).
    const identityDomain =
      input.officialDomain && !isSharedAtsDomain(input.officialDomain)
        ? input.officialDomain
        : undefined;
    if (identityDomain) {
      const byDomain = await this.findByDomain(identityDomain);
      // Only reuse when names are compatible; a domain match with a
      // clearly different name is a different employer, not a rename.
      if (byDomain && namesCompatible(byDomain.name, input.name)) return byDomain;
      if (byDomain && !namesCompatible(byDomain.name, input.name)) {
        return prisma.company.create({
          data: {
            name: input.name.trim(),
            // officialDomain is unique; leave it null rather than steal
            // another company's domain or crash on the constraint.
            officialDomain: undefined,
            careersUrl: input.careersUrl,
            industry: input.industry,
            country: input.country,
            description: input.description,
            logoUrl: input.logoUrl,
            atsProvider: input.atsProvider,
            atsIdentifier: input.atsIdentifier,
            sourceType: input.sourceType || 'EXTERNAL',
            lastVerifiedAt: new Date()
          }
        });
      }
    }
    input = { ...input, officialDomain: identityDomain };

    const byName = await this.findByName(input.name);
    if (byName) {
      // If the found company has an official domain, and input has a DIFFERENT official domain,
      // they are distinct companies (e.g. Acme Corp UK vs Acme Corp US). Do NOT merge!
      if (byName.officialDomain && input.officialDomain && byName.officialDomain.toLowerCase() !== input.officialDomain.toLowerCase()) {
        // Fall through to create distinct record
      } else {
        // If found by name and neither contradicts the domain, attach domain if previously missing
        if (input.officialDomain && !byName.officialDomain) {
          return prisma.company.update({
            where: { id: byName.id },
            data: { officialDomain: input.officialDomain.toLowerCase() }
          });
        }
        return byName;
      }
    }

    return prisma.company.create({
      data: {
        name: input.name.trim(),
        officialDomain: input.officialDomain?.toLowerCase(),
        careersUrl: input.careersUrl,
        industry: input.industry,
        country: input.country,
        description: input.description,
        logoUrl: input.logoUrl,
        atsProvider: input.atsProvider,
        atsIdentifier: input.atsIdentifier,
        sourceType: input.sourceType || 'EXTERNAL',
        lastVerifiedAt: new Date()
      }
    });
  }

  /**
   * Find or register a source for a company
   */
  public static async registerSource(input: RegisterSourceInput): Promise<CompanySource> {
    const existing = await prisma.companySource.findFirst({
      where: {
        companyId: input.companyId,
        sourceType: input.sourceType.toUpperCase(),
        externalIdentifier: input.externalIdentifier || null
      }
    });

    if (existing) {
      return prisma.companySource.update({
        where: { id: existing.id },
        data: {
          sourceUrl: input.sourceUrl,
          sourceName: input.sourceName,
          lastCheckedAt: new Date()
        }
      });
    }

    return prisma.companySource.create({
      data: {
        companyId: input.companyId,
        sourceType: input.sourceType.toUpperCase(),
        sourceName: input.sourceName,
        sourceUrl: input.sourceUrl,
        externalIdentifier: input.externalIdentifier || null,
        healthStatus: SourceHealth.HEALTHY,
        lastCheckedAt: new Date()
      }
    });
  }

  /**
   * Update source sync outcome (health tracking)
   */
  public static async updateSourceHealth(
    sourceId: string,
    success: boolean,
    error?: string
  ): Promise<CompanySource> {
    const source = await prisma.companySource.findUnique({ where: { id: sourceId } });
    if (!source) throw new Error(`Company source not found: ${sourceId}`);

    if (success) {
      return prisma.companySource.update({
        where: { id: sourceId },
        data: {
          lastCheckedAt: new Date(),
          lastSuccessfulSyncAt: new Date(),
          failureCount: 0,
          healthStatus: SourceHealth.HEALTHY
        }
      });
    } else {
      const newFailureCount = source.failureCount + 1;
      let healthStatus: SourceHealth = SourceHealth.DEGRADED;
      if (newFailureCount >= 3) {
        healthStatus = SourceHealth.FAILING;
      }

      return prisma.companySource.update({
        where: { id: sourceId },
        data: {
          lastCheckedAt: new Date(),
          lastFailureAt: new Date(),
          failureCount: newFailureCount,
          healthStatus
        }
      });
    }
  }

  public static async getCompanyWithSources(id: string) {
    // Public endpoint: never leak ingestion source rows/config internals.
    return prisma.company.findUnique({
      where: { id },
      select: {
        id: true, name: true, officialDomain: true, careersUrl: true,
        industry: true, country: true, description: true, logoUrl: true,
        _count: {
          select: {
            jobs: {
              where: {
                status: 'ACTIVE',
                OR: [{ organizationJobStatus: null }, { organizationJobStatus: 'PUBLISHED' }]
              }
            }
          }
        }
      }
    });
  }

  public static async getAllCompanies(limit = 100) {
    const { items } = await this.searchCompanies({ page: 1, pageSize: Math.max(1, Math.min(100, limit || 100)) });
    return items;
  }

  /** Candidate companies surface: bounded, searchable, paginated, active-job counts. */
  public static async searchCompanies(params: {
    q?: string; page?: number; pageSize?: number; hasJobs?: boolean; sort?: string;
  } = {}) {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize || 24));
    const q = params.q?.trim().slice(0, 100);
    const candidateVisible = {
      status: 'ACTIVE' as const,
      OR: [{ organizationJobStatus: null }, { organizationJobStatus: 'PUBLISHED' as const }]
    };
    const where: any = { status: 'ACTIVE' };
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { industry: { contains: q, mode: 'insensitive' } },
        { country: { contains: q, mode: 'insensitive' } },
        { officialDomain: { contains: q, mode: 'insensitive' } }
      ];
    }
    if (params.hasJobs) where.jobs = { some: candidateVisible };
    const select = {
      id: true, name: true, officialDomain: true, careersUrl: true,
      industry: true, country: true, description: true, logoUrl: true,
      _count: { select: { jobs: { where: candidateVisible } } }
    } as const;
    const [total, items] = await Promise.all([
      prisma.company.count({ where }),
      prisma.company.findMany({
        where, select,
        skip: (page - 1) * pageSize, take: pageSize,
        orderBy: params.sort === 'jobs'
          ? [{ jobs: { _count: 'desc' } }, { name: 'asc' }]
          : [{ name: 'asc' }]
      })
    ]);
    return {
      items: items.map((c: any) => ({ ...c, activeJobCount: c._count.jobs })),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) }
    };
  }
}

/** Loose name compatibility: shared significant token or one contains the other. */
export function namesCompatible(a: string, b: string): boolean {
  const norm = (v: string) =>
    v.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return true;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const stop = new Set(['the', 'and', 'of', 'india', 'global', 'group', 'technologies', 'technology', 'solutions', 'systems', 'services', 'international', 'careers']);
  const ta = new Set(na.split(' ').filter(t => t.length > 2 && !stop.has(t)));
  const tb = new Set(nb.split(' ').filter(t => t.length > 2 && !stop.has(t)));
  for (const t of ta) if (tb.has(t)) return true;
  return false;
}
