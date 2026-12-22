export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
}

const MAX_TRACKED_KEYS_PER_BUCKET = 2000;
const buckets = new Map<string, Map<string, number[]>>();

/**
 * Извлекает IP клиента строго из заголовка `x-real-ip`, который принудительно
 * перезаписывается Nginx (`proxy_set_header X-Real-IP $remote_addr;`).
 * Заголовки Vercel/Cloudflare и клиентский `x-forwarded-for` игнорируются
 * для защиты от спуфинга и обхода rate-limit.
 */
export function getClientIp(request: Request): string {
  const raw = request.headers.get("x-real-ip");
  if (raw) {
    const first = raw.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "local";
}

function getBucket(name: string): Map<string, number[]> {
  let store = buckets.get(name);
  if (!store) {
    store = new Map<string, number[]>();
    buckets.set(name, store);
  }
  return store;
}

function pruneBucket(store: Map<string, number[]>, cutoff: number): void {
  for (const [key, timestamps] of store.entries()) {
    const active = timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      store.delete(key);
    } else {
      store.set(key, active);
    }
  }
}

export function checkRateLimit(
  bucketName: string,
  key: string,
  config: RateLimitConfig,
  now: number = Date.now()
): RateLimitResult {
  const store = getBucket(bucketName);
  const cutoff = now - config.windowMs;

  if (!store.has(key) && store.size >= MAX_TRACKED_KEYS_PER_BUCKET) {
    pruneBucket(store, cutoff);
    if (store.size >= MAX_TRACKED_KEYS_PER_BUCKET) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) {
        store.delete(oldestKey);
      }
    }
  }

  const prev = store.get(key) ?? [];
  const active = prev.filter((ts) => ts > cutoff);

  if (active.length >= config.maxRequests) {
    const oldest = active[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + config.windowMs - now) / 1000)
    );
    store.set(key, active);
    return {
      allowed: false,
      remaining: 0,
      limit: config.maxRequests,
      retryAfterSeconds,
    };
  }

  active.push(now);
  store.set(key, active);

  return {
    allowed: true,
    remaining: config.maxRequests - active.length,
    limit: config.maxRequests,
    retryAfterSeconds: 0,
  };
}

export function clearRateLimitKey(bucketName: string, key: string): void {
  buckets.get(bucketName)?.delete(key);
}

export function resetAllRateLimits(): void {
  buckets.clear();
}
