import { env } from '../config/env.js';

/**
 * Ingestion location filter.
 *
 * Career boards for companies with an India presence are usually
 * national/global, so unfiltered ingestion floods the site with jobs from
 * other countries. Modes (INGESTION_LOCATION_FILTER):
 *   - 'india'   (Salman, 24 Dec 2026: "don't limit only for Chennai jobs,
 *               pull all the available jobs in India, not outside India"):
 *               keep every job located in India — any state/city, country
 *               IN/India, generic "India", and Remote explicitly scoped
 *               to India. Drop outside-India, bare Remote with no India
 *               scope, and jobs with no location at all.
 *   - 'chennai' (previous default): keep only Chennai / Tamil Nadu /
 *               Remote-India; generic "India" on-site postings drop.
 *   - 'off':    ingest every location.
 * Unknown env values fall back to 'chennai' (the historical default).
 * Employer-posted and staff-on-behalf jobs are NOT filtered; this only
 * applies to career-link ingestion.
 *
 * Per-source override: sync writes the resolved mode back into
 * discoveryMetadata.locationFilter, so that baked value must NOT pin a
 * source to an old mode — otherwise sources connected under 'chennai'
 * would never widen when the env switches to 'india'. Therefore the env
 * mode wins for every non-grandfathered source, unless the metadata
 * deliberately sets locationFilterOverride: true alongside
 * locationFilter: 'chennai'|'india'|'off'.
 *
 * Grandfather rule (Salman, 24 Dec 2026): "I do not want to delete the
 * other world jobs, whatever jobs are there let it be." Sources created
 * before INGESTION_LOCATION_FILTER_GRANDFATHER_BEFORE (default
 * 2026-12-24T00:00:00Z, i.e. before the Chennai batches) are exempt —
 * filter OFF on every re-sync, so their world jobs keep refreshing and
 * only expire when they genuinely leave the career page. This beats both
 * the env mode and any baked/explicit override. To apply a filter to a
 * grandfathered source, re-add it as a new source.
 *
 * Widening chennai -> india is reconciliation-safe: every job kept under
 * 'chennai' is also kept under 'india' (Chennai/TN/Remote-India are a
 * subset), so a re-sync after the switch only creates newly-in-scope
 * jobs and cannot expire existing Chennai jobs for location reasons.
 */

export type LocationFilterMode = 'chennai' | 'india' | 'off';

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
  'gst road', 'vallancheri', 'tiruvallur', 'thiruvallur', 'omr',
  'perungalathur', 'vandalur', 'potheri', 'guduvanchery',
  'madipakkam', 'pallikaranai', 'medavakkam', 'sithalapakkam', 'chromepet'
];

// Other Tamil Nadu cities/towns commonly seen in job locations.
// ('salem' is also a US city — in india mode it is treated as ambiguous
// and only counts without a foreign-country context; see below.)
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

// All Indian states + union territories (full names; abbreviations such
// as KA/MH/TS/UP are ambiguous internationally and only count with an
// explicit India context, which already keeps the job on its own).
const INDIA_STATE_TERMS = [
  'andhra pradesh', 'arunachal pradesh', 'assam', 'bihar', 'chhattisgarh',
  'goa', 'gujarat', 'haryana', 'himachal pradesh', 'jharkhand', 'karnataka',
  'kerala', 'madhya pradesh', 'maharashtra', 'manipur', 'meghalaya',
  'mizoram', 'nagaland', 'odisha', 'orissa', 'rajasthan', 'sikkim',
  'telangana', 'tripura', 'uttar pradesh', 'uttarakhand', 'uttaranchal',
  'west bengal', 'andaman and nicobar', 'andaman', 'nicobar', 'chandigarh',
  'dadra and nagar haveli', 'daman and diu', 'jammu and kashmir', 'ladakh',
  'lakshadweep', 'puducherry', 'pondicherry'
  // 'punjab', 'delhi' and 'kashmir' are ambiguous (Pakistan Punjab/Kashmir,
  // Delhi NY/CA) and live in AMBIGUOUS_INDIA_TERMS below.
];

