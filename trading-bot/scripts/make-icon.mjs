#!/usr/bin/env node
/**
 * Membuat ikon launcher APK (PNG 192x192) tanpa dependency gambar eksternal.
 * Output: android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'mipmap-xxxhdpi', 'ic_launcher.png');

const SIZE = 192;
const pixels = new Uint8Array(SIZE * SIZE * 4);
const CORNER_RADIUS = 42;

function blend(x, y, r, g, b, a = 1) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || a <= 0) return;
  const i = (y * SIZE + x) * 4;
  const da = pixels[i + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA <= 0) return;
  pixels[i] = Math.round((r * a + pixels[i] * da * (1 - a)) / outA);
  pixels[i + 1] = Math.round((g * a + pixels[i + 1] * da * (1 - a)) / outA);
  pixels[i + 2] = Math.round((b * a + pixels[i + 2] * da * (1 - a)) / outA);
  pixels[i + 3] = Math.round(outA * 255);
}

function insideRounded(x, y, x0, y0, x1, y1, radius) {
  const cx = Math.min(Math.max(x, x0 + radius), x1 - radius);
  const cy = Math.min(Math.max(y, y0 + radius), y1 - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function roundedRect(x0, y0, x1, y1, radius, color) {
  for (let y = Math.floor(y0); y < Math.ceil(y1); y += 1) {
    for (let x = Math.floor(x0); x < Math.ceil(x1); x += 1) {
      if (insideRounded(x + 0.5, y + 0.5, x0, y0, x1, y1, radius)) {
        blend(x, y, color[0], color[1], color[2], 1);
      }
    }
  }
}

// Latar belakang gradien navy dengan sudut membulat.
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    if (!insideRounded(x + 0.5, y + 0.5, 0, 0, SIZE, SIZE, CORNER_RADIUS)) continue;
    const t = y / (SIZE - 1);
    blend(x, y, Math.round(22 - 11 * t), Math.round(35 - 17 * t), Math.round(59 - 27 * t), 1);
  }
}

// Garis tren naik halus di belakang candle.
for (let x = 30; x <= 162; x += 1) {
  const t = (x - 30) / 132;
  const y = 126 - t * 62 + Math.sin(t * Math.PI) * 6;
  for (let oy = -2; oy <= 2; oy += 1) {
    for (let ox = -2; ox <= 2; ox += 1) {
      if (ox * ox + oy * oy <= 6) {
        blend(Math.round(x + ox), Math.round(y + oy), 59, 130, 246, 0.55);
      }
    }
  }
}

// Candle: [centerX, wickTop, wickBottom, bodyTop, bodyBottom, naik?]
const candles = [
  [50, 72, 150, 88, 136, false],
  [76, 62, 142, 78, 122, true],
  [102, 48, 124, 62, 108, true],
  [128, 38, 100, 48, 86, true],
];
for (const [cx, wickTop, wickBottom, bodyTop, bodyBottom, up] of candles) {
  const color = up ? [34, 197, 94] : [239, 68, 68];
  roundedRect(cx - 2, wickTop, cx + 2, wickBottom, 2, color);
  roundedRect(cx - 8, bodyTop, cx + 8, bodyBottom, 3, color);
}

// Bingkai tipis.
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    if (!insideRounded(x + 0.5, y + 0.5, 1, 1, SIZE - 1, SIZE - 1, CORNER_RADIUS - 1)) continue;
    if (!insideRounded(x + 0.5, y + 0.5, 3, 3, SIZE - 3, SIZE - 3, CORNER_RADIUS - 3)) {
      blend(x, y, 96, 165, 250, 0.65);
    }
  }
}

// --- Encoder PNG minimal ---
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y += 1) {
  raw[y * (SIZE * 4 + 1)] = 0;
  Buffer.from(pixels.buffer, y * SIZE * 4, SIZE * 4).copy(raw, y * (SIZE * 4 + 1) + 1);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, png);
console.log(`Ikon ditulis: ${path.relative(ROOT, OUTPUT)} (${png.length} byte)`);
