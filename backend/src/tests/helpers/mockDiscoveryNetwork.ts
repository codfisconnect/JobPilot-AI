import fs from 'fs';
import path from 'path';
import dns from 'dns';

// Dynamically locate fixtures directory across various execution roots (root, backend, dist, src)
function resolveFixturesDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'src/tests/fixtures'),
    path.resolve(process.cwd(), 'backend/src/tests/fixtures'),
    path.resolve(process.cwd(), 'dist/tests/fixtures'),
    path.resolve(process.cwd(), 'backend/dist/tests/fixtures'),
    typeof __dirname !== 'undefined' ? path.resolve(__dirname, '../fixtures') : '',
    typeof __dirname !== 'undefined' ? path.resolve(__dirname, '../../src/tests/fixtures') : '',
    typeof __dirname !== 'undefined' ? path.resolve(__dirname, '../../../src/tests/fixtures') : ''
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(dir) && fs.existsSync(path.join(dir, 'virtusa_careers.html'))) {
      return dir;
    }
  }
  throw new Error(`[MockDiscoveryNetwork] Could not locate fixtures directory. Checked candidates: ${JSON.stringify(candidates)}`);
}

let originalFetch: typeof globalThis.fetch | null = null;
let originalDnsLookup: typeof dns.promises.lookup | null = null;
let interceptedRequestsCount = 0;

// Lazy-loaded in-memory fixture cache
let fixtures: {
  bahwanHtml: string;
  bahwanApi: string;
  synechronHtml: string;
  publicisHtml: string;
  publicisJs: string;
  publicisSolr: string;
  virtusaHtml: string;
  virtusaSearch: string;
  agilysysHtml: string;
  agilysysGh: string;
  raintechHtml: string;
  codfisHtml: string;
  codfisJobs: string;
} | null = null;

function loadFixtures() {
  if (fixtures) return fixtures;
  const fixturesDir = resolveFixturesDir();
  fixtures = {
    bahwanHtml: fs.readFileSync(path.join(fixturesDir, 'bahwancybertek_ripplehire.html'), 'utf8'),
    bahwanApi: fs.readFileSync(path.join(fixturesDir, 'bahwancybertek_ripplehire_api.json'), 'utf8'),
    synechronHtml: fs.readFileSync(path.join(fixturesDir, 'synechron_careers.html'), 'utf8'),
    publicisHtml: fs.readFileSync(path.join(fixturesDir, 'publicissapient_search.html'), 'utf8'),
    publicisJs: fs.readFileSync(path.join(fixturesDir, 'publicissapient_clientlib.js'), 'utf8'),
    publicisSolr: fs.readFileSync(path.join(fixturesDir, 'publicissapient_solr_jobs.json'), 'utf8'),
    virtusaHtml: fs.readFileSync(path.join(fixturesDir, 'virtusa_careers.html'), 'utf8'),
    virtusaSearch: fs.readFileSync(path.join(fixturesDir, 'virtusa_phenom_search.html'), 'utf8'),
    agilysysHtml: fs.readFileSync(path.join(fixturesDir, 'agilysys_careers.html'), 'utf8'),
    agilysysGh: fs.readFileSync(path.join(fixturesDir, 'agilysys_greenhouse.json'), 'utf8'),
    raintechHtml: fs.readFileSync(path.join(fixturesDir, 'raintech_careers.html'), 'utf8'),
    codfisHtml: fs.readFileSync(path.join(fixturesDir, 'codfis_careers.html'), 'utf8'),
    codfisJobs: fs.readFileSync(path.join(fixturesDir, 'codfis_jobs.json'), 'utf8')
  };
  return fixtures;
}

/**
 * Deterministic multi-page fixtures for Phenom pagination testing
 */
