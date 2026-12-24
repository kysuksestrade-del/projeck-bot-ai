import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = path.join(ROOT, 'android', 'app', 'src', 'main');
const WWW = path.join(ANDROID, 'assets', 'www');

function read(...parts) {
  return fs.readFileSync(path.join(...parts), 'utf8');
}

describe('Proyek APK Android (WebView offline)', () => {
  test('Manifest tanpa izin INTERNET dan activity utama exported', () => {
    const manifest = read(ANDROID, 'AndroidManifest.xml');
    assert.doesNotMatch(manifest, /uses-permission/);
    assert.doesNotMatch(manifest, /android\.permission\.INTERNET/);
    assert.match(manifest, /android:name="\.MainActivity"/);
    assert.match(manifest, /android:exported="true"/);
    assert.match(manifest, /package="com\.local\.tradingbot"/);
    assert.match(manifest, /android:usesCleartextTraffic="false"/);
  });

  test('MainActivity memuat aset lokal tanpa jembatan JS berbahaya', () => {
    const java = read(ANDROID, 'java', 'com', 'local', 'tradingbot', 'MainActivity.java');
    assert.match(java, /file:\/\/\/android_asset\/www\/index\.html/);
    assert.match(java, /onShowFileChooser/);
    assert.doesNotMatch(java, /addJavascriptInterface/);
    assert.doesNotMatch(java, /setAllowUniversalAccessFromFileURLs\(true\)/);
    assert.doesNotMatch(java, /setAllowFileAccessFromFileURLs\(true\)/);
  });

  test('Aset web lokal: tanpa URL jaringan dan memakai API engine bundle', () => {
    for (const file of ['index.html', 'styles.css', 'app.js']) {
      const content = read(WWW, file);
      assert.doesNotMatch(content, /https?:\/\//, `${file} tidak boleh memuat URL jaringan`);
      assert.doesNotMatch(content, /\bfetch\s*\(|XMLHttpRequest/, `${file} tidak boleh melakukan request jaringan`);
    }
    const html = read(WWW, 'index.html');
    assert.match(html, /<script src="core\.bundle\.js"><\/script>/);
    assert.match(html, /<script src="app\.js"><\/script>/);
    for (const id of ['bt-run', 'scan-run', 'paper-run', 'paper-reset', 'data-apply', 'data-file', 'bt-strategy', 'paper-strategy']) {
      assert.match(html, new RegExp(`id="${id}"`), `elemen #${id} hilang`);
    }
    const app = read(WWW, 'app.js');
    assert.match(app, /Core\.runBacktest/);
    assert.match(app, /Core\.scanAllStrategies/);
    assert.match(app, /Core\.replayPaperAccount/);
    assert.match(app, /Core\.parseCsvCandles/);
    assert.match(app, /localStorage/);
  });

  test('Script build APK tersedia dan memakai signing + verifikasi', () => {
    const script = read(ROOT, 'scripts', 'build-apk.ps1');
    assert.match(script, /aapt2/);
    assert.match(script, /d8\.jar/);
    assert.match(script, /zipalign/);
    assert.match(script, /apksignerJar.*sign/s);
    assert.match(script, /apksignerJar.*verify/s);
    assert.match(script, /TradingBot-debug\.apk/);
    assert.match(read(ROOT, 'package.json'), /"build:apk"/);
    assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'make-icon.mjs')));
  });
});
