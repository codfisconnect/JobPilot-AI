import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';

// Verifies .github/workflows/job-source-sync.yml cron (UTC) maps exactly to
// Salman's approved peak-hours pattern in IST (UTC+5:30, no DST).
// Day numbers: 0=Sun .. 6=Sat. Times are minutes after midnight IST.

const workflowCandidates = [
  typeof __dirname !== 'undefined'
    ? path.resolve(__dirname, '../../../.github/workflows/job-source-sync.yml')
    : '',
  path.resolve(process.cwd(), '../.github/workflows/job-source-sync.yml'),
  path.resolve(process.cwd(), '.github/workflows/job-source-sync.yml'),
].filter(Boolean);
const workflowPath = workflowCandidates.find((p) => fs.existsSync(p)) ?? workflowCandidates[0];

function expandField(field: string, min: number, max: number): number[] {
  const values = new Set<number>();
  for (const part of field.split(',')) {
    const [range, stepRaw] = part.split('/');
    const step = stepRaw ? Number(stepRaw) : 1;
    let lo = min;
    let hi = max;
    if (range !== '*') {
      if (range.includes('-')) {
        const [a, b] = range.split('-').map(Number);
        lo = a;
        hi = b;
      } else {
        lo = hi = Number(range);
      }
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return [...values].sort((a, b) => a - b);
}

/** All (istDay, istMinutes) slots the workflow cron fires at. */
function cronSlotsIst(): Set<string> {
  const yaml = fs.readFileSync(workflowPath, 'utf8');
  const crons = [...yaml.matchAll(/-\s*cron:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.ok(crons.length > 0, 'no cron entries found in workflow');
  const slots = new Set<string>();
  for (const cron of crons) {
    const [minute, hour, dom, month, dow] = cron.trim().split(/\s+/);
    assert.strictEqual(dom, '*', `day-of-month must be * in ${cron}`);
    assert.strictEqual(month, '*', `month must be * in ${cron}`);
    for (const d of expandField(dow, 0, 6)) {
      for (const h of expandField(hour, 0, 23)) {
        for (const m of expandField(minute, 0, 59)) {
          const istTotal = h * 60 + m + 330; // UTC -> IST (+5:30)
          const istDay = (d + Math.floor(istTotal / 1440)) % 7;
          slots.add(`${istDay}:${istTotal % 1440}`);
        }
      }
    }
  }
  return slots;
}

function windowSlots(day: number, from: string, to: string, out: Set<string>): void {
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  for (let t = toMin(from); t <= toMin(to); t += 30) out.add(`${day}:${t}`);
}

function expectedSlotsIst(): Set<string> {
  const out = new Set<string>();
  // Mon-Thu: 05:00 cleanup, 08:30-12:00, 12:30-14:30, 18:30-22:00
  for (const day of [1, 2, 3, 4]) {
    out.add(`${day}:${5 * 60}`);
    windowSlots(day, '08:30', '12:00', out);
    windowSlots(day, '12:30', '14:30', out);
    windowSlots(day, '18:30', '22:00', out);
  }
  // Fri: same morning/lunch, evening ends 21:00
  out.add(`5:${5 * 60}`);
  windowSlots(5, '08:30', '12:00', out);
  windowSlots(5, '12:30', '14:30', out);
  windowSlots(5, '18:30', '21:00', out);
  // Sat: 10:00, 12:00, 16:00, 19:00
  for (const t of ['10:00', '12:00', '16:00', '19:00']) {
    const [h, m] = t.split(':').map(Number);
    out.add(`6:${h * 60 + m}`);
  }
  // Sun: 11:00, 16:00, 18:30-21:30
  out.add(`0:${11 * 60}`);
  out.add(`0:${16 * 60}`);
  windowSlots(0, '18:30', '21:30', out);
  return out;
}

describe('Job sync schedule (IST peak-hours pattern)', () => {
  it('workflow cron maps exactly to the approved IST windows', () => {
    const actual = cronSlotsIst();
    const expected = expectedSlotsIst();
    const fmt = (s: string) => {
      const [d, t] = s.split(':').map(Number);
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return `${days[d]} ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')} IST`;
    };
    const missing = [...expected].filter((s) => !actual.has(s)).map(fmt);
    const extra = [...actual].filter((s) => !expected.has(s)).map(fmt);
    assert.deepStrictEqual(missing, [], `missing sync slots: ${missing.join(', ')}`);
    assert.deepStrictEqual(extra, [], `unexpected sync slots: ${extra.join(', ')}`);
    assert.strictEqual(actual.size, expected.size);
  });

  it('keeps manual workflow_dispatch', () => {
    const yaml = fs.readFileSync(workflowPath, 'utf8');
    assert.match(yaml, /workflow_dispatch:/);
  });
});