export const PHENOM_MULTIPAGE_FIXTURES = {
  page0: `<!doctype html><html><head><script>
var phApp = phApp || {};
phApp.ddo = {
  "eagerLoadRefineSearch": {
    "status": 200,
    "hits": 10,
    "totalHits": 25,
    "data": {
      "jobs": [
        { "jobId": "PH-101", "title": "Cloud Architect 1", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-102", "title": "Cloud Architect 2", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-103", "title": "Cloud Architect 3", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-104", "title": "Cloud Architect 4", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-105", "title": "Cloud Architect 5", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-106", "title": "Cloud Architect 6", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-107", "title": "Cloud Architect 7", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-108", "title": "Cloud Architect 8", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-109", "title": "Cloud Architect 9", "multi_location": ["Bengaluru, India"], "description": "AWS" },
        { "jobId": "PH-110", "title": "Cloud Architect 10", "multi_location": ["Bengaluru, India"], "description": "AWS" }
      ]
    }
  }
};
</script></head><body><div>25 matching jobs</div></body></html>`,
  page10: `<!doctype html><html><head><script>
var phApp = phApp || {};
phApp.ddo = {
  "eagerLoadRefineSearch": {
    "status": 200,
    "hits": 10,
    "totalHits": 25,
    "data": {
      "jobs": [
        { "jobId": "PH-111", "title": "Cloud Architect 11", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-112", "title": "Cloud Architect 12", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-113", "title": "Cloud Architect 13", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-114", "title": "Cloud Architect 14", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-115", "title": "Cloud Architect 15", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-116", "title": "Cloud Architect 16", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-117", "title": "Cloud Architect 17", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-118", "title": "Cloud Architect 18", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-119", "title": "Cloud Architect 19", "multi_location": ["Hyderabad, India"], "description": "AWS" },
        { "jobId": "PH-110", "title": "Cloud Architect 10 Duplicate", "multi_location": ["Bengaluru, India"], "description": "Duplicate ID" }
      ]
    }
  }
};
</script></head><body><div>25 matching jobs</div></body></html>`,
  page20: `<!doctype html><html><head><script>
var phApp = phApp || {};
phApp.ddo = {
  "eagerLoadRefineSearch": {
    "status": 200,
    "hits": 5,
    "totalHits": 25,
    "data": {
      "jobs": [
        { "jobId": "PH-120", "title": "Cloud Architect 20", "multi_location": ["Pune, India"], "description": "AWS" },
        { "jobId": "PH-121", "title": "Cloud Architect 21", "multi_location": ["Pune, India"], "description": "AWS" },
        { "jobId": "PH-122", "title": "Cloud Architect 22", "multi_location": ["Pune, India"], "description": "AWS" },
        { "jobId": "PH-123", "title": "Cloud Architect 23", "multi_location": ["Pune, India"], "description": "AWS" },
        { "jobId": "PH-124", "title": "Cloud Architect 24", "multi_location": ["Pune, India"], "description": "AWS" }
      ]
    }
  }
};
</script></head><body><div>25 matching jobs</div></body></html>`,
  emptyPage: `<!doctype html><html><head><script>
var phApp = phApp || {};
phApp.ddo = {
  "eagerLoadRefineSearch": {
    "status": 200,
    "hits": 0,
    "totalHits": 25,
    "data": { "jobs": [] }
  }
};
</script></head><body><div>0 matching jobs</div></body></html>`
};

/**
 * Deterministic Lever & Ashby fixtures for test suites
 */
export const LEVER_MOCK_JOBS = [
  {
    id: "netflix-qa-lead-01",
    text: "Senior QA Automation Engineer",
    description: "Lead automated testing across enterprise streaming services.",
    categories: { location: "Remote, US", commitment: "Full-time", team: "Engineering" },
    hostedUrl: "https://jobs.lever.co/netflix/netflix-qa-lead-01",
    applyUrl: "https://jobs.lever.co/netflix/netflix-qa-lead-01/apply",
    createdAt: 1729000000000
  },
  {
    id: "netflix-backend-02",
    text: "Senior Java Platform Engineer",
    description: "Design high-throughput distributed microservices.",
    categories: { location: "Los Gatos, CA", commitment: "Full-time", team: "Platform" },
    hostedUrl: "https://jobs.lever.co/netflix/netflix-backend-02",
    applyUrl: "https://jobs.lever.co/netflix/netflix-backend-02/apply",
    createdAt: 1729100000000
  }
];

export const ASHBY_MOCK_RESPONSE = {
  jobs: [
    {
      id: "ashby-job-001",
      title: "Full Stack Engineer",
      location: "San Francisco, CA",
      employmentType: "FullTime",
      jobUrl: "https://jobs.ashbyhq.com/ashbydemo/ashby-job-001",
      applyUrl: "https://jobs.ashbyhq.com/ashbydemo/ashby-job-001/application",
      publishedAt: "2026-03-01T12:00:00.000Z"
    },
    {
      id: "ashby-job-002",
      title: "DevOps Engineer",
      location: "Remote",
      employmentType: "FullTime",
      jobUrl: "https://jobs.ashbyhq.com/ashbydemo/ashby-job-002",
      applyUrl: "https://jobs.ashbyhq.com/ashbydemo/ashby-job-002/application",
      publishedAt: "2026-03-02T12:00:00.000Z"
    }
  ]
};

