/**
 * Company naming + identity for ATS discovery.
 *
 * Two batch-1 bugs motivated this module:
 *  1. Shared ATS domains (smartrecruiters.com, myworkdayjobs.com,
 *     oraclecloud.com, ...) were used as the company "officialDomain",
 *     so CompanyRepository.resolveOrCreate matched the FIRST company
 *     created on that ATS and reused it for every later tenant
 *     (Aspire Systems connected as "Freshworks", Radisson as "SWIGGY").
 *     Identity must be tenant-qualified, never the shared ATS domain.
 *  2. Names were taken raw from page titles / host labels, producing
 *     "Temenos3", "Ihcltata", "Jiostar", "Search Jobs | Marriott
 *     International Careers", "India" (Accor), "EXL Talent
 *     Acquisition Team". Names now derive from the ATS slug/tenant
 *     with prettifying, and title-derived names are cleaned and
 *     rejected when generic.
 */

// Host suffixes shared by many unrelated employers. A company identity
// domain must include the tenant slug, e.g. aspiresystems1.smartrecruiters.com.
export const SHARED_ATS_DOMAIN_SUFFIXES = [
  'smartrecruiters.com',
  'myworkdayjobs.com',
  'myworkdaysite.com',
  'oraclecloud.com',
  'successfactors.com',
  'successfactors.eu',
  'sapsf.com',
  'icims.com',
  'phenompeople.com',
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'ripplehire.com',
  'jobvite.com',
  'taleo.net',
  'avature.net',
  'workable.com',
  'breezy.hr',
  'recruitee.com',
  'teamtailor.com',
  'bamboohr.com',
  'zohorecruit.com',
  'zohorecruit.in',
  'zohorecruit.eu',
  'keka.com',
  'csod.com',
  'turbohire.co',
  'peoplestrong.com'
];

export function isSharedAtsDomain(domain?: string | null): boolean {
  if (!domain) return false;
  const host = domain.toLowerCase().replace(/^www\./, '');
  return SHARED_ATS_DOMAIN_SUFFIXES.some(
    suffix => host === suffix || host.endsWith('.' + suffix)
  );
}

/**
 * Tenant-qualified identity domain for a shared-ATS board, or the host
 * itself for employer-owned domains. Returns undefined when the host is
 * a shared ATS domain and no tenant slug is known (identity unknown —
 * better no domain than another company's domain).
 */
export function identityDomain(host: string, tenantSlug?: string | null): string | undefined {
  const cleanHost = (host || '').toLowerCase().replace(/^www\./, '');
  if (!cleanHost) return undefined;
  if (!isSharedAtsDomain(cleanHost)) return cleanHost;
  const slug = (tenantSlug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!slug) return undefined;
  if (cleanHost.startsWith(slug + '.')) return cleanHost;
  const suffix = SHARED_ATS_DOMAIN_SUFFIXES.find(
    s => cleanHost === s || cleanHost.endsWith('.' + s)
  );
  return suffix ? `${slug}.${suffix}` : cleanHost;
}

// Slug/tenant -> display name for tenants whose slug is not the brand.
const KNOWN_SLUG_NAMES: Record<string, string> = {
  wf: 'Wells Fargo',
  wellsfargojobs: 'Wells Fargo',
  cat: 'Caterpillar',
  caterpillar: 'Caterpillar',
  alliancewd: 'Renault Group',
  renaultgroupcareers: 'Renault Group',
  flextronics: 'Flex',
  flex: 'Flex',
  temenos3: 'Temenos',
  temenos: 'Temenos',
  ihcltata: 'IHCL',
  ihcl: 'IHCL',
  jiostar: 'JioStar',
  aspiresystems1: 'Aspire Systems',
  aspiresystems: 'Aspire Systems',
  rhg: 'Radisson Hotel Group',
  swiggy: 'Swiggy',
  freshworks: 'Freshworks',
  hcltech: 'HCLTech',
  dpworld: 'DP World',
  kuehnenagel: 'Kuehne+Nagel',
  'kuehne-nagel': 'Kuehne+Nagel',
  cmacgm: 'CMA CGM',
  'cma-cgm': 'CMA CGM',
  exl: 'EXL',
  bny: 'BNY',
  marriott: 'Marriott',
  accor: 'Accor',
  firstsource: 'Firstsource',
  prodapt: 'Prodapt',
  wipro: 'Wipro',
  vestas: 'Vestas',
  unilever: 'Unilever',
  pfizer: 'Pfizer',
  astrazeneca: 'AstraZeneca',
  kone: 'KONE',
  shell: 'Shell',
  genpact: 'Genpact',
  maersk: 'Maersk',
  dhl: 'DHL',
  ihcltatahotels: 'IHCL',
  cnx: 'Concentrix',
  concentrix: 'Concentrix',
  apollotyres: 'Apollo Tyres',
  saintgobain: 'Saint-Gobain',
  surveysparrow: 'SurveySparrow',
  agilisium: 'Agilisium',
  yubi: 'Yubi'
};