// Major + tier-2 Indian cities and industrial hubs, with common variants.
// Chennai/Tamil Nadu terms above are reused as well.
const INDIA_CITY_TERMS = [
  // Delhi NCR + Haryana
  'new delhi', 'gurgaon', 'gurugram', 'noida', 'greater noida', 'ghaziabad',
  'faridabad', 'manesar', 'mohali', 'panchkula', 'ambala', 'karnal',
  'panipat', 'rohtak', 'hisar', 'sonipat', 'yamunanagar', 'kurukshetra',
  'rewari', 'palwal', 'bhiwani', 'sirsa', 'jind', 'kaithal', 'bahadurgarh',
  'bhiwadi', 'neemrana',
  // Karnataka
  'bengaluru', 'bangalore', 'mysuru', 'mysore', 'mangaluru', 'mangalore',
  'hubballi', 'hubli', 'dharwad', 'belagavi', 'belgaum', 'kalaburagi',
  'gulbarga', 'davanagere', 'ballari', 'bellary', 'vijayapura', 'bijapur',
  'shivamogga', 'shimoga', 'tumakuru', 'tumkur', 'udupi', 'hassan',
  'raichur', 'bidar', 'hospet', 'gadag', 'kolar', 'mandya', 'chitradurga',
  // Telangana + Andhra Pradesh
  'secunderabad', 'warangal', 'nizamabad', 'karimnagar', 'khammam',
  'visakhapatnam', 'vizag', 'vijayawada', 'guntur', 'nellore', 'kurnool',
  'rajahmundry', 'tirupati', 'kakinada', 'anantapur', 'kadapa', 'eluru',
  'ongole', 'srikakulam', 'vizianagaram', 'machilipatnam', 'adoni',
  'tenali', 'proddatur', 'chittoor', 'hindupur', 'bhimavaram', 'madanapalle',
  'guntakal', 'dharmavaram', 'gudivada', 'tadipatri',
  'amaravati', 'sri city',
  // Maharashtra
  'mumbai', 'bombay', 'navi mumbai', 'pune', 'nagpur', 'nashik', 'thane',
  'aurangabad', 'chhatrapati sambhajinagar', 'solapur', 'kolhapur',
  'amravati', 'nanded', 'sangli', 'malegaon', 'akola', 'latur', 'dhule',
  'ahmednagar', 'ahilyanagar', 'chandrapur', 'parbhani', 'jalgaon',
  'ichalkaranji', 'hinganghat', 'hinjewadi', 'talegaon', 'ranjangaon',
  'chakan', 'bhosari', 'pimpri', 'chinchwad', 'kalyan', 'dombivli',
  'vasai', 'virar', 'mira bhayandar', 'bhiwandi', 'ulhasnagar', 'satara',
  'ratnagiri', 'wardha', 'gondia', 'yavatmal', 'beed', 'osmanabad',
  'dharashiv', 'nandurbar', 'buldhana', 'washim', 'hingoli',
  // Gujarat
  'ahmedabad', 'surat', 'vadodara', 'baroda', 'rajkot', 'bhavnagar',
  'jamnagar', 'gandhinagar', 'anand', 'nadiad', 'morbi', 'surendranagar',
  'bharuch', 'vapi', 'valsad', 'navsari', 'veraval', 'porbandar', 'sanand',
  'dahej', 'hazira', 'mundra', 'kandla', 'mehsana', 'palanpur', 'godhra',
  'dahod', 'amreli', 'junagadh', 'gandhidham', 'bhuj', 'ankleshwar',
  // Rajasthan
  // bare 'kota' omitted: Kota Kinabalu (Malaysia); 'Kota, Rajasthan' keeps via state
  'jaipur', 'jodhpur', 'udaipur', 'ajmer', 'bikaner', 'alwar',
  'bhilwara', 'sikar', 'pali', 'bharatpur', 'barmer', 'churu', 'ganganagar',
  'hanumangarh', 'jhunjhunu', 'nagaur', 'tonk', 'beawar', 'kishangarh',
  // Uttar Pradesh + Uttarakhand
  'lucknow', 'kanpur', 'agra', 'varanasi', 'meerut', 'prayagraj',
  'allahabad', 'bareilly', 'aligarh', 'moradabad', 'saharanpur', 'gorakhpur',
  'noida extension', 'firozabad', 'jhansi', 'muzaffarnagar', 'mathura',
  'rampur', 'shahjahanpur', 'farrukhabad', 'hapur', 'etawah', 'mirzapur',
  'bulandshahr', 'sambhal', 'amroha', 'hardoi', 'fatehpur', 'raebareli',
  'orai', 'sitapur', 'bahraich', 'modinagar', 'unnao', 'jaunpur', 'lakhimpur',
  'hathras', 'banda', 'pilibhit', 'barabanki', 'khurja', 'gonda', 'mainpuri',
  'lalitpur', 'etah', 'deoria', 'ghazipur', 'sultanpur', 'azamgarh',
  'bijnor', 'sahaswan', 'budaun', 'chandausi', 'akbarpur', 'ballia', 'tanda',
  'greater kailash', 'dehradun', 'haridwar', 'roorkee', 'haldwani',
  'rudrapur', 'kashipur', 'rishikesh', 'pantnagar', 'sitarganj', 'khatima',
  // Madhya Pradesh + Chhattisgarh
  'indore', 'bhopal', 'jabalpur', 'gwalior', 'ujjain', 'sagar', 'dewas',
  'satna', 'ratlam', 'rewa', 'katni', 'singrauli', 'burhanpur', 'khandwa',
  'morena', 'bhind', 'chhindwara', 'guna', 'shivpuri', 'vidisha',
  'chhatarpur', 'damoh', 'mandsaur', 'khargone', 'neemuch', 'pithampur',
  'narmadapuram', 'hoshangabad', 'sehore', 'betul', 'seoni', 'balaghat',
  'raipur', 'bhilai', 'durg', 'bilaspur', 'korba', 'rajnandgaon',
  'raigarh', 'ambikapur', 'jagdalpur', 'raipur chhattisgarh',
  // West Bengal + Odisha + Jharkhand + Bihar
  'kolkata', 'calcutta', 'howrah', 'durgapur', 'siliguri', 'asansol',
  'bardhaman', 'burdwan', 'malda', 'kharagpur', 'haldia', 'raiganj',
  'krishnanagar', 'nabadwip', 'medinipur', 'midnapore', 'berhampore',
  'habra', 'ranaghat', 'bankura', 'purulia', 'jalpaiguri', 'darjeeling',
  'bhubaneswar', 'cuttack', 'rourkela', 'sambalpur', 'berhampur', 'puri',
  'balasore', 'bhadrak', 'baripada', 'jharsuguda', 'paradip', 'angul',
  'dhenkanal', 'keonjhar', 'kendujhar', 'ranchi', 'jamshedpur', 'dhanbad',
  'bokaro', 'deoghar', 'hazaribagh', 'giridih', 'ramgarh', 'medininagar',
  'daltonganj', 'patna', 'gaya', 'bhagalpur', 'muzaffarpur', 'purnia',
  'darbhanga', 'bihar sharif', 'arrah', 'begusarai', 'katihar',
  'munger', 'chhapra', 'danapur', 'saharsa', 'sasaram', 'hajipur',
  'dehri', 'siwan', 'motihari', 'nawada', 'bagaha', 'buxar', 'kishanganj',
  'sitamarhi', 'jamalpur', 'jehanabad', 'aurangabad bihar',
  // Kerala
  'kochi', 'cochin', 'thiruvananthapuram', 'trivandrum', 'kozhikode',
  'calicut', 'thrissur', 'kollam', 'palakkad', 'alappuzha', 'kannur',
  'kottayam', 'malappuram', 'pathanamthitta', 'idukki',
  'wayanad', 'kasaragod', 'ernakulam', 'kakkanad', 'infopark',
  // Punjab (state name itself is ambiguous; these cities are not)
  'amritsar', 'ludhiana', 'jalandhar', 'patiala', 'bathinda', 'hoshiarpur',
  'moga', 'pathankot', 'batala', 'abohar', 'malerkotla', 'khanna',
  'phagwara', 'muktsar', 'barnala', 'rajpura', 'firozpur', 'kapurthala',
  'sangrur', 'fazilka', 'gurdaspur', 'kharar', 'gobindgarh', 'malout',
  'nabha', 'tarn taran', 'jagraon', 'sunam', 'dhuri', 'fatehgarh sahib',
  // Himachal, J&K, Ladakh, North-East
  'shimla', 'dharamshala', 'solan', 'mandi', 'baddi', 'nalagarh', 'una',
  'hamirpur', 'kullu', 'jammu', 'srinagar', 'anantnag', 'baramulla',
  'leh', 'kargil', 'guwahati', 'dibrugarh', 'silchar', 'jorhat', 'nagaon',
  'tinsukia', 'tezpur', 'bongaigaon', 'dhubri', 'diphu', 'shillong',
  'tura', 'imphal', 'aizawl', 'kohima', 'dimapur', 'itanagar', 'naharlagun',
  'agartala', 'gangtok', 'silvassa', 'daman', 'diu', 'port blair',
  'kavaratti', 'panaji', 'margao', 'vasco da gama', 'mapusa', 'ponda'
];

