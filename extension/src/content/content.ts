/**
 * Assisted-apply content script. Injected ONLY when the candidate clicks
 * "Fill this application" in the extension popup (activeTab + scripting).
 * Fills matching form fields from the candidate's own apply packet,
 * highlights them, attaches the resume when possible, and shows a banner.
 * It NEVER submits the form and never touches password/captcha/login fields.
 */
import { valueForField, FieldDescriptor } from '../apply/fieldMapping';

interface StoredPacket {
  packet: any;
  apiBase: string;
  token: string;
  savedAt: number;
}

function labelFor(el: HTMLElement): string {
  const parts: string[] = [];
  const aria = el.getAttribute('aria-label');
  if (aria) parts.push(aria);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    labelledBy.split(/\s+/).forEach(id => {
      const t = document.getElementById(id)?.textContent?.trim();
      if (t) parts.push(t);
    });
  }
  const id = (el as HTMLInputElement).id;
  if (id) {
    const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (lab?.textContent) parts.push(lab.textContent.trim());
  }
  const wrap = el.closest('label');
  if (wrap?.textContent) parts.push(wrap.textContent.trim());
  const placeholder = (el as HTMLInputElement).placeholder;
  if (placeholder) parts.push(placeholder);
  // Nearby label-ish text (Greenhouse/Lever/Workday wrappers)
  const container = el.closest('div, li, fieldset');
  const near = container?.querySelector('label, legend, [class*="label" i]');
  if (near?.textContent && !parts.includes(near.textContent.trim())) {
    parts.push(near.textContent.trim().slice(0, 120));
  }
  return parts.join(' ').replace(/\s+/g, ' ').slice(0, 300);
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else (el as any).value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new Event('blur', { bubbles: true }));
}

function fillSelect(el: HTMLSelectElement, value: string): boolean {
  const wanted = value.toLowerCase();
  for (const opt of Array.from(el.options)) {
    const text = (opt.textContent || '').trim().toLowerCase();
    if (text === wanted || opt.value.toLowerCase() === wanted ||
        (wanted.length > 2 && text.includes(wanted))) {
      setNativeValue(el, opt.value);
      return true;
    }
  }
  return false;
}

function highlight(el: HTMLElement) {
  el.style.outline = '2px solid #4f46e5';
  el.style.outlineOffset = '1px';
  el.setAttribute('data-pilotmama-filled', 'true');
}

function showBanner(message: string) {
  document.getElementById('pilotmama-apply-banner')?.remove();
  const banner = document.createElement('div');
  banner.id = 'pilotmama-apply-banner';
  banner.textContent = message;
  banner.style.cssText = [
    'position:fixed', 'top:12px', 'left:50%', 'transform:translateX(-50%)',
    'z-index:2147483647', 'background:#171717', 'color:#fff',
    'padding:10px 16px', 'border-radius:999px', 'font:600 13px system-ui,sans-serif',
    'box-shadow:0 4px 20px rgba(0,0,0,.25)', 'max-width:92vw', 'text-align:center'
  ].join(';');
  const close = document.createElement('button');
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close');
  close.style.cssText = 'margin-left:10px;background:none;border:none;color:#fff;cursor:pointer;font-size:13px';
  close.onclick = () => banner.remove();
  banner.appendChild(close);
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 20000);
}

async function attachResume(packet: any, apiBase: string, token: string): Promise<'attached' | 'manual' | 'none'> {
  const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter(el => !el.disabled);
  if (!packet?.resume) return 'none';
  if (fileInputs.length === 0) return 'manual';
  // Prefer an input whose label mentions resume/cv.
  const target = fileInputs.find(el => /resume|cv/i.test(labelFor(el) + ' ' + (el.name || '') + ' ' + (el.id || '')))
    || fileInputs[0];
  try {
    const res = await fetch(`${apiBase.replace(/\/$/, '')}${packet.resume.downloadPath}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return 'manual';
    const blob = await res.blob();
    const file = new File([blob], packet.resume.fileName || 'resume.pdf', {
      type: packet.resume.mimeType || blob.type || 'application/pdf'
    });
    const dt = new DataTransfer();
    dt.items.add(file);
    target.files = dt.files;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    highlight(target);
    return target.files && target.files.length > 0 ? 'attached' : 'manual';
  } catch {
    return 'manual';
  }
}

async function run() {
  const stored = await chrome.storage.session.get(['pilotMamaApplyPacket']);
  const data = stored.pilotMamaApplyPacket as StoredPacket | undefined;
  // One-time use: clear immediately so details do not sit in storage.
  await chrome.storage.session.remove(['pilotMamaApplyPacket']);
  if (!data?.packet || Date.now() - data.savedAt > 10 * 60 * 1000) {
    showBanner('Pilot Mama: please open the extension and tap Fill again.');
    return;
  }
  const packet = data.packet;
  let filled = 0;
  const fields = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input, textarea, select'
  ));
  for (const el of fields) {
    if (el.disabled || (el as HTMLInputElement).readOnly) continue;
    const descriptor: FieldDescriptor = {
      label: labelFor(el),
      name: el.getAttribute('name') || '',
      id: el.id || '',
      autocomplete: el.getAttribute('autocomplete') || '',
      type: (el as HTMLInputElement).type || el.tagName.toLowerCase(),
      automationId: el.getAttribute('data-automation-id') || ''
    };
    const value = valueForField(descriptor, packet);
    if (!value) continue;
    // Do not overwrite something the candidate already typed.
    if (el.value && el.value.trim()) continue;
    const ok = el instanceof HTMLSelectElement ? fillSelect(el, value) : (setNativeValue(el, value), true);
    if (ok) {
      highlight(el);
      filled++;
    }
  }
  const resumeState = await attachResume(packet, data.apiBase, data.token);
  const resumeNote = resumeState === 'attached'
    ? ' Resume attached.'
    : resumeState === 'manual'
      ? ' Please attach your resume.'
      : '';
  showBanner(
    filled > 0
      ? `Pilot Mama filled ${filled} field${filled === 1 ? '' : 's'}. Please check and submit.${resumeNote}`
      : `Pilot Mama could not find matching fields here. Please fill manually.${resumeNote}`
  );
}

run().catch(() => showBanner('Pilot Mama: something went wrong. Please fill manually.'));