const ACRONYMS = new Set([
  'ihcl', 'exl', 'bny', 'dhl', 'cma', 'cgm', 'hcl', 'tcs', 'it', 'ai',
  'hr', 'us', 'uk', 'uae', 'kone', 'sap', 'ibm', 'hp', 'ge', 'lg'
]);

/** Prettify an ATS slug/tenant/host label into a display company name. */
export function prettifySlug(rawSlug?: string | null): string {
  if (!rawSlug) return '';
  const raw = String(rawSlug).trim();
  const key = raw.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (KNOWN_SLUG_NAMES[key]) return KNOWN_SLUG_NAMES[key];
  const noDigits = key.replace(/\d+$/, '');
  if (KNOWN_SLUG_NAMES[noDigits]) return KNOWN_SLUG_NAMES[noDigits];

  // Split camelCase (AspireSystems -> Aspire Systems, JioStar stays via map),
  // then separators, then strip trailing digits from each token (temenos3).
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = spaced
    .split(' ')
    .map(w => w.replace(/\d+$/, ''))
    .filter(Boolean)
    .filter(w => !/^(careers?|jobs?|external|portal|site)$/i.test(w));
  if (words.length === 0) return '';
  return words
    .map(w => {
      const lower = w.toLowerCase();
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      // Preserve intentional internal caps (HCLTech, JioStar) when present.
      if (/[A-Z]/.test(w.slice(1))) return w;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

const GENERIC_NAME_PARTS = new Set([
  'careers', 'career', 'jobs', 'job', 'job search', 'search jobs',
  'search', 'home', 'openings', 'positions', 'join us', 'work with us',
  'career opportunities', 'opportunities', 'india', 'global', 'en',
  'talent acquisition', 'talent acquisition team', 'recruitment',
  'human resources', 'welcome', 'apply', 'external', 'portal'
]);

/**
 * Clean a title/OG-derived company candidate. Returns '' when the
 * candidate is generic (a country, "Search Jobs", a slogan) so callers
 * fall back to the slug-derived name instead of storing junk.
 */
export function cleanCompanyTitle(raw?: string | null): string {
  if (!raw) return '';
  let clean = String(raw).replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const atMatch = clean.match(/(?:careers|jobs|working|openings)\s+at\s+([^|\-—:]+)/i);
  if (atMatch?.[1]?.trim()) clean = atMatch[1].trim();

  const parts = clean.split(/[|—]/).map(p => p.trim()).filter(Boolean);
  for (const part of parts) {
    let candidate = part
      .replace(/^(search\s+)?(jobs?|careers?|openings?)\s*[-:]\s*/i, '')
      .replace(/\s*[-:]\s*(search\s+)?(jobs?|careers?|openings?)$/i, '')
      .replace(/\s+(international\s+)?(careers?|jobs?)$/i, '')
      .replace(/\s+talent acquisition( team)?$/i, '')
      .replace(/\s+(jobs?|careers?)\s+in\s+[a-z ]+$/i, '')
      .replace(/\s+careers?$/i, '')
      .trim();
    const lower = candidate.toLowerCase();
    if (!candidate || candidate.length < 2 || candidate.length > 60) continue;
    if (GENERIC_NAME_PARTS.has(lower)) continue;
    if (/^(jobs?|careers?)\b/i.test(candidate)) continue;
    const known = KNOWN_SLUG_NAMES[lower.replace(/[^a-z0-9-]/g, '')];
    return known || candidate;
  }
  return '';
}

/** Best company name: cleaned title if usable, else prettified slug. */
export function resolveCompanyName(input: {
  title?: string | null;
  slug?: string | null;
  fallback?: string;
}): string {
  const fromTitle = cleanCompanyTitle(input.title);
  const fromSlug = prettifySlug(input.slug);
  // A slug we know exactly beats a title that merely contains it
  // ("Marriott International" -> Marriott is fine either way, but
  // "EXL Talent Acquisition Team" must become EXL).
  if (fromSlug && input.slug && KNOWN_SLUG_NAMES[input.slug.toLowerCase().replace(/[^a-z0-9-]/g, '')]) {
    return fromSlug;
  }
  return fromTitle || fromSlug || input.fallback || 'Company';
}
