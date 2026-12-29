/**
 * Works out which address to rate-limit.
 *
 * Behind a proxy, the socket's own address is the proxy's. X-Forwarded-For lists the chain, but a
 * client can send its own copy of that header, and proxies APPEND to it. So the left side is
 * attacker-controlled and only entries added by our own proxies (the right side) can be believed.
 *
 * `trustedHops` is how many proxies sit in front of us (Render: 1). The client is the entry that
 * the outermost trusted proxy added: counting from the right, position `trustedHops`.
 * With 0 hops the header is ignored entirely.
 */
export function resolveClientIp(peerAddress: string, forwardedFor: string | string[] | undefined, trustedHops: number): string {
  if (!Number.isInteger(trustedHops) || trustedHops <= 0) return peerAddress;
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
  const chain = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Fewer entries than proxies means the request did not come through them: do not trust the header.
  if (chain.length < trustedHops) return peerAddress;
  const ip = chain[chain.length - trustedHops]!;
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : peerAddress; // reject junk so it cannot pollute limiter keys
}

export function hopsFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.TRUST_PROXY_HOPS ?? 0);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 0;
}