// Terms that also name places outside India. They count as India only
// when no foreign-country context is present (e.g. "Hyderabad" alone or
// "Hyderabad, Telangana" keep; "Hyderabad, Pakistan" drops).
const AMBIGUOUS_INDIA_TERMS = [
  'hyderabad', 'punjab', 'delhi', 'kashmir', 'salem'
];

// Foreign-country context used only to disambiguate the terms above.
// Multi-location postings with an unambiguous Indian city/state (or an
// explicit India mention) still keep, e.g. "Bangalore / Singapore".
const FOREIGN_CONTEXT_TERMS = [
  'pakistan', 'bangladesh', 'nepal', 'sri lanka', 'bhutan', 'myanmar',
  'china', 'japan', 'south korea', 'korea', 'singapore', 'malaysia',
  'indonesia', 'thailand', 'vietnam', 'philippines', 'australia',
  'new zealand', 'united states', 'usa', 'u s a', 'america', 'canada',
  'mexico', 'brazil', 'united kingdom', 'england', 'scotland', 'wales',
  'ireland', 'germany', 'france', 'spain', 'italy', 'netherlands',
  'belgium', 'switzerland', 'austria', 'poland', 'sweden', 'norway',
  'denmark', 'finland', 'portugal', 'greece', 'turkey', 'russia',
  'ukraine', 'united arab emirates', 'uae', 'dubai', 'abu dhabi', 'qatar',
  'doha', 'saudi arabia', 'kuwait', 'oman', 'bahrain', 'israel',
  'south africa', 'nigeria', 'kenya', 'egypt', 'morocco', 'argentina',
  'chile', 'colombia', 'peru', 'hong kong', 'taiwan'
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

function isValidMode(value: unknown): value is LocationFilterMode {
  return value === 'chennai' || value === 'india' || value === 'off';
}

export class LocationFilterService {
  /** Global mode from env; unknown values fall back to 'chennai'. */
  public static globalMode(): LocationFilterMode {
    return isValidMode(env.INGESTION_LOCATION_FILTER)
      ? env.INGESTION_LOCATION_FILTER
      : 'chennai';
  }

  /**
   * Resolve an explicit per-source override against a global mode.
   * Callers must only pass an override here when it was deliberately set
   * (discoveryMetadata.locationFilterOverride === true); a baked-in
   * locationFilter value from a previous sync is not an override.
   */
  public static resolveMode(
    sourceOverride?: unknown,
    globalMode: LocationFilterMode = this.globalMode()
  ): LocationFilterMode {
    return isValidMode(sourceOverride) ? sourceOverride : globalMode;
  }

  /** Instant before which a source counts as pre-filter / grandfathered. */
  public static grandfatherBefore(): Date {
    const parsed = new Date(env.INGESTION_LOCATION_FILTER_GRANDFATHER_BEFORE);
    return Number.isNaN(parsed.getTime())
      ? new Date('2026-12-24T00:00:00.000Z')
      : parsed;
  }

  public static isGrandfatheredSource(sourceCreatedAt?: Date | string | null): boolean {
    if (!sourceCreatedAt) return false;
    const created = sourceCreatedAt instanceof Date ? sourceCreatedAt : new Date(sourceCreatedAt);
    return !Number.isNaN(created.getTime()) && created < this.grandfatherBefore();
  }

  /**
   * Mode for one configured source.
   * - Grandfathered (pre-filter) sources are always 'off' so existing
   *   world jobs are never filtered/aged out.
   * - Otherwise the env (global) mode wins over the baked-in
   *   discoveryMetadata.locationFilter value, so switching the env from
   *   'chennai' to 'india' widens every connected source on its next
   *   re-sync. A per-source mode applies only when deliberately set with
   *   locationFilterOverride: true (pass overrideExplicit).
   */
  public static resolveModeForSource(input: {
    override?: unknown;
    overrideExplicit?: boolean;
    sourceCreatedAt?: Date | string | null;
    globalMode?: LocationFilterMode;
  }): { mode: LocationFilterMode; grandfathered: boolean } {
    if (this.isGrandfatheredSource(input.sourceCreatedAt)) {
      return { mode: 'off', grandfathered: true };
    }
    const globalMode = input.globalMode ?? this.globalMode();
    if (input.overrideExplicit && isValidMode(input.override)) {
      return { mode: input.override, grandfathered: false };
    }
    return { mode: globalMode, grandfathered: false };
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

    // Explicit India evidence. Term-boundary matching keeps "Indiana"
    // and "Indianapolis" out; a bare "IN" in the location text is
    // Indiana as often as India, so only the country field (IN/IND/
    // India) or the ATS country code "IND" in the text counts.
    const indiaExplicit =
      containsTerm(combined, 'india') ||
      containsTerm(combined, 'bharat') ||
      containsTerm(combined, 'ind') ||
      country === 'in' ||
      country === 'ind' ||
      country === 'india' ||
      country === 'bharat';

    if (mode === 'india') {
      return this.evaluateIndia(combined, isRemote, indiaExplicit);
    }
    return this.evaluateChennai(combined, country, isRemote, indiaExplicit);
  }

  /** India-wide: keep any job located in India, drop everything else. */
  private static evaluateIndia(
    combined: string,
    isRemote: boolean,
    indiaExplicit: boolean
  ): LocationFilterDecision {
    // Generic "India", "Remote, India", country=IN, "IND - Pune", ...
    if (indiaExplicit) {
      return { keep: true, reason: isRemote ? 'remote-india' : 'india' };
    }

    const chennaiHit = containsAny(combined, CHENNAI_TERMS);
    if (chennaiHit) return { keep: true, reason: `india-city:${chennaiHit}` };

    // Tamil Nadu terms minus ambiguous 'salem' (handled below).
    const tnHit = containsAny(
      combined,
      TAMIL_NADU_TERMS.filter((t) => t !== 'salem')
    );
    if (tnHit) return { keep: true, reason: `india-state:${tnHit}` };

    const stateHit = containsAny(combined, INDIA_STATE_TERMS);
    if (stateHit) return { keep: true, reason: `india-state:${stateHit}` };

    const cityHit = containsAny(combined, INDIA_CITY_TERMS);
    if (cityHit) return { keep: true, reason: `india-city:${cityHit}` };

    // Ambiguous names count only without a foreign-country context:
    // "Hyderabad" keeps, "Hyderabad, Pakistan" drops; "Salem" keeps,
    // "Salem, OR, United States" drops; "Delhi" keeps, "Delhi, NY, USA"
    // drops. (An explicit India mention already kept the job above.)
    const ambiguousHit = containsAny(combined, AMBIGUOUS_INDIA_TERMS);
    if (ambiguousHit && !containsAny(combined, FOREIGN_CONTEXT_TERMS)) {
      return { keep: true, reason: `india-ambiguous:${ambiguousHit}` };
    }

    if (isRemote) return { keep: false, reason: 'remote-not-india-scoped' };
    return { keep: false, reason: 'outside-india' };
  }

  /** Chennai focus (previous behaviour, unchanged). */
  private static evaluateChennai(
    combined: string,
    country: string,
    isRemote: boolean,
    indiaExplicit: boolean
  ): LocationFilterDecision {
    const chennaiHit = containsAny(combined, CHENNAI_TERMS);
    if (chennaiHit) return { keep: true, reason: `chennai:${chennaiHit}` };

    const tnHit = containsAny(combined, TAMIL_NADU_TERMS);
    if (tnHit) return { keep: true, reason: `tamil-nadu:${tnHit}` };

    // "Chennai, TN" / "Madurai, TN": TN counts as Tamil Nadu only with
    // an India context (bare TN is Tennessee in US postings).
    if (
      containsTerm(combined, 'tn') &&
      (containsTerm(combined, 'india') || country === 'in' || country === 'ind')
    ) {
      return { keep: true, reason: 'tamil-nadu:tn-india' };
    }

    // Remote explicitly scoped to India (incl. "Remote, India" and
    // remote roles whose country field is India).
    if (isRemote && indiaExplicit) {
      return { keep: true, reason: 'remote-india' };
    }

    if (isRemote) return { keep: false, reason: 'remote-not-india-scoped' };
    if (indiaExplicit) return { keep: false, reason: 'india-outside-tamil-nadu' };
    return { keep: false, reason: 'outside-chennai-tamil-nadu' };
  }
}
