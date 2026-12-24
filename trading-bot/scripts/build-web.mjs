#!/usr/bin/env node
/**
 * Membundel modul inti murni (tanpa modul Node.js) menjadi satu file classic script
 * untuk WebView Android: android/app/src/main/assets/www/core.bundle.js
 *
 * Hasil akhir: window.TradingCore berisi seluruh API (indikator, momentum, strategi,
 * risiko, backtest, scanner, data inti). Tidak ada akses jaringan/file di bundle.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CORE_MODULES = [
  'dataCore.js',
  'indicators.js',
  'resample.js',
  'marketFeed.js',
  'momentum.js',
  'strategies.js',
  'risk.js',
  'backtest.js',
  'paperCore.js',
  'scanner.js',
];
export const BUNDLE_OUTPUT = path.join(PROJECT_ROOT, 'android', 'app', 'src', 'main', 'assets', 'www', 'core.bundle.js');

function transformModule(fileName) {
  const source = fs.readFileSync(path.join(PROJECT_ROOT, 'src', fileName), 'utf8');
  if (/from\s+['"]node:/.test(source)) {
    throw new Error(`${fileName} memakai modul Node.js dan tidak boleh masuk bundle WebView.`);
  }
  const exportNames = [];

  let body = source.replace(
    /^import\s*\{([\s\S]*?)\}\s*from\s*['"]\.\/([\w.-]+)['"];?[ \t]*$/gm,
    (_match, names, fromModule) => `const {${names}} = __require('${fromModule}');`,
  );
  body = body.replace(/^export\s+(function|const)\s+([A-Za-z_$][\w$]*)/gm, (_match, kind, name) => {
    exportNames.push(name);
    return `${kind} ${name}`;
  });

  if (/^\s*import\s/m.test(body)) {
    throw new Error(`${fileName} memiliki sintaks import yang belum didukung bundler.`);
  }
  if (/^\s*export\s/m.test(body)) {
    throw new Error(`${fileName} memiliki sintaks export yang belum didukung bundler (hanya export function/const).`);
  }
  if (!exportNames.length) throw new Error(`${fileName} tidak mengekspor apa pun.`);

  return (
    `__define(${JSON.stringify(fileName)}, function () {\n` +
    `${body.trim()}\n` +
    `return { ${exportNames.join(', ')} };\n` +
    `});\n`
  );
}

export function buildCoreBundleSource() {
  const modulesSource = CORE_MODULES.map(transformModule).join('\n');
  return (
    `/* Dibuat otomatis oleh scripts/build-web.mjs - jangan diedit manual. */\n` +
    `(function (global) {\n` +
    `'use strict';\n` +
    `var __factories = {};\n` +
    `var __cache = {};\n` +
    `function __define(name, factory) { __factories[name] = factory; }\n` +
    `function __require(name) {\n` +
    `  if (Object.prototype.hasOwnProperty.call(__cache, name)) return __cache[name];\n` +
    `  var factory = __factories[name];\n` +
    `  if (!factory) throw new Error('Modul tidak ditemukan: ' + name);\n` +
    `  var exports = factory();\n` +
    `  __cache[name] = exports;\n` +
    `  return exports;\n` +
    `}\n` +
    modulesSource +
    `\nvar api = {};\n` +
    `var order = ${JSON.stringify(CORE_MODULES)};\n` +
    `order.forEach(function (name) {\n` +
    `  var mod = __require(name);\n` +
    `  Object.keys(mod).forEach(function (key) { api[key] = mod[key]; });\n` +
    `});\n` +
    `api.__modules = order.slice();\n` +
    `global.TradingCore = api;\n` +
    `})(typeof window !== 'undefined' ? window : globalThis);\n`
  );
}

export function writeCoreBundle() {
  const source = buildCoreBundleSource();
  fs.mkdirSync(path.dirname(BUNDLE_OUTPUT), { recursive: true });
  fs.writeFileSync(BUNDLE_OUTPUT, source, 'utf8');
  return { output: BUNDLE_OUTPUT, bytes: Buffer.byteLength(source, 'utf8') };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = writeCoreBundle();
  console.log(`Bundle inti ditulis: ${path.relative(PROJECT_ROOT, result.output)} (${result.bytes} byte, ${CORE_MODULES.length} modul)`);
  const check = fs.readFileSync(result.output, 'utf8');
  if (/\bimport\s+[\w{*]/.test(check) || /\bexport\s+(function|const)\b/.test(check)) {
    console.error('Bundle masih memuat sintaks import/export.');
    process.exit(1);
  }
}