/**
 * Returns the count of requests intercepted by mock network during test execution.
 */
export function getInterceptedRequestsCount(): number {
  return interceptedRequestsCount;
}

/**
 * Resets the intercepted requests counter.
 */
export function resetInterceptedRequestsCount(): void {
  interceptedRequestsCount = 0;
}

/**
 * Helper to build standard Response objects compatible with global fetch
 */
function createMockResponse(body: string, status = 200, contentType = 'text/html'): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': contentType,
      'content-length': String(Buffer.byteLength(body, 'utf8'))
    }
  });
}

/**
 * Installs mock fetch for deterministic universal discovery tests with a strict network guard.
 */
export function setupMockDiscoveryNetwork(): void {
  const data = loadFixtures();
  interceptedRequestsCount = 0;

  if (!originalFetch) {
    originalFetch = globalThis.fetch;
  }

  // Install deterministic DNS lookup stub
  if (!originalDnsLookup) {
    originalDnsLookup = dns.promises.lookup;
    (dns.promises as any).lookup = async (hostname: string, options?: any): Promise<any> => {
      const h = hostname.toLowerCase();

      // Explicit test cases for SSRF private/loopback/IPv6 validation
      if (h === '127.0.0.1' || h === 'localhost' || h === '::1') {
        const res = [{ address: '127.0.0.1', family: 4 }];
        return options?.all ? res : res[0];
      }
      if (h === 'mock-ssrf-private.test' || h.includes('private.test') || h.includes('internal.test')) {
        const res = [{ address: '10.0.0.1', family: 4 }];
        return options?.all ? res : res[0];
      }
      if (h === 'mock-ssrf-ipv6-loopback.test') {
        const res = [{ address: '::1', family: 6 }];
        return options?.all ? res : res[0];
      }
      if (h === 'mock-ssrf-ipv6-private.test') {
        const res = [{ address: 'fc00::1', family: 6 }];
        return options?.all ? res : res[0];
      }
      if (h === 'mock-unresolvable.invalid' || h.endsWith('.invalid')) {
        const err: any = new Error(`getaddrinfo ENOTFOUND ${hostname}`);
        err.code = 'ENOTFOUND';
        throw err;
      }

      // Controlled mock response for all standard test domains and test targets:
      // Returns a safe, stable public IPv4 address (93.184.216.34 - example.com public IP)
      // This allows SSRF validation to evaluate cleanly without making any external DNS network requests!
      const res = [{ address: '93.184.216.34', family: 4 }];
      return options?.all ? res : res[0];
    };
  }

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input.url);
    const u = rawUrl.toLowerCase();

    // Allow local test services / loopback traffic (e.g. mock HTTP server on 127.0.0.1 or PostgreSQL)
    if (u.includes('127.0.0.1') || u.includes('localhost') || u.includes('::1')) {
      if (originalFetch) {
        return originalFetch(input, init);
      }
      throw new Error(`[MockDiscoveryNetwork] No original fetch available for local request: ${rawUrl}`);
    }

    // --- Controlled Test Endpoints (for safeFetch.test.ts) ---
    if (u.includes('safe-test.internal') || u.includes('test-external.org') || u.includes('controlled-test-service.com') || u.includes('www.google.com')) {
      interceptedRequestsCount++;
      if (u.includes('sleep') || u.includes('slow-hang')) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        return createMockResponse('{"status":"delayed"}', 200, 'application/json');
      }
      if (u.includes('large-payload')) {
        return createMockResponse('A'.repeat(5000), 200, 'text/plain');
      }
      return createMockResponse('<!doctype html><html><body><h1>Safe Fetch Mock 200 OK</h1></body></html>', 200, 'text/html');
    }

    if (u.includes('httpstat.us')) {
      interceptedRequestsCount++;
      if (u.includes('sleep=')) {
        await new Promise(resolve => setTimeout(resolve, 2500));
        return createMockResponse('{"status":200}', 200, 'application/json');
      }
      return createMockResponse('OK', 200, 'text/plain');
    }

    // --- Codfis Technologies (jobSourceDiscovery.test.ts) ---
    if (u.includes('codfis.com')) {
      interceptedRequestsCount++;
      if (u.includes('/api/jobs')) {
        return createMockResponse(data.codfisJobs, 200, 'application/json');
      }
      return createMockResponse(data.codfisHtml, 200, 'text/html');
    }

    // --- Lever API (runTests.ts & adapter tests) ---
    if (u.includes('api.lever.co')) {
      interceptedRequestsCount++;
      return createMockResponse(JSON.stringify(LEVER_MOCK_JOBS), 200, 'application/json');
    }

    // --- Ashby API (runTests.ts & adapter tests) ---
    if (u.includes('api.ashbyhq.com')) {
      interceptedRequestsCount++;
      return createMockResponse(JSON.stringify(ASHBY_MOCK_RESPONSE), 200, 'application/json');
    }

    // --- 1. Bahwan CyberTek / RippleHire ---
    if (u.includes('candidatejobsearch') || u.includes('candidate/candidate/postings') || u.includes('candidatejobsearch/search')) {
      interceptedRequestsCount++;
      return createMockResponse(data.bahwanApi, 200, 'application/json');
    }
    if (u.includes('bahwancybertek.ripplehire.com')) {
      interceptedRequestsCount++;
      return createMockResponse(data.bahwanHtml, 200, 'text/html');
    }

    // --- 2. Synechron ---
    if (u.includes('synechron.com')) {
      interceptedRequestsCount++;
      return createMockResponse(data.synechronHtml, 200, 'text/html');
    }

    // --- 3. Publicis Sapient ---
    if (u.includes('careersjobsearch')) {
      interceptedRequestsCount++;
      return createMockResponse(data.publicisSolr, 200, 'application/json');
    }
    if (u.includes('clientlib-careerssearchresults') || u.includes('clientlib-careerssearchresults.js')) {
      interceptedRequestsCount++;
      return createMockResponse(data.publicisJs, 200, 'application/javascript');
    }
    if (u.includes('careers.publicissapient.com')) {
      interceptedRequestsCount++;
      return createMockResponse(data.publicisHtml, 200, 'text/html');
    }

    // --- 4. Virtusa / Phenom ---
    if (u.includes('virtusa-multipage.phenompeople.com') || u.includes('virtusa.com/multipage-test')) {
      interceptedRequestsCount++;
      let fromVal = 0;
      const m = rawUrl.match(/[?&]from=(\d+)/i);
      if (m && m[1]) fromVal = parseInt(m[1], 10);

      if (fromVal === 0) return createMockResponse(PHENOM_MULTIPAGE_FIXTURES.page0, 200, 'text/html');
      if (fromVal === 10) return createMockResponse(PHENOM_MULTIPAGE_FIXTURES.page10, 200, 'text/html');
      if (fromVal === 20) return createMockResponse(PHENOM_MULTIPAGE_FIXTURES.page20, 200, 'text/html');
      return createMockResponse(PHENOM_MULTIPAGE_FIXTURES.emptyPage, 200, 'text/html');
    }

    if (u.includes('virtusa.com')) {
      interceptedRequestsCount++;
      if (u.includes('search-results')) {
        let fromVal = 0;
        try {
          const parsed = new URL(rawUrl);
          const fromParam = parsed.searchParams.get('from');
          if (fromParam) fromVal = parseInt(fromParam, 10);
        } catch {
          const m = rawUrl.match(/[?&]from=(\d+)/i);
          if (m && m[1]) fromVal = parseInt(m[1], 10);
        }

        if (fromVal > 0) {
          return createMockResponse(PHENOM_MULTIPAGE_FIXTURES.emptyPage, 200, 'text/html');
        }
        return createMockResponse(data.virtusaSearch, 200, 'text/html');
      }
      return createMockResponse(data.virtusaHtml, 200, 'text/html');
    }

    // --- 5. Agilysys / Greenhouse ---
    if (u.includes('greenhouse.io')) {
      interceptedRequestsCount++;
      return createMockResponse(data.agilysysGh, 200, 'application/json');
    }
    if (u.includes('agilysys.com')) {
      interceptedRequestsCount++;
      return createMockResponse(data.agilysysHtml, 200, 'text/html');
    }

    // --- 6. Raintech Software ---
    if (u.includes('raintechsoftware.com')) {
      interceptedRequestsCount++;
      return createMockResponse(data.raintechHtml, 200, 'text/html');
    }

    // --- Strict Network Guard ---
    throw new Error(`[StrictNetworkGuard] Blocked unmocked external HTTP request: ${rawUrl}`);
  }) as typeof globalThis.fetch;
}

/**
 * Restores original global fetch and DNS lookup.
 */
export function restoreMockDiscoveryNetwork(): void {
  if (originalFetch) {
    globalThis.fetch = originalFetch;
    originalFetch = null;
  }
  if (originalDnsLookup) {
    (dns.promises as any).lookup = originalDnsLookup;
    originalDnsLookup = null;
  }
}
