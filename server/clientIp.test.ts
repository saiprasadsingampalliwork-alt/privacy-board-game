import { describe, expect, it } from 'vitest';
import { hopsFromEnv, resolveClientIp } from './clientIp';

describe('resolveClientIp', () => {
  it('ignores the header with no trusted proxy', () => {
    expect(resolveClientIp('10.0.0.1', '6.6.6.6', 0)).toBe('10.0.0.1');
  });
  it('takes the entry the single trusted proxy added, not what the client claimed', () => {
    // client sent "1.2.3.4" itself; Render appended the real peer 9.9.9.9
    expect(resolveClientIp('10.0.0.1', '1.2.3.4, 9.9.9.9', 1)).toBe('9.9.9.9');
  });
  it('a faked header cannot change the result', () => {
    expect(resolveClientIp('10.0.0.1', '1.1.1.1, 2.2.2.2, 9.9.9.9', 1)).toBe('9.9.9.9');
  });
  it('counts hops from the right', () => {
    expect(resolveClientIp('10.0.0.1', 'fake, 9.9.9.9, 172.16.0.5', 2)).toBe('9.9.9.9');
  });
  it('falls back to the peer when the chain is shorter than the hops, or missing', () => {
    expect(resolveClientIp('10.0.0.1', '9.9.9.9', 2)).toBe('10.0.0.1');
    expect(resolveClientIp('10.0.0.1', undefined, 1)).toBe('10.0.0.1');
  });
  it('rejects junk and handles IPv6 and repeated headers', () => {
    expect(resolveClientIp('10.0.0.1', 'x, <script>', 1)).toBe('10.0.0.1');
    expect(resolveClientIp('10.0.0.1', '2001:db8::1', 1)).toBe('2001:db8::1');
    expect(resolveClientIp('10.0.0.1', ['1.1.1.1', '9.9.9.9'], 1)).toBe('9.9.9.9');
  });
  it('reads hops from the environment safely', () => {
    expect(hopsFromEnv({ TRUST_PROXY_HOPS: '1' })).toBe(1);
    expect(hopsFromEnv({})).toBe(0);
    expect(hopsFromEnv({ TRUST_PROXY_HOPS: 'abc' })).toBe(0);
    expect(hopsFromEnv({ TRUST_PROXY_HOPS: '99' })).toBe(0);
  });
});
