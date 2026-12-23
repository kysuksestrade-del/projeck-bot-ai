/**
 * Utilitas efek "sedang mengetik" untuk balasan bot WhatsApp.
 * Fungsi murni agar durasi jeda dapat diuji tanpa koneksi WhatsApp.
 */

export function computeTypingDelayMs(text, typing = {}) {
  if (!typing || typing.enabled === false) return 0;
  const length = String(text ?? '').length;
  const msPerChar = Math.max(0, Number(typing.msPerChar) || 0);
  const minMs = Math.max(0, Number(typing.minMs) || 0);
  const maxMs = Math.max(minMs, Number(typing.maxMs) || minMs);
  return Math.max(minMs, Math.min(maxMs, Math.round(length * msPerChar)));
}

export function sleep(ms) {
  const duration = Math.max(0, Number(ms) || 0);
  return new Promise((resolve) => setTimeout(resolve, duration));
}
