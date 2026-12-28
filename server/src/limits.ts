import type { IncomingHttpHeaders } from 'node:http';

/** Counts events per key in fixed time windows. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private limit: number,
    private windowMs: number,
  ) {}

  allow(key: string, now = Date.now()): boolean {
    const hit = this.hits.get(key);
    if (hit && hit.resetAt > now) {
      hit.count += 1;
      return hit.count <= this.limit;
    }
    if (this.hits.size > 10_000) {
      for (const [k, h] of this.hits) if (h.resetAt <= now) this.hits.delete(k);
    }
    this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
    return true;
  }
}

/**
 * Identifies a visitor for rate limiting. Behind a host's proxy every connection comes from the
 * proxy, so the host's own header is used, but only when configured: visitors could fake it.
 */
export function clientKey(
  headers: IncomingHttpHeaders,
  socketAddress: string | undefined,
  ipHeader: string | undefined,
): string {
  const header = ipHeader ? headers[ipHeader.toLowerCase()] : undefined;
  const ip = (Array.isArray(header) ? header[0] : header)?.trim() || socketAddress || 'unknown';
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1);
  // One home connection owns a whole IPv6 /64 block
  return ip.split(':').slice(0, 4).join(':');
}
