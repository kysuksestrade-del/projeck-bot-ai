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

describe('Proyek APK Android (WebView + data pasar nyata)', () => {
  test('Manifest: izin INTERNET saja, activity utama exported, tanpa cleartext', () => {
    const manifest = read(ANDROID, 'AndroidManifest.xml');
    const permissions = manifest.match(/<uses-permission\b[^>]*>/g) || [];
    assert.equal(permissions.length, 1, 'hanya boleh ada satu uses-permission');
    assert.match(permissions[0], /android\.permission\.INTERNET/);
    assert.match(manifest, /android:name="\.MainActivity"/);
    assert.match(manifest, /android:exported="true"/);
    assert.match(manifest, /package="com\.local\.tradingbot"/);
    assert.match(manifest, /android:usesCleartextTraffic="false"/);
    assert.doesNotMatch(manifest, /usesCleartextTraffic="true"/);
  });

  test('MainActivity: aset lokal + bridge pasar terbatas, tanpa jembatan berbahaya/log rahasia', () => {
    const java = read(ANDROID, 'java', 'com', 'local', 'tradingbot', 'MainActivity.java');
    assert.match(java, /file:\/\/\/android_asset\/www\/index\.html/);
    assert.match(java, /onShowFileChooser/);
    assert.doesNotMatch(java, /setAllowUniversalAccessFromFileURLs\(true\)/);
    assert.doesNotMatch(java, /setAllowFileAccessFromFileURLs\(true\)/);
    assert.doesNotMatch(java, /\bhttp:\/\//, 'tidak boleh ada URL HTTP cleartext');
    assert.doesNotMatch(java, /android\.util\.Log|System\.out|System\.err|printStackTrace/, 'tidak boleh mencetak log/exception mentah');
    assert.doesNotMatch(java, /setWebContentsDebuggingEnabled\(true\)/, 'WebView debugging tidak boleh aktif di APK final');
    assert.doesNotMatch(java, /setAllowFileAccessFromFileURLs\(true\)|setAllowUniversalAccessFromFileURLs\(true\)/);

    // Bridge hanya satu method @JavascriptInterface dengan parameter aman (bukan URL bebas).
    const jsInterfaces = java.match(/@JavascriptInterface/g) || [];
    assert.equal(jsInterfaces.length, 1, 'hanya satu method bridge yang diekspos');
    assert.match(java, /@JavascriptInterface\s+public void fetchMarket\(final String requestId, final String provider, final String symbol, final String interval, final String apiKey\)/);
    assert.match(java, /addJavascriptInterface\(new MarketBridge\(\), "TradingNative"\)/);
    assert.match(java, /REQUEST_ID_PATTERN\.matcher/);
    assert.match(java, /YAHOO_SYMBOL_PATTERN\.matcher/);
    assert.match(java, /TWELVE_SYMBOL_PATTERN\.matcher/);
    assert.match(java, /API_KEY_PATTERN\.matcher/);
    assert.match(java, /setInstanceFollowRedirects\(false\)/);
    assert.match(java, /MAX_RESPONSE_BYTES/);
    assert.match(java, /CONNECT_TIMEOUT_MS/);
    assert.match(java, /READ_TIMEOUT_MS/);
    assert.match(java, /"query1\.finance\.yahoo\.com"/);
    assert.match(java, /"api\.twelvedata\.com"/);
    assert.match(java, /\/v8\/finance\/chart\//);
    assert.match(java, /\/time_series\?symbol=/);
    // Host tetap + konstruksi URL di Java; JS tidak boleh mengirim URL lengkap.
    assert.doesNotMatch(java, /new URL\(\s*(symbol|url\b|request|provider|apiKey|interval)/i);
    assert.match(java, /new URL\(urlString\)/);
    assert.doesNotMatch(java, /openConnection\(\)[\s\S]{0,80}getParameter/);
    assert.match(java, /removeJavascriptInterface\("TradingNative"\)/);
    assert.match(java, /\.shutdownNow\(\)/);
    assert.match(java, /onDestroy\(\)[\s\S]*shutdownNow\(\)/);
  });

  test('Aset web lokal: tanpa URL jaringan/fetch langsung dan memakai bridge + API bundle', () => {
    for (const file of ['index.html', 'styles.css', 'app.js']) {
      const content = read(WWW, file);
      assert.doesNotMatch(content, /https?:\/\//, `${file} tidak boleh memuat URL jaringan`);
      assert.doesNotMatch(content, /\bfetch\s*\(|XMLHttpRequest/, `${file} tidak boleh melakukan request jaringan langsung`);
    }
    const html = read(WWW, 'index.html');
    assert.match(html, /<script src="core\.bundle\.js"><\/script>/);
    assert.match(html, /<script src="app\.js"><\/script>/);
    for (const id of [
      'bt-run', 'scan-run', 'paper-run', 'paper-reset', 'data-apply', 'data-file', 'bt-strategy', 'paper-strategy',
      'data-realtime', 'rt-provider', 'rt-symbol', 'rt-apikey', 'rt-autorefresh', 'rt-refresh', 'rt-status', 'rt-key-clear', 'rt-key-wrap',
    ]) {
      assert.match(html, new RegExp(`id="${id}"`), `elemen #${id} hilang`);
    }
    const app = read(WWW, 'app.js');
    assert.match(app, /Core\.runBacktest/);
    assert.match(app, /Core\.scanAllStrategies/);
    assert.match(app, /Core\.replayPaperAccount/);
    assert.match(app, /Core\.parseCsvCandles/);
    assert.match(app, /Core\.MARKET_SYMBOLS/);
    assert.match(app, /Core\.MARKET_PROVIDERS/);
    assert.match(app, /Core\.buildMarketRequest/);
    assert.match(app, /Core\.parseMarketResponse/);
    assert.match(app, /window\.TradingNative/);
    assert.match(app, /__tradingMarketResponse/);
    assert.match(app, /tradingbot\.apikey\.v1/);
    assert.match(app, /localStorage/);
    assert.doesNotMatch(app, /console\.(log|error|warn|info|debug)/, 'app tidak boleh mencetak log (risiko bocor API key)');
    assert.doesNotMatch(app, /apiKey\s*[:=][^;]{0,80}state\.prefs/, 'API key tidak boleh masuk objek preferensi yang disimpan/ditampilkan');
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
