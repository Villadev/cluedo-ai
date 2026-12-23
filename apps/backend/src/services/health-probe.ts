/** On-demand persistence probe; no background queries or OpenAI calls. */
export function createHealthProbe(check: () => Promise<void>, timeoutMs = 4000) {
  let inFlight: Promise<boolean> | undefined;
  let previous: boolean | undefined;
  let cached: { healthy: boolean; expiresAt: number } | undefined;

  const observe = (healthy: boolean): boolean => {
    if (healthy !== previous) {
      if (!healthy) console.warn('[HEALTH] persistencia_no_disponible');
      else if (previous === false) console.info('[HEALTH] persistencia_recuperada');
      previous = healthy;
    }
    return healthy;
  };

  return (): Promise<boolean> => {
    if (inFlight) return inFlight;
    if (cached && Date.now() < cached.expiresAt) return Promise.resolve(cached.healthy);

    // Keep the slot occupied even when the HTTP deadline expires. A slow query
    // must not cause another connection attempt for every incoming probe.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const query = Promise.resolve().then(check).then(() => true, () => false);
    const deadline = new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const result = Promise.race([query, deadline]).then(observe);
    inFlight = result;
    void query.then(async () => {
      clearTimeout(timer);
      const healthy = await result;
      cached = { healthy, expiresAt: Date.now() + 2000 };
      inFlight = undefined;
    });
    return result;
  };
}
