import { env } from '../config/env.js';

/**
 * Ingestion location filter (Chennai focus).
 *
 * Pilot Mama's candidate base is Chennai. Career boards for companies with a
 * Chennai presence are usually national/global, so unfiltered ingestion
 * floods the site with jobs from other cities/countries. When enabled
 * (default), an ingested job is kept only when its stored location fields
 * show one of:
 *   1. Chennai (incl. Chennai-area localities / industrial estates), or
 *   2. anywhere in Tamil Nadu (state name or a known TN city), or
 *   3. Remote work explicitly scoped to India.
 * Everything else — other Indian cities on-site, other countries, generic
 * "India" on-site postings with no city, bare "Remote" with no India scope,
 * and jobs with no location at all — is filtered out at ingestion.
 *
 * Configure with INGESTION_LOCATION_FILTER=chennai|off (default chennai).
 * A single source can override via discoveryMetadata.locationFilter.
 * Employer-posted and staff-on-behalf jobs are NOT filtered; this only
 * applies to career-link ingestion.
 */

export type LocationFilterMode = 'chennai' | 'off';

export interface LocationFilterInput {
  location?: string | null;
  city?: string | null;
  stateProvince?: string | null;
  country?: string | null;
  remoteType?: string | null;
}

export interface LocationFilterDecision {
  keep: boolean;
  reason: string;
}

// Chennai city + localities/industrial areas that appear in ATS locations
// without the word "Chennai" (OMR/IT corridor, SIPCOT estates, suburbs).
const CHENNAI_TERMS = [
  'chennai', 'madras', 'sholinganallur', 'perungudi', 'thoraipakkam',
  'navalur', 'siruseri', 'kelambakkam', 'guindy', 'ambattur', 'avadi',
  'tambaram', 'porur', 'velachery', 'adyar', 'nungambakkam', 'teynampet',
  'anna nagar', 'mylapore', 'egmore', 'perambur', 'madhavaram', 'padi',
  'koyambedu', 'royapettah', 'chengalpattu', 'sriperumbudur',
  'irungattukottai', 'oragadam', 'maraimalai nagar', 'sunguvarchatram',
  'vallam', 'mahindra world city', 'old mahabalipuram road',
  'gst road', 'vallancheri'
];

// Other Tamil Nadu cities/towns commonly seen in job locations.
const TAMIL_NADU_TERMS = [
  'tamil nadu', 'tamilnadu', 'coimbatore', 'madurai', 'tiruchirappalli',
  'trichy', 'salem', 'tirunelveli', 'erode', 'vellore', 'thoothukudi',
  'tuticorin', 'tiruppur', 'tirupur', 'thanjavur', 'kanchipuram',
  'cuddalore', 'dindigul', 'nagercoil', 'hosur', 'ranipet', 'krishnagiri',
  'dharmapuri', 'karur', 'namakkal', 'pudukkottai', 'sivakasi',
  'virudhunagar', 'kumbakonam', 'pollachi', 'udumalpet', 'gobichettipalayam',
  'bhavani', 'perundurai', 'neyveli', 'panruti', 'villupuram', 'tiruvannamalai',
  'arakkonam', 'kancheepuram', 'ooty', 'udhagamandalam', 'kodaikanal',
  'rameswaram', 'karaikudi', 'ramanathapuram', 'theni', 'periyakulam'
];

function normalizeText(value?: string | null): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsTerm(haystack: string, term: string): boolean {
  return ` ${haystack} `.includes(` ${term} `);
}

function containsAny(haystack: string, terms: string[]): string | null {
  for (const term of terms) {
    if (containsTerm(haystack, term)) return term;
  }
  return null;
}

export class LocationFilterService {
  /** Global mode from env; unknown values fall back to the safe default. */
  public static globalMode(): LocationFilterMode {
    return env.INGESTION_LOCATION_FILTER === 'off' ? 'off' : 'chennai';
  }

  /** Per-source override (discoveryMetadata.locationFilter) beats env. */
  public static resolveMode(sourceOverride?: unknown): LocationFilterMode {
    if (sourceOverride === 'off' || sourceOverride === 'chennai') {
      return sourceOverride;
    }
    return this.globalMode();
  }

  public static evaluate(
    input: LocationFilterInput,
    mode: LocationFilterMode = this.globalMode()
  ): LocationFilterDecision {
    if (mode === 'off') return { keep: true, reason: 'filter-off' };

    const location = normalizeText(input.location);
    const city = normalizeText(input.city);
    const state = normalizeText(input.stateProvince);
    const country = normalizeText(input.country);
    const combined = [location, city, state, country].filter(Boolean).join(' ');
    const remoteType = (input.remoteType || '').toUpperCase();
    const isRemote = remoteType === 'REMOTE' || containsTerm(combined, 'remote');

    if (!combined) {
      return { keep: false, reason: 'missing-location' };
    }

    const chennaiHit = containsAny(combined, CHENNAI_TERMS);
    if (chennaiHit) return { keep: true, reason: `chennai:${chennaiHit}` };

    const tnHit = containsAny(combined, TAMIL_NADU_TERMS);
    if (tnHit) return { keep: true, reason: `tamil-nadu:${tnHit}` };

    const indiaScoped =
      containsTerm(combined, 'india') ||
      country === 'in' ||
      country === 'ind' ||
      containsTerm(combined, 'bharat');

    // Remote explicitly scoped to India (incl. "Remote, India" and
    // remote roles whose country field is India).
    if (isRemote && indiaScoped) {
      return { keep: true, reason: 'remote-india' };
    }

    if (isRemote) return { keep: false, reason: 'remote-not-india-scoped' };
    if (indiaScoped) return { keep: false, reason: 'india-outside-tamil-nadu' };
    return { keep: false, reason: 'outside-chennai-tamil-nadu' };
  }
}
