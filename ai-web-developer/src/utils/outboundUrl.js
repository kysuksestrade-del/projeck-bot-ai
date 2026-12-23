import dns from 'node:dns/promises';
import net from 'node:net';
import config from '../config/env.js';

/**
 * Mendeteksi alamat IP yang tidak boleh dihubungi oleh fitur pemeriksaan keluar
 * (loopback, private, link-local/metadata cloud, multicast, dokumentasi, dll).
 */
export function isPrivateAddress(address) {
  const raw = String(address ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!raw) return true;

  if (net.isIPv4(raw)) {
    const [a, b, c] = raw.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }

  if (net.isIPv6(raw)) {
    if (raw === '::' || raw === '::1') return true;
    // IPv4-mapped (::ffff:127.0.0.1) atau bentuk heksadesimal (::ffff:7f00:1).
    const mappedDotted = raw.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedDotted) return isPrivateAddress(mappedDotted[1]);
    const mappedHex = raw.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const high = parseInt(mappedHex[1], 16);
      const low = parseInt(mappedHex[2], 16);
      const v4 = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
      return isPrivateAddress(v4);
    }
    return (
      /^f[cd]/.test(raw) || // fc00::/7 unique local
      /^fe[89ab]/.test(raw) || // fe80::/10 link-local
      /^ff/.test(raw) || // multicast
      /^2001:db8:/.test(raw) || // dokumentasi
      /^100::/.test(raw) || // discard
      /^2001:10:/.test(raw) || // orchid
      /^2002:/.test(raw) // 6to4 (bisa membungkus IPv4 privat)
    );
  }

  // Hostname aneh yang bukan IP dianggap tidak aman untuk di-resolve langsung.
  return true;
}

function defaultResolveHost(host) {
  return dns.lookup(host, { all: true, verbatim: true });
}

/**
 * Validasi URL tujuan sebelum melakukan request HTTP keluar (mencegah SSRF).
 * - Hanya http/https, tanpa kredensial di URL.
 * - Origin aplikasi sendiri (APP_BASE_URL) selalu diizinkan untuk health check internal.
 * - Host lain harus mengarah ke alamat IP publik (bukan loopback/privat/metadata cloud).
 */
export async function validateOutboundUrl(rawUrl, { allowSelf = true, resolveHost = defaultResolveHost } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('URL tujuan wajib diisi.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL tujuan tidak valid.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Hanya URL http/https yang diizinkan.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL tujuan tidak boleh berisi kredensial.');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new Error('Host URL tujuan tidak valid.');

  if (allowSelf) {
    try {
      const base = new URL(config.appBaseUrl);
      const baseHost = base.hostname.replace(/^\[|\]$/g, '');
      const loopback = ['localhost', '127.0.0.1', '::1'];
      const sameSelfOrigin =
        parsed.origin === base.origin ||
        (parsed.protocol === base.protocol &&
          parsed.port === base.port &&
          loopback.includes(baseHost.toLowerCase()) &&
          loopback.includes(host.toLowerCase()));
      if (sameSelfOrigin) return parsed;
    } catch {
      // APP_BASE_URL invalid sudah ditolak saat konfigurasi dimuat.
    }
  }

  if (host.toLowerCase() === 'localhost' || host.toLowerCase().endsWith('.localhost')) {
    throw new Error('Host lokal tidak diizinkan.');
  }

  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error('Alamat IP internal/privat tidak diizinkan.');
    return parsed;
  }

  let records;
  try {
    records = await resolveHost(host);
  } catch {
    throw new Error('Host tujuan tidak dapat di-resolve.');
  }
  const list = Array.isArray(records) ? records : records ? [records] : [];
  if (!list.length) throw new Error('Host tujuan tidak ditemukan.');
  if (list.some((record) => isPrivateAddress(record?.address))) {
    throw new Error('Host tujuan mengarah ke alamat IP internal/privat.');
  }

  return parsed;
}
