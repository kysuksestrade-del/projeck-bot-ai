process.env.NODE_ENV = 'test';
process.env.WHATSAPP_WEB_ENABLED = 'false';

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';

let app;
let closeDatabase;

before(async () => {
  const appModule = await import('../src/app.js');
  const databaseModule = await import('../src/config/database.js');

  app = appModule.default;
  closeDatabase = databaseModule.closeDatabase;
});

after(async () => {
  await closeDatabase();
});

describe('API foundation', () => {
  test('GET / mengembalikan informasi service', async () => {
    const response = await request(app).get('/');

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.health, '/api/health');
    assert.equal(response.headers['x-powered-by'], undefined);
    assert.match(response.headers['content-type'], /application\/json/);
  });

  test('GET /api/health mengembalikan status ok dan database terhubung', async () => {
    const response = await request(app).get('/api/health');

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.status, 'ok');
    assert.equal(response.body.data.database.status, 'connected');
    assert.equal(typeof response.body.data.timestamp, 'string');
    // Output publik diminimalkan: detail internal tidak boleh bocor.
    assert.equal(response.body.data.environment, undefined);
    assert.equal(response.body.data.uptimeSeconds, undefined);
    assert.equal(response.body.data.database.responseTimeMs, undefined);
    assert.equal(response.body.data.database.error, undefined);
  });

  test('endpoint tidak dikenal mengembalikan 404 JSON', async () => {
    const response = await request(app).get('/api/tidak-ada');

    assert.equal(response.status, 404);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 404);
    assert.match(response.body.error.message, /tidak ditemukan/);
  });

  test('body JSON tidak valid mengembalikan 400', async () => {
    const response = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"tidak_valid":');

    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, 400);
    assert.equal(response.body.error.message, 'Format JSON tidak valid.');
  });
});
