// Pilot Mama extension popup.
// No static content script: extraction runs only on explicit user click via
// activeTab + scripting. The parsed job is saved privately to the signed-in
// candidate (legacy /api/jobs/parse is owner-scoped server-side and accepts
// the scoped extension token issued by POST /api/v1/auth/extension-token;
// full session tokens still work for backward compatibility).
const DEFAULT_API_BASE = 'https://pilotmama-api-318878936821.asia-south1.run.app/api';

interface ExtractedJob {
  title: string;
  company: string;
  location: string;
  description: string;
  sourceUrl: string;
}

// Self-contained: chrome.scripting serialises this function into the page.
function extractJobFromPage(): ExtractedJob {
  const text = (sel: string) => document.querySelector(sel)?.textContent?.trim() || '';
  const title =
    text('h1') || text('[data-automation="job-title"]') ||
    document.title.split(/[-–|]/)[0]?.trim() || 'Software Opportunity';
  const company =
    text('[data-automation="company-name"]') ||
    text('.company, .employer, [class*="company"]') || 'Target Company';
  const location =
    text('[data-automation="job-location"]') ||
    text('.location, [class*="location"]') || 'Remote / Hybrid';
  const clone = document.body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('script, style, nav, header, footer, noscript').forEach(el => el.remove());
  const description = clone.innerText.replace(/\s+/g, ' ').slice(0, 12000).trim();
  return { title, company, location, description, sourceUrl: window.location.href };
}

document.addEventListener('DOMContentLoaded', async () => {
  const pageTitleEl = document.getElementById('page-title')!;
  const pageUrlEl = document.getElementById('page-url')!;
  const btnAnalyze = document.getElementById('btn-analyze') as HTMLButtonElement;
  const statusDisplay = document.getElementById('status-display')!;
  const tokenInput = document.getElementById('access-token') as HTMLInputElement | null;

  const stored = await chrome.storage.local.get(['pilotMamaAccessToken', 'pilotMamaApiBase']);
  if (tokenInput && stored.pilotMamaAccessToken) tokenInput.value = '••••••••••••';

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    pageTitleEl.textContent = tab.title || 'Untitled Page';
    pageUrlEl.textContent = tab.url || 'Unknown URL';
  }

  const showError = (msg: string) => {
    statusDisplay.innerHTML = `<div class="error-msg"></div>`;
    statusDisplay.firstElementChild!.textContent = msg;
  };

  btnAnalyze.addEventListener('click', async () => {
    btnAnalyze.disabled = true;
    btnAnalyze.textContent = 'Extracting and sending to Pilot Mama...';
    statusDisplay.innerHTML = '';
    try {
      if (!tab?.id) throw new Error('No active tab identified');

      let token = stored.pilotMamaAccessToken as string | undefined;
      const typed = tokenInput?.value.trim();
      if (typed && !typed.startsWith('•')) {
        token = typed;
        await chrome.storage.local.set({ pilotMamaAccessToken: token });
      }
      if (!token) {
        throw new Error('Create an extension token at pilotmama.in (Settings → Privacy → Browser Extension), then paste it above. It is stored only in this browser.');
      }

      const [injected] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractJobFromPage
      });
      const data = injected?.result as ExtractedJob | undefined;
      if (!data?.description) throw new Error('Unable to read this page. Use "Paste JD" inside Pilot Mama instead.');

      const apiBase = (stored.pilotMamaApiBase as string) || DEFAULT_API_BASE;
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/jobs/parse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          rawText: `${data.title}\nat ${data.company}\nLocation: ${data.location}\n\n${data.description}`,
          sourceType: 'extension',
          sourceUrl: data.sourceUrl
        })
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        if (res.status === 401 || res.status === 403) {
          await chrome.storage.local.remove('pilotMamaAccessToken');
          throw new Error('Your extension token expired or was rejected. Create a fresh one at pilotmama.in (Settings → Privacy) and paste it above.');
        }
        throw new Error(result.error || `Pilot Mama API error (${res.status})`);
      }
      statusDisplay.innerHTML = '<div class="status-msg">✓ Saved privately to your Pilot Mama workspace. Open the dashboard to view match evaluation.</div>';
      btnAnalyze.textContent = 'Job Saved!';
    } catch (err: any) {
      showError(err?.message || 'Something went wrong. Try the Paste JD fallback in Pilot Mama.');
      btnAnalyze.disabled = false;
      btnAnalyze.textContent = 'Try Again';
    }
  });
});
