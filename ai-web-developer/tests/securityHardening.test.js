process.env.NODE_ENV = 'test';
process.env.WHATSAPP_WEB_ENABLED = 'false';
process.env.WHATSAPP_APP_SECRET = '';
process.env.WHATSAPP_ALLOW_UNSIGNED_WEBHOOK = 'false';
process.env.CORS_ORIGIN = '';

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import request from 'supertest';

let app;
let closeDatabase;
let config;
let createRateLimiter;
let validateOutboundUrl;
let isPrivateAddress;

before(async () => {
  ({ default: config } = await import('../src/config/env.js'));
  ({ createRateLimiter } = await import('../src/middleware/rateLimit.js'));
  ({ validateOutboundUrl, isPrivateAddress } = await import('../src/utils/outboundUrl.js'));
  ({ default: app } = await import('../src/app.js'));
  ({ closeDatabase } = await import('../src/config/database.js'));
});

after(async () => {
  await closeDatabase();
});

describe('Security hardening: header, CORS, rate limit, SSRF', () => {
  test('header keamanan aktif (CSP, nosniff, anti-clickjacking, tanpa x-powered-by)', async () => {
    const response = await request(app).get('/');
    assert.equal(response.status, 200);
    assert.equal(response.headers['x-powered-by'], undefined);
    assert.match(response.headers['content-security-policy'] || '', /default-src 'self'/);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.ok(response.headers['x-frame-options']);
  });

  test('dashboard admin memakai Cache-Control no-store dan X-Robots-Tag noindex', async () => {
    const response = await request(app).get('/admin/');
    assert.equal(response.status, 200);
    assert.match(response.headers['cache-control'] || '', /no-store/);
    assert.match(response.headers['x-robots-tag'] || '', /noindex/);
  });

  test('CORS wildcard tidak dikirim untuk origin asing secara default', async () => {
    const response = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.equal(config.corsOrigins.length, 0);
  });

  test('rate limiter mengembalikan 429 JSON setelah batas terlampaui', async () => {
    const limitedApp = express();
    limitedApp.get(
      '/limited',
      createRateLimiter({ windowMs: 60000, limit: 2, message: 'Terlalu banyak permintaan uji.' }),
      (req, res) => res.json({ ok: true }),
    );

    const first = await request(limitedApp).get('/limited');
    const second = await request(limitedApp).get('/limited');
    const third = await request(limitedApp).get('/limited');

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(third.status, 429);
    assert.equal(third.body.success, false);
    assert.equal(third.body.error.code, 429);
    assert.match(third.body.error.message, /Terlalu banyak/);
    assert.ok(Object.keys(third.headers).some((name) => name.toLowerCase().includes('ratelimit')));
  });

  test('deteksi alamat IP privat/loopback/metadata', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::',
      'fc00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ]) {
      assert.equal(isPrivateAddress(ip), true, `${ip} harus dianggap privat`);
    }
    assert.equal(isPrivateAddress('8.8.8.8'), false);
    assert.equal(isPrivateAddress('93.184.216.34'), false);
    assert.equal(isPrivateAddress('2606:2800:220:1:248:1893:25c8:1946'), false);
  });

  test('validateOutboundUrl menolak skema berbahaya, kredensial, dan alamat internal', async () => {
    const blocked = [
      'file:///etc/passwd',
      'ftp://example.com/file',
      'http://user:pass@example.com/',
      'http://127.0.0.1:3306/',
      'http://10.0.0.5/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/',
      'http://localhost:3306/',
    ];
    for (const url of blocked) {
      await assert.rejects(() => validateOutboundUrl(url), undefined, `${url} seharusnya ditolak`);
    }
  });

  test('validateOutboundUrl mengizinkan origin aplikasi sendiri (health check internal)', async () => {
    const url = `${config.appBaseUrl}/api/health`;
    const parsed = await validateOutboundUrl(url);
    assert.equal(parsed.pathname, '/api/health');
  });

  test('validateOutboundUrl menolak hostname yang di-resolve ke IP privat (anti DNS rebinding)', async () => {
    await assert.rejects(
      () =>
        validateOutboundUrl('https://rebind.example.test/', {
          resolveHost: async () => [{ address: '127.0.0.1', family: 4 }],
        }),
      undefined,
      'host yang resolve ke loopback harus ditolak',
    );

    const parsed = await validateOutboundUrl('https://public.example.test/', {
      resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    assert.equal(parsed.hostname, 'public.example.test');
  });
});
