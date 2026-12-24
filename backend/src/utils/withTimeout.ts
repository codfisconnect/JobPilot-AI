/**
 * Race a promise against a hard deadline. The underlying work is not
 * cancelled (fetch calls carry their own timeouts), but the caller is
 * released so one hung board cannot stall a bulk batch forever
 * (Virtusa sat in DISCOVERING >1h in batch 2A, 24 Dec 2026).
 */
export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`)),
      timeoutMs
    );
    if (typeof timer.unref === 'function') timer.unref();
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Per-source discovery budget for bulk/queue onboarding (env-tunable). */
export function discoveryTimeoutMs(): number {
  const fromEnv = Number(process.env.DISCOVERY_SOURCE_TIMEOUT_MS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 8 * 60 * 1000;
}
