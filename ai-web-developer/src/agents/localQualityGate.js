/**
 * Quality gate lokal (tanpa OpenAI) untuk memeriksa hasil generator template
 * sebelum file ditulis ke folder proyek dan dilaporkan ke admin.
 */

const REQUIRED_FILES = [
  'package.json',
  'README.md',
  'public/index.html',
  'public/styles.css',
  'public/app.js',
  'backend/server.js',
  'database/schema.sql',
  'tests/project.test.js',
];

function makeCheck(id, label, severity, ok, detail, { warnOnly = false } = {}) {
  return {
    id,
    label,
    severity,
    status: ok ? 'pass' : warnOnly ? 'warning' : 'fail',
    detail,
  };
}

function collectSecrets(files) {
  const patterns = [
    /sk-[A-Za-z0-9_-]{20,}/,
    /ghp_[A-Za-z0-9]{20,}/,
    /AKIA[0-9A-Z]{16}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  ];
  const hits = [];
  for (const [filePath, content] of Object.entries(files)) {
    const text = String(content ?? '');
    for (const pattern of patterns) {
      if (pattern.test(text)) hits.push(filePath);
    }
  }
  return [...new Set(hits)];
}

export function runLocalQualityGate(files = {}, { appType = 'company_profile' } = {}) {
  const map = files && typeof files === 'object' ? files : {};
  const read = (filePath) => String(map[filePath] ?? '');
  const html = read('public/index.html');
  const css = read('public/styles.css');
  const appJs = read('public/app.js');
  const backend = read('backend/server.js');
  const schema = read('database/schema.sql');
  const tests = read('tests/project.test.js');
  const packageJson = read('package.json');

  const checks = [];
  const missing = REQUIRED_FILES.filter((filePath) => !String(map[filePath] ?? '').trim());
  checks.push(
    makeCheck(
      'required-files',
      'Kelengkapan file proyek wajib',
      'Critical',
      missing.length === 0,
      missing.length === 0 ? `${REQUIRED_FILES.length} file wajib tersedia.` : `File hilang/kosong: ${missing.join(', ')}.`,
    ),
  );

  const dangerousJs = [];
  if (/\b(innerHTML|outerHTML)\b/.test(appJs)) dangerousJs.push('innerHTML/outerHTML');
  if (/\binsertAdjacentHTML\s*\(/.test(appJs)) dangerousJs.push('insertAdjacentHTML');
  if (/\b(?:eval|new\s+Function)\s*\(/.test(appJs) || /\b(?:eval|new\s+Function)\s*\(/.test(backend)) {
    dangerousJs.push('eval/new Function');
  }
  if (/\bdocument\.write\s*\(/.test(appJs)) dangerousJs.push('document.write');
  if (/\son[a-z]+\s*=\s*["']/i.test(html)) dangerousJs.push('inline event handler');
  if (/(?:href|src)\s*=\s*["']\s*javascript:/i.test(html)) dangerousJs.push('javascript: URL');
  checks.push(
    makeCheck(
      'xss-safe-rendering',
      'Render aman dari XSS (tanpa innerHTML/eval/event inline)',
      'High',
      dangerousJs.length === 0,
      dangerousJs.length === 0 ? 'Tidak ada pola render berisiko.' : `Pola berisiko ditemukan: ${dangerousJs.join(', ')}.`,
    ),
  );

  const secretHits = collectSecrets(map);
  checks.push(
    makeCheck(
      'no-secrets',
      'Tidak ada secret/kredensial di file proyek',
      'Critical',
      secretHits.length === 0,
      secretHits.length === 0 ? 'Tidak ada pola secret terdeteksi.' : `Pola secret ditemukan di: ${secretHits.join(', ')}.`,
    ),
  );

  const pathGuardOk =
    backend.includes('decodeURIComponent') &&
    backend.includes('path.resolve(publicDir') &&
    backend.includes('startsWith(publicDir') &&
    backend.includes('Path tidak valid');
  checks.push(
    makeCheck(
      'path-traversal',
      'Perlindungan path traversal pada server statis',
      'High',
      pathGuardOk,
      pathGuardOk ? 'Path di-decode aman, di-resolve, dan dibatasi di dalam public/.' : 'Guard path traversal tidak lengkap di backend/server.js.',
    ),
  );

  const backendHardeningOk =
    backend.includes('readJsonBody') &&
    /limit\s*=\s*\d+/.test(backend) &&
    backend.includes('X-Content-Type-Options') &&
    backend.includes('no-store') &&
    backend.includes('422');
  checks.push(
    makeCheck(
      'backend-hardening',
      'Hardening backend (batas body, header aman, validasi 422)',
      'High',
      backendHardeningOk,
      backendHardeningOk ? 'Batas body JSON, nosniff, no-store, dan validasi 422 tersedia.' : 'Hardening backend belum lengkap.',
    ),
  );

  const externalAssetMatch =
    /(?:src|href)\s*=\s*["']https?:\/\//i.test(html) ||
    /url\(\s*["']?https?:\/\//i.test(css) ||
    /@import\s+(?:url\()?\s*["']?https?:\/\//i.test(css);
  checks.push(
    makeCheck(
      'no-external-assets',
      'Tidak bergantung aset CDN/eksternal',
      'Medium',
      !externalAssetMatch,
      !externalAssetMatch ? 'Semua aset memakai path relatif/system font.' : 'Ditemukan referensi aset http(s) eksternal.',
    ),
  );

  const a11yMissing = [];
  if (!/<html[^>]*\blang=/i.test(html)) a11yMissing.push('lang');
  if (!/<meta[^>]*name=["']viewport["']/i.test(html)) a11yMissing.push('viewport');
  if (!/<main[\s>]/i.test(html)) a11yMissing.push('main');
  if (!/<label[^>]*\bfor=/i.test(html)) a11yMissing.push('label for');
  checks.push(
    makeCheck(
      'accessibility-basics',
      'Dasar aksesibilitas (lang, viewport, main, label)',
      'Medium',
      a11yMissing.length === 0,
      a11yMissing.length === 0 ? 'Elemen dasar aksesibilitas tersedia.' : `Belum ada: ${a11yMissing.join(', ')}.`,
    ),
  );

  const seoMissing = [];
  if (!/<title>\s*[^<\s][^<]*<\/title>/i.test(html)) seoMissing.push('title');
  if (!/<meta[^>]*name=["']description["'][^>]*content=["'][^"']+/i.test(html)) seoMissing.push('meta description');
  if (!/<h1[\s>]/i.test(html)) seoMissing.push('h1');
  checks.push(
    makeCheck(
      'seo-basics',
      'Dasar SEO (title, meta description, h1)',
      'Medium',
      seoMissing.length === 0,
      seoMissing.length === 0 ? 'Title, meta description, dan h1 tersedia.' : `Belum ada: ${seoMissing.join(', ')}.`,
    ),
  );

  let packageOk = false;
  try {
    const parsed = JSON.parse(packageJson);
    packageOk =
      parsed?.type === 'module' &&
      !parsed?.dependencies &&
      !parsed?.devDependencies &&
      parsed?.scripts?.start &&
      parsed?.scripts?.test;
  } catch {
    packageOk = false;
  }
  checks.push(
    makeCheck(
      'package-manifest',
      'package.json ESM tanpa dependency eksternal + script start/test',
      'Medium',
      packageOk,
      packageOk ? 'package.json valid dan mandiri.' : 'package.json tidak valid atau memiliki dependency eksternal.',
    ),
  );

  const schemaOk = schema.includes('utf8mb4') && schema.includes('ENGINE=InnoDB');
  checks.push(
    makeCheck(
      'database-schema',
      'Schema database utf8mb4 + InnoDB',
      'Medium',
      schemaOk,
      schemaOk ? 'Schema memakai charset utf8mb4 dan engine InnoDB.' : 'Schema belum memakai utf8mb4/InnoDB.',
    ),
  );

  const testsOk = tests.includes("from 'node:test'") && tests.includes("from 'node:assert/strict'") && tests.includes('createServer');
  checks.push(
    makeCheck(
      'generated-tests',
      'Pengujian otomatis proyek tersedia (node:test + assert/strict)',
      'Medium',
      testsOk,
      testsOk ? 'Test proyek memakai node:test dan menguji server.' : 'Test proyek tidak lengkap.',
    ),
  );

  const failed = checks.filter((check) => check.status === 'fail');
  const warnings = checks.filter((check) => check.status === 'warning');
  const passedCount = checks.filter((check) => check.status === 'pass').length;

  return {
    appType,
    passed: failed.length === 0,
    total: checks.length,
    passedCount,
    failedCount: failed.length,
    warningCount: warnings.length,
    checks,
  };
}

export function formatQualityGateLines(gate) {
  if (!gate) return [];
  return [
    `- Status: ${gate.passed ? 'LULUS' : 'GAGAL'} (${gate.passedCount}/${gate.total} cek lulus, ${gate.failedCount} gagal, ${gate.warningCount} peringatan)`,
    ...gate.checks.map((check) => {
      const mark = check.status === 'pass' ? 'LULUS' : check.status === 'warning' ? 'PERINGATAN' : 'GAGAL';
      return `- [${mark}] ${check.label} (${check.severity}): ${check.detail}`;
    }),
  ];
}

export function summarizeQualityGate(gate) {
  if (!gate) return null;
  return {
    passed: gate.passed === true,
    total: gate.total,
    passedCount: gate.passedCount,
    failedCount: gate.failedCount,
    warningCount: gate.warningCount,
    failedChecks: gate.checks.filter((check) => check.status === 'fail').map((check) => check.id),
  };
}
