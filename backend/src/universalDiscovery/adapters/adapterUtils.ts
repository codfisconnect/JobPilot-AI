import { safeFetchUrl } from '../../utils/safeFetch.js';
import { safeParseJson } from '../../utils/safeJson.js';

/** Shared helpers for round-3 ATS adapters (Zoho Recruit, Keka, CSOD, Amazon, Turbohire). */

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchJson(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<{ status: number; data: any; text: string }> {
  const res = await safeFetchUrl(url, {
    method: options.method || 'GET',
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json', ...(options.headers || {}) },
    body: options.body,
    timeoutMs: options.timeoutMs ?? 25000
  });
  const parsed = res.text ? safeParseJson(res.text, res.contentType || res.headers?.['content-type']) : null;
  return { status: res.status, data: parsed?.success ? parsed.data : null, text: res.text || '' };
}

/** Strip HTML tags/entities to plain text for descriptions. */
export function stripHtml(html?: string | null): string {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export function parseDateSafe(value: any): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** "Chennai, Tamil Nadu, India" from parts, skipping blanks/dupes. */
export function joinLocation(parts: Array<string | undefined | null>): string | undefined {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const v = (p || '').trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out.length ? out.join(', ') : undefined;
}

/**
 * Next-page URL for server-rendered boards that paginate via query
 * param (Capgemini ?page=2, Accenture ?pg=2). Batch 2A sampled only
 * page 1: Accenture 3 jobs, Capgemini 5, from boards with hundreds.
 */
export function nextPageUrl(currentUrl: string, page: number): string | null {
  try {
    const u = new URL(currentUrl);
    for (const key of ['page', 'pg', 'pagenumber', 'pageNumber']) {
      if (u.searchParams.has(key)) {
        u.searchParams.set(key, String(page));
        return u.toString();
      }
    }
    return null;
  } catch {
    return null;
  }
}
