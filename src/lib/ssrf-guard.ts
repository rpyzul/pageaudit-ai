import dns from 'node:dns/promises';
import net from 'node:net';

export class SsrfBlockedError extends Error {
  readonly code: 'SSRF_BLOCKED' | 'INVALID_URL';
  readonly status: number;

  constructor(
    code: 'SSRF_BLOCKED' | 'INVALID_URL',
    message: string,
    status = 400,
  ) {
    super(message);
    this.name = 'SsrfBlockedError';
    this.code = code;
    this.status = status;
  }
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'ip6-localhost',
  'ip6-loopback',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && parts[2] === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // multicast & reserved

  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().split('%')[0].toLowerCase();
  const family = net.isIP(ip);

  if (family === 4) {
    return isPrivateIpv4(ip);
  }

  if (family !== 6) {
    return true;
  }

  if (ip === '::' || ip === '::1') {
    return true;
  }

  // IPv4-mapped IPv6 in dotted form: ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isPrivateIpv4(tail);
    }
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const high = Number.parseInt(hexParts[0], 16);
      const low = Number.parseInt(hexParts[1], 16);
      if (Number.isFinite(high) && Number.isFinite(low)) {
        const ipv4 = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
        return isPrivateIpv4(ipv4);
      }
    }
    return true;
  }

  // Unique local (fc00::/7 -> fc.. or fd..), link-local (fe80::/10), multicast (ff00::/8)
  if (
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe8') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb') ||
    ip.startsWith('ff')
  ) {
    return true;
  }

  return false;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  options?: { lookup?: DnsLookupFn },
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SsrfBlockedError('INVALID_URL', 'Please enter a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfBlockedError(
      'SSRF_BLOCKED',
      'Only public http:// and https:// URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError(
      'SSRF_BLOCKED',
      'URLs containing embedded credentials are not allowed.',
    );
  }

  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!cleanHost) {
    throw new SsrfBlockedError('INVALID_URL', 'URL must include a hostname.');
  }

  if (
    BLOCKED_HOSTNAMES.has(cleanHost) ||
    cleanHost.endsWith('.localhost') ||
    cleanHost.endsWith('.local') ||
    cleanHost.endsWith('.internal')
  ) {
    throw new SsrfBlockedError(
      'SSRF_BLOCKED',
      'Blocked local or internal hostname for security (SSRF protection).',
    );
  }

  if (net.isIP(cleanHost) !== 0) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new SsrfBlockedError(
        'SSRF_BLOCKED',
        'Blocked private or reserved IP address for security (SSRF protection).',
      );
    }
    return parsed;
  }

  const lookupFn: DnsLookupFn =
    options?.lookup ??
    ((hostname, opts) => dns.lookup(hostname, opts));

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(cleanHost, { all: true });
  } catch {
    throw new SsrfBlockedError(
      'SSRF_BLOCKED',
      'Could not verify public DNS resolution for this hostname.',
    );
  }

  if (!records || records.length === 0) {
    throw new SsrfBlockedError(
      'SSRF_BLOCKED',
      'Hostname did not resolve to any public IP address.',
    );
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new SsrfBlockedError(
        'SSRF_BLOCKED',
        'Hostname resolves to a private or reserved IP address (SSRF protection).',
      );
    }
  }

  return parsed;
}
