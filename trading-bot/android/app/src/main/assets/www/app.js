/* Trading Bot - aplikasi WebView. Engine murni ada di window.TradingCore (core.bundle.js).
   Data pasar nyata diambil lewat bridge native window.TradingNative (HTTPS ke provider yang di-allowlist);
   tidak ada request jaringan langsung dari JS dan tidak ada order live. */
(function () {
  'use strict';

  var Core = window.TradingCore;
  if (!Core) {
    document.body.innerHTML = '<div style="padding:24px;color:#fff;font-family:sans-serif;background:#0b1220;min-height:100vh">Gagal memuat engine bot (core.bundle.js tidak ditemukan).</div>';
    return;
  }

  var PREFS_KEY = 'tradingbot.prefs.v1';
  var PAPER_KEY = 'tradingbot.paper.v1';
  var API_KEY_STORAGE = 'tradingbot.apikey.v1';
  var TABS = ['backtest', 'scan', 'paper', 'data', 'info'];
  var PAPER_MIN_BARS = 60;
  var MAX_SYNTHETIC_BARS = 3000;
  var REALTIME_MIN_BARS = 60;
  var REALTIME_REFRESH_MS = 60000;
  var REALTIME_MAX_BACKOFF_MS = 300000;

  var DEFAULT_SETTINGS = {
    initialBalance: 10000,
    riskPerTradePct: 1,
    maxPositionPct: 100,
    atrPeriod: 14,
    atrStopMultiple: 2,
    takeProfitRR: 2,
    feeRate: 0.0002,
    slippageRate: 0.0002,
    baseTimeframeMinutes: 15,
    momentumTimeframes: null,
    minConfidence: 0,
    cooldownBars: 2
  };

  var DEFAULT_PREFS = {
    settings: copy(DEFAULT_SETTINGS),
    synthetic: { bars: 800, seed: 42 },
    realtime: { provider: 'yahoo', symbol: 'EURUSD', autoRefresh: true },
    source: 'realtime'
  };

  var state = {
    tab: 'backtest',
    prefs: copy(DEFAULT_PREFS),
    imported: null,
    busy: false,
    backtest: { results: null, error: null, expanded: {} },
    scan: { data: null, error: null },
    paper: { account: null, outcome: null, error: null, notice: null },
    data: { preview: null, error: null },
    realtime: {
      data: null,
      loading: false,
      error: null,
      lastAttemptAt: 0,
      lastSuccessAt: 0,
      backoffMs: REALTIME_REFRESH_MS,
      requestSeq: 0,
      activeRequestId: null,
      activeMeta: null,
      timer: null
    }
  };

  // ---------- util ----------
  function $(id) { return document.getElementById(id); }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }

  function esc(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  function fmtNum(value, digits) {
    if (value === null || value === undefined) return '\u2014';
    var n = Number(value);
    if (!isFinite(n)) return '\u2014';
    var d = digits === undefined ? 2 : digits;
    var fixed = Math.abs(n).toFixed(d);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    var body = parts[0] + (parts.length > 1 ? ',' + parts[1] : '');
    return (n < 0 && Number(fixed) !== 0 ? '-' : '') + body;
  }

  function fmtSigned(value, digits) {
    if (value === null || value === undefined) return '\u2014';
    var n = Number(value);
    if (!isFinite(n)) return '\u2014';
    return (n > 0 ? '+' : '') + fmtNum(n, digits);
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function fmtTime(ms) {
    if (ms === null || ms === undefined) return '\u2014';
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '\u2014';
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fmtIso(value) {
    if (value === null || value === undefined || value === '') return '\u2014';
    if (typeof value === 'number') return fmtTime(value);
    var t = Date.parse(value);
    return isNaN(t) ? String(value) : fmtTime(t);
  }

  function tfLabel(minutes) {
    var m = Number(minutes) || 0;
    if (m >= 1440) return (m / 1440) + 'D';
    if (m >= 60) return (m / 60) + 'j';
    return m + 'm';
  }

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function storageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* abaikan */ }
  }

  // ---------- state/persistence ----------
  function loadPrefs() {
    var raw = storageGet(PREFS_KEY);
    if (!raw) return;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && parsed.settings) {
        for (var k in DEFAULT_SETTINGS) {
          if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) continue;
          if (k === 'momentumTimeframes') continue;
          var v = Number(parsed.settings[k]);
          if (!isFinite(v)) continue;
          if (k === 'baseTimeframeMinutes' && (!isInt(v) || v < 1 || v > 1440)) continue;
          state.prefs.settings[k] = v;
        }
      }
      if (parsed && parsed.synthetic) {
        var bars = Number(parsed.synthetic.bars);
        var seed = Number(parsed.synthetic.seed);
        if (isInt(bars) && bars >= 100 && bars <= MAX_SYNTHETIC_BARS) state.prefs.synthetic.bars = bars;
        if (isInt(seed)) state.prefs.synthetic.seed = seed;
      }
      var hadRealtimePrefs = !!(parsed && parsed.realtime && typeof parsed.realtime === 'object');
      if (hadRealtimePrefs) {
        var rtp = String(parsed.realtime.provider || '').toLowerCase();
        if (rtp === 'yahoo' || rtp === 'twelvedata') state.prefs.realtime.provider = rtp;
        try {
          if (parsed.realtime.symbol) state.prefs.realtime.symbol = Core.getMarketSymbol(parsed.realtime.symbol).id;
        } catch (e) { /* pakai default */ }
        state.prefs.realtime.autoRefresh = parsed.realtime.autoRefresh !== false;
      }
      // Preferensi lama (sebelum ada data real-time) dimigrasikan ke real-time;
      // data impor hanya ada di memori jadi tidak bisa dipulihkan setelah reload.
      if (hadRealtimePrefs) {
        state.prefs.source = parsed.source === 'synthetic' ? 'synthetic' : 'realtime';
      } else {
        state.prefs.source = 'realtime';
      }
    } catch (e) { /* pakai default */ }
  }

  function savePrefs() {
    storageSet(PREFS_KEY, JSON.stringify(state.prefs));
  }

  function loadPaperFromStorage() {
    var raw = storageGet(PAPER_KEY);
    if (!raw) return;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && parsed.version === 1 && typeof parsed.strategyId === 'string' && Array.isArray(parsed.candles) && Array.isArray(parsed.trades)) {
        state.paper.account = parsed;
      } else {
        storageRemove(PAPER_KEY);
      }
    } catch (e) {
      storageRemove(PAPER_KEY);
    }
  }

  // ---------- input read/validation ----------
  function readNumber(id, label, opts) {
    var el = $(id);
    var raw = el ? String(el.value).trim() : '';
    if (raw === '') throw new Error(label + ' wajib diisi.');
    var n = Number(raw);
    if (!isFinite(n)) throw new Error(label + ' harus angka (gunakan titik untuk desimal).');
    if (opts.integer && !isInt(n)) throw new Error(label + ' harus bilangan bulat.');
    if (opts.gt !== undefined && !(n > opts.gt)) throw new Error(label + ' harus lebih dari ' + opts.gt + '.');
    if (opts.min !== undefined && n < opts.min) throw new Error(label + ' minimal ' + opts.min + '.');
    if (opts.max !== undefined && n > opts.max) throw new Error(label + ' maksimal ' + opts.max + '.');
    return n;
  }

  function collectSettings() {
    return {
      initialBalance: readNumber('set-balance', 'Saldo awal', { gt: 0 }),
      riskPerTradePct: readNumber('set-risk', 'Risiko per trade (%)', { gt: 0, max: 100 }),
      maxPositionPct: readNumber('set-maxpos', 'Maks posisi (%)', { gt: 0, max: 100 }),
      atrPeriod: 14,
      atrStopMultiple: readNumber('set-atr', 'ATR SL multiple', { gt: 0, max: 20 }),
      takeProfitRR: readNumber('set-rr', 'Take profit (R)', { gt: 0, max: 20 }),
      feeRate: readNumber('set-fee', 'Fee per sisi', { min: 0, max: 0.1 }),
      slippageRate: readNumber('set-slip', 'Slippage', { min: 0, max: 0.1 }),
      baseTimeframeMinutes: readNumber('set-timeframe', 'Timeframe dasar', { integer: true, gt: 0, max: 1440 }),
      momentumTimeframes: null,
      minConfidence: 0,
      cooldownBars: 2
    };
  }

  function collectSynthetic() {
    return {
      bars: readNumber('data-bars', 'Jumlah bar', { integer: true, min: 100, max: MAX_SYNTHETIC_BARS }),
      seed: readNumber('data-seed', 'Seed', { integer: true })
    };
  }

  function currentSource() {
    var checked = document.querySelector('input[name="source"]:checked');
    return checked ? checked.value : 'realtime';
  }

  // ---------- real-time market data ----------
  function hasNativeBridge() {
    return !!(window.TradingNative && typeof window.TradingNative.fetchMarket === 'function');
  }

  function redactSecrets(text) {
    var s = text === null || text === undefined ? '' : String(text);
    var key = storageGet(API_KEY_STORAGE);
    if (key && key.length >= 4) s = s.split(key).join('[disembunyikan]');
    s = s.replace(/(apikey=)[^&\s]+/gi, '$1[disembunyikan]');
    return s;
  }

  function rtProviderInfo(id) {
    return Core.MARKET_PROVIDERS[id] || null;
  }

  function rtSymbolInfo(id) {
    try { return Core.getMarketSymbol(id); } catch (e) { return null; }
  }

  function realtimeSourceKey() {
    var tf;
    try { tf = collectSettings().baseTimeframeMinutes; } catch (e) { tf = state.prefs.settings.baseTimeframeMinutes; }
    return $('rt-provider').value + ':' + $('rt-symbol').value + ':' + tf;
  }

  function realtimeMatchesSelection(data) {
    if (!data) return false;
    var tf;
    try { tf = collectSettings().baseTimeframeMinutes; } catch (e) { return false; }
    return data.provider === $('rt-provider').value
      && data.symbolId === $('rt-symbol').value
      && data.timeframeMinutes === tf;
  }

  function populateRealtimeControls() {
    var provSel = $('rt-provider');
    provSel.innerHTML = '';
    ['yahoo', 'twelvedata'].forEach(function (id) {
      var p = Core.MARKET_PROVIDERS[id];
      if (!p) return;
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label + (p.requiresKey ? ' (butuh API key)' : ' (tanpa API key)');
      provSel.appendChild(opt);
    });
    var symSel = $('rt-symbol');
    symSel.innerHTML = '';
    var groups = {};
    var order = [];
    Core.MARKET_SYMBOLS.forEach(function (sym) {
      var g = sym.group || 'Lainnya';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(sym);
    });
    order.forEach(function (g) {
      var og = document.createElement('optgroup');
      og.label = g;
      groups[g].forEach(function (sym) {
        var opt = document.createElement('option');
        opt.value = sym.id;
        opt.textContent = sym.label + (sym.note ? ' \u2014 ' + sym.note : '');
        og.appendChild(opt);
      });
      symSel.appendChild(og);
    });
  }

  function updateRealtimeProviderUI() {
    var provider = $('rt-provider').value;
    var info = rtProviderInfo(provider);
    $('rt-key-wrap').classList.toggle('hidden', !(info && info.requiresKey));
    var note = $('rt-provider-note');
    if (note) note.textContent = info ? info.note : '';
  }

  function updateRealtimeBusyUI() {
    var btn = $('rt-refresh');
    if (!btn) return;
    btn.disabled = !!state.realtime.loading;
    btn.textContent = state.realtime.loading ? 'Mengambil data...' : 'Ambil / Refresh Data';
  }

  function renderRealtimeStatus() {
    var box = $('rt-status');
    if (!box) return;
    var rt = state.realtime;
    var d = rt.data;
    var lines = [];
    if (rt.loading) lines.push('<span class="st-line st-warn">Mengambil data pasar dari provider...</span>');
    if (d) {
      var sym = rtSymbolInfo(d.symbolId);
      var prov = rtProviderInfo(d.provider);
      var last = d.candles[d.candles.length - 1];
      var first = d.candles[0];
      lines.push('<span class="st-line"><strong>' + esc(sym ? sym.label : d.symbolId) + '</strong> &middot; ' + esc(tfLabel(d.timeframeMinutes)) + ' &middot; ' + esc(prov ? prov.label : d.provider) + ' &middot; ' + esc(fmtNum(d.candles.length, 0)) + ' candle close</span>');
      lines.push('<span class="st-line st-muted">Rentang candle: ' + esc(fmtTime(first.time)) + ' s/d ' + esc(fmtTime(last.time)) + ' &middot; close terakhir ' + esc(fmtNum(last.close, 5)) + '</span>');
      if (d.quote && isFinite(Number(d.quote.price))) {
        lines.push('<span class="st-line">Harga terakhir (indikatif, bisa candle berjalan): <strong>' + esc(fmtNum(d.quote.price, 5)) + '</strong> @ ' + esc(fmtTime(d.quote.time)) + '</span>');
      }
      lines.push('<span class="st-line st-muted">Diambil: ' + esc(fmtTime(d.fetchedAt)) + ' (waktu perangkat)</span>');
      if (!realtimeMatchesSelection(d)) {
        lines.push('<span class="st-line st-warn">Pilihan provider/simbol/timeframe berubah. Tekan Ambil / Refresh Data sebelum menjalankan backtest/scan/paper.</span>');
      } else {
        lines.push('<span class="st-line st-ok">Data siap dipakai untuk Backtest, Sinyal, dan Paper.</span>');
      }
    } else if (!rt.loading) {
      lines.push('<span class="st-line st-muted">Belum ada data pasar real-time. Pilih provider &amp; simbol lalu tekan Ambil / Refresh Data.</span>');
    }
    if (rt.error) lines.push('<span class="st-line st-err">Error terakhir: ' + esc(routeError(rt.error)) + (d ? ' (menampilkan data terakhir yang berhasil diambil)' : '') + '</span>');
    var auto = $('rt-autorefresh') && $('rt-autorefresh').checked;
    lines.push('<span class="st-line st-muted">Auto-refresh: ' + (auto ? 'aktif' : 'nonaktif') + ' &middot; HTTP via ' + (hasNativeBridge() ? 'bridge native APK' : 'tidak tersedia di browser') + '</span>');
    box.innerHTML = lines.join('');
  }

  function routeError(text) {
    return redactSecrets(text);
  }

  function onClearApiKey() {
    storageRemove(API_KEY_STORAGE);
    if ($('rt-apikey')) $('rt-apikey').value = '';
    clearDataError();
    var ok = $('data-ok');
    if (ok) {
      ok.textContent = 'API key dihapus dari perangkat.';
      ok.classList.remove('hidden');
      setTimeout(function () { ok.classList.add('hidden'); }, 3000);
    }
    renderRealtimeStatus();
  }

  function onRealtimeSelectionChanged() {
    updateRealtimeProviderUI();
    state.prefs.realtime.provider = $('rt-provider').value;
    state.prefs.realtime.symbol = $('rt-symbol').value;
    state.prefs.realtime.autoRefresh = !!$('rt-autorefresh').checked;
    var source = currentSource();
    state.prefs.source = source;
    savePrefs();
    clearDataError();
    state.realtime.error = null;
    if (source === 'realtime') {
      var d = state.realtime.data;
      state.data.preview = d && realtimeMatchesSelection(d) ? d.candles.slice(-5) : null;
      invalidateResults();
      updateDataUI();
      renderDataPreview();
    } else {
      updateSourceBadges();
      renderDataSummary();
    }
    renderRealtimeStatus();
  }

  function onAutoRefreshChanged() {
    state.prefs.realtime.autoRefresh = !!$('rt-autorefresh').checked;
    savePrefs();
    renderRealtimeStatus();
    if (state.prefs.realtime.autoRefresh && currentSource() === 'realtime' && hasNativeBridge() && !state.realtime.data && !state.realtime.loading) {
      requestMarketData({ auto: true });
    }
  }

  function requestMarketData(options) {
    options = options || {};
    var rt = state.realtime;
    if (rt.loading) return false;
    var provider = $('rt-provider').value;
    var symbolId = $('rt-symbol').value;
    clearDataError();
    hideDataOk();
    if (!rtProviderInfo(provider)) {
      rt.error = 'Provider data tidak dikenal.';
      showDataError(rt.error);
      renderRealtimeStatus();
      return false;
    }
    if (!hasNativeBridge()) {
      rt.error = 'Pengambilan data pasar hanya tersedia di aplikasi Android (APK). Di browser gunakan data sintetis atau impor.';
      showDataError(rt.error);
      renderRealtimeStatus();
      return false;
    }
    var settings;
    var request;
    var apiKey = '';
    try {
      settings = collectSettings();
      request = Core.buildMarketRequest({ provider: provider, symbolId: symbolId, timeframeMinutes: settings.baseTimeframeMinutes });
      if (provider === 'twelvedata') {
        apiKey = String($('rt-apikey').value || '').trim();
        if (!/^[A-Za-z0-9._-]{8,128}$/.test(apiKey)) {
          throw new Error('API key Twelve Data wajib diisi (8-128 karakter tanpa spasi).');
        }
        storageSet(API_KEY_STORAGE, apiKey);
      }
    } catch (err) {
      rt.error = redactSecrets(err && err.message ? err.message : String(err));
      showDataError(rt.error);
      renderRealtimeStatus();
      return false;
    }
    state.prefs.realtime.provider = provider;
    state.prefs.realtime.symbol = symbolId;
    state.prefs.realtime.autoRefresh = !!$('rt-autorefresh').checked;
    state.prefs.source = currentSource();
    savePrefs();
    rt.loading = true;
    rt.error = null;
    rt.lastAttemptAt = Date.now();
    rt.requestSeq += 1;
    var requestId = 'r' + rt.lastAttemptAt + '-' + rt.requestSeq;
    rt.activeRequestId = requestId;
    rt.activeMeta = { provider: provider, symbolId: symbolId, timeframeMinutes: settings.baseTimeframeMinutes };
    updateRealtimeBusyUI();
    renderRealtimeStatus();
    try {
      window.TradingNative.fetchMarket(requestId, request.provider, request.symbol, request.interval, apiKey);
    } catch (err) {
      rt.loading = false;
      rt.activeRequestId = null;
      rt.activeMeta = null;
      rt.error = 'Gagal memanggil layanan data pasar di perangkat.';
      rt.backoffMs = Math.min(REALTIME_MAX_BACKOFF_MS, Math.max(REALTIME_REFRESH_MS, rt.backoffMs * 2));
      showDataError(rt.error);
      updateRealtimeBusyUI();
      renderRealtimeStatus();
      return false;
    }
    return true;
  }

  function handleMarketResponse(requestId, ok, status, payload, error) {
    var rt = state.realtime;
    if (!rt.activeRequestId || requestId !== rt.activeRequestId) return;
    var meta = rt.activeMeta || {};
    rt.loading = false;
    rt.activeRequestId = null;
    rt.activeMeta = null;
    updateRealtimeBusyUI();

    function fail(message) {
      rt.error = redactSecrets(message || 'Gagal mengambil data pasar.');
      rt.backoffMs = Math.min(REALTIME_MAX_BACKOFF_MS, Math.max(REALTIME_REFRESH_MS, rt.backoffMs * 2));
      showDataError(rt.error + (rt.data ? ' Menampilkan data terakhir yang berhasil diambil.' : ''));
      renderRealtimeStatus();
      renderDataSummary();
      updateSourceBadges();
    }

    if (!ok) {
      fail(typeof error === 'string' && error ? error : 'Gagal mengambil data pasar.');
      return;
    }
    var parsed;
    try {
      parsed = Core.parseMarketResponse(meta.provider, payload, {
        timeframeMinutes: meta.timeframeMinutes,
        nowMs: Date.now(),
        minBars: 2,
        maxBars: 3000
      });
      if (!parsed.candles || parsed.candles.length < REALTIME_MIN_BARS) {
        throw new Error('Data real-time belum cukup (' + (parsed.candles ? parsed.candles.length : 0) + ' candle close; minimal ' + REALTIME_MIN_BARS + '). Coba timeframe lebih tinggi atau provider lain.');
      }
      Core.validateCandles(parsed.candles);
    } catch (err) {
      fail(err && err.message ? err.message : String(err));
      return;
    }
    var old = rt.data;
    var changed = !old
      || old.provider !== meta.provider
      || old.symbolId !== meta.symbolId
      || old.timeframeMinutes !== meta.timeframeMinutes
      || old.candles.length !== parsed.candles.length
      || old.candles[old.candles.length - 1].time !== parsed.candles[parsed.candles.length - 1].time;
    var now = Date.now();
    rt.data = {
      provider: meta.provider,
      symbolId: meta.symbolId,
      timeframeMinutes: meta.timeframeMinutes,
      candles: parsed.candles,
      quote: parsed.quote,
      meta: parsed.meta,
      fetchedAt: now
    };
    rt.lastSuccessAt = now;
    rt.backoffMs = REALTIME_REFRESH_MS;
    rt.error = null;
    clearDataError();
    if (currentSource() === 'realtime') {
      state.data.preview = realtimeMatchesSelection(rt.data) ? rt.data.candles.slice(-5) : null;
      if (changed) invalidateResults();
      updateDataUI();
      renderDataPreview();
    }
    renderRealtimeStatus();
    updateSourceBadges();
    renderDataSummary();
  }

  function realtimeTick() {
    var rt = state.realtime;
    if (rt.loading) return;
    if (currentSource() !== 'realtime') return;
    if (!$('rt-autorefresh') || !$('rt-autorefresh').checked) return;
    if (document.visibilityState === 'hidden') return;
    if (!hasNativeBridge()) return;
    if (!rt.data && !rt.error) return;
    var wait = Math.max(REALTIME_REFRESH_MS, rt.backoffMs);
    if (Date.now() - rt.lastAttemptAt < wait) return;
    requestMarketData({ auto: true });
  }

  function settingsMatch(a, b) {
    var keys = ['initialBalance', 'riskPerTradePct', 'maxPositionPct', 'atrPeriod', 'atrStopMultiple', 'takeProfitRR', 'feeRate', 'slippageRate', 'baseTimeframeMinutes', 'minConfidence', 'cooldownBars'];
    for (var i = 0; i < keys.length; i += 1) {
      if (Number(a[keys[i]]) !== Number(b[keys[i]])) return false;
    }
    return true;
  }

  // ---------- init form ----------
  function ensureOption(select, value) {
    for (var i = 0; i < select.options.length; i += 1) {
      if (select.options[i].value === value) return;
    }
    var opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value;
    select.appendChild(opt);
  }

  function populateStrategySelects() {
    var all = '<option value="all">Semua strategi (8)</option>';
    var one = '';
    Core.listStrategies().forEach(function (s) {
      var label = esc(s.name);
      all += '<option value="' + esc(s.id) + '">' + label + '</option>';
      one += '<option value="' + esc(s.id) + '">' + label + '</option>';
    });
    $('bt-strategy').innerHTML = all;
    $('bt-strategy').value = 'all';
    $('paper-strategy').innerHTML = one;
    $('paper-strategy').value = 'multi_momentum';
  }

  function applyPrefsToInputs() {
    var s = state.prefs.settings;
    $('set-balance').value = String(s.initialBalance);
    $('set-risk').value = String(s.riskPerTradePct);
    $('set-maxpos').value = String(s.maxPositionPct);
    $('set-atr').value = String(s.atrStopMultiple);
    $('set-rr').value = String(s.takeProfitRR);
    $('set-fee').value = String(s.feeRate);
    $('set-slip').value = String(s.slippageRate);
    ensureOption($('set-timeframe'), String(s.baseTimeframeMinutes));
    $('set-timeframe').value = String(s.baseTimeframeMinutes);
    $('data-bars').value = String(state.prefs.synthetic.bars);
    $('data-seed').value = String(state.prefs.synthetic.seed);
    $('rt-provider').value = state.prefs.realtime.provider;
    $('rt-symbol').value = state.prefs.realtime.symbol;
    $('rt-autorefresh').checked = state.prefs.realtime.autoRefresh !== false;
    $('rt-apikey').value = storageGet(API_KEY_STORAGE) || '';
    updateRealtimeProviderUI();
    var source = state.prefs.source === 'realtime' ? 'realtime' : (state.prefs.source === 'imported' && state.imported ? 'imported' : 'synthetic');
    var radio = document.querySelector('input[name="source"][value="' + source + '"]');
    if (radio) radio.checked = true;
  }

  // ---------- shared render helpers ----------
  function metric(label, valueHtml, cls) {
    return '<div class="metric"><span class="k">' + esc(label) + '</span><span class="v' + (cls ? ' ' + cls : '') + '">' + valueHtml + '</span></div>';
  }

  function tradeHtml(t, isNew) {
    var pnlCls = Number(t.pnl) >= 0 ? 'pnl-pos' : 'pnl-neg';
    var sideText = t.side === 'long' ? 'LONG' : 'SHORT';
    var reason = t.exitReason === 'stop_loss' ? 'SL' : t.exitReason === 'take_profit' ? 'TP' : t.exitReason === 'opposite_signal' ? 'sinyal lawan' : t.exitReason === 'end_of_data' ? 'provisional' : String(t.exitReason || '-');
    return '<div class="trade' + (isNew ? ' paper-trade-new' : '') + '">' +
      '<div class="left">' +
        '<div class="t1">#' + esc(t.id) + ' <span class="side ' + esc(t.side) + '">' + sideText + '</span> <span class="' + pnlCls + '">' + esc(fmtSigned(t.pnl, 2)) + '</span></div>' +
        '<div class="t2">' + esc(fmtIso(t.entryTime)) + ' &rarr; ' + esc(fmtIso(t.exitTime)) + ' &middot; ' + esc(fmtNum(t.entryPrice, 5)) + ' &rarr; ' + esc(fmtNum(t.exitPrice, 5)) + '</div>' +
      '</div>' +
      '<div class="right">' +
        '<div class="t1">' + esc(reason) + '</div>' +
        '<div class="t2">conf ' + esc(Math.round((Number(t.confidence) || 0) * 100)) + '% &middot; fee ' + esc(fmtNum(t.fees, 2)) + '</div>' +
      '</div>' +
    '</div>';
  }

  function sourceBadgeText() {
    var source = currentSource();
    if (source === 'realtime') {
      var d = state.realtime.data;
      if (!d) return 'Real-time: belum ada data';
      var sym = rtSymbolInfo(d.symbolId);
      var prov = rtProviderInfo(d.provider);
      var txt = 'Real-time: ' + (sym ? sym.label : d.symbolId) + ' ' + tfLabel(d.timeframeMinutes) + ' via ' + (prov ? prov.label : d.provider) + ' (' + d.candles.length + ' bar)';
      if (!realtimeMatchesSelection(d)) txt += ' [perlu refresh]';
      return txt;
    }
    if (source === 'imported') {
      return state.imported ? ('Impor: ' + state.imported.name + ' (' + state.imported.candles.length + ' bar)') : 'Impor: belum ada file';
    }
    var bars = $('data-bars') ? $('data-bars').value : '?';
    var seed = $('data-seed') ? $('data-seed').value : '?';
    return 'Sintetis: ' + bars + ' bar, seed ' + seed;
  }

  function updateSourceBadges() {
    var text = sourceBadgeText();
    ['bt-source', 'scan-source', 'paper-source'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.textContent = text;
        el.title = text;
      }
    });
  }

  function renderDataSummary() {
    var el = $('data-summary');
    if (!el) return;
    var source = currentSource();
    try {
      if (source === 'realtime') {
        var d = state.realtime.data;
        if (!d) {
          el.textContent = 'Belum ada data pasar real-time. Pilih provider & simbol lalu tekan "Ambil / Refresh Data".';
          return;
        }
        var sym = rtSymbolInfo(d.symbolId);
        var prov = rtProviderInfo(d.provider);
        var last = d.candles[d.candles.length - 1];
        el.textContent = 'Data real-time: ' + (sym ? sym.label : d.symbolId) + ' ' + tfLabel(d.timeframeMinutes) + ' via ' + (prov ? prov.label : d.provider) +
          ' \u2014 ' + fmtNum(d.candles.length, 0) + ' candle close, ' + fmtTime(d.candles[0].time) + ' s/d ' + fmtTime(last.time) + '. Diambil ' + fmtTime(d.fetchedAt) + '.';
      } else if (source === 'imported') {
        if (!state.imported) {
          el.textContent = 'Belum ada file impor. Tekan "Pilih file CSV/JSON" untuk memuat data.';
          return;
        }
        var cs = state.imported.candles;
        el.textContent = 'Data impor: ' + state.imported.name + ' \u2014 ' + fmtNum(cs.length, 0) + ' bar, ' + fmtTime(cs[0].time) + ' s/d ' + fmtTime(cs[cs.length - 1].time) + '.';
      } else {
        var syn = collectSynthetic();
        var tf = Number($('set-timeframe').value);
        el.textContent = 'Data sintetis: ' + fmtNum(syn.bars, 0) + ' bar, seed ' + syn.seed + ', timeframe dasar ' + tf + ' menit. Hanya untuk demo, bukan data pasar nyata.';
      }
    } catch (err) {
      el.textContent = err.message || String(err);
    }
  }

  function renderDataPreview() {
    var box = $('data-preview');
    if (!state.data.preview || !state.data.preview.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    var rows = state.data.preview.map(function (c) {
      return '<tr><td>' + esc(fmtTime(c.time)) + '</td><td>' + esc(fmtNum(c.open, 5)) + '</td><td>' + esc(fmtNum(c.high, 5)) + '</td><td>' + esc(fmtNum(c.low, 5)) + '</td><td>' + esc(fmtNum(c.close, 5)) + '</td><td>' + esc(fmtNum(c.volume, 0)) + '</td></tr>';
    }).join('');
    box.innerHTML = '<h2>Pratinjau 5 Candle Terakhir</h2>' +
      '<div class="table-wrap"><table class="preview"><thead><tr><th>Waktu</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Vol</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="hint">Waktu ditampilkan dalam zona waktu perangkat.</p>';
    box.classList.remove('hidden');
  }

  function showDataError(message) {
    var el = $('data-error');
    el.textContent = redactSecrets(message);
    el.classList.remove('hidden');
  }
  function clearDataError() {
    var el = $('data-error');
    el.textContent = '';
    el.classList.add('hidden');
  }
  function hideDataOk() {
    var el = $('data-ok');
    if (el) el.classList.add('hidden');
  }

  function invalidateResults() {
    state.backtest.results = null;
    state.backtest.error = null;
    state.backtest.expanded = {};
    state.scan.data = null;
    state.scan.error = null;
    state.paper.outcome = null;
    renderBacktest();
    renderScan();
    renderPaper();
  }

  function setBtnBusy(btn, busy) {
    if (!btn) return;
    if (busy) {
      if (!btn.getAttribute('data-orig')) btn.setAttribute('data-orig', btn.textContent);
      btn.disabled = true;
      btn.textContent = 'Menghitung...';
    } else {
      btn.disabled = false;
      var orig = btn.getAttribute('data-orig');
      if (orig) btn.textContent = orig;
    }
  }

  // ---------- data preparation for actions ----------
  function prepareDataForRun() {
    var settings = collectSettings();
    var source = currentSource();
    var candles;
    var label;
    if (source === 'realtime') {
      var feed = state.realtime.data;
      if (!feed) throw new Error('Belum ada data real-time. Buka tab Data lalu tekan Ambil / Refresh Data.');
      if (feed.provider !== $('rt-provider').value || feed.symbolId !== $('rt-symbol').value) {
        throw new Error('Pilihan provider/simbol data real-time berubah. Buka tab Data lalu tekan Ambil / Refresh Data.');
      }
      if (feed.timeframeMinutes !== settings.baseTimeframeMinutes) {
        throw new Error('Timeframe data real-time (' + tfLabel(feed.timeframeMinutes) + ') berbeda dari pengaturan (' + tfLabel(settings.baseTimeframeMinutes) + '). Buka tab Data lalu tekan Ambil / Refresh Data.');
      }
      Core.validateCandles(feed.candles);
      candles = feed.candles;
      var sym = rtSymbolInfo(feed.symbolId);
      var prov = rtProviderInfo(feed.provider);
      var lastCandle = feed.candles[feed.candles.length - 1];
      label = 'Real-time: ' + (sym ? sym.label : feed.symbolId) + ' ' + tfLabel(feed.timeframeMinutes) + ' via ' + (prov ? prov.label : feed.provider) + ' (' + feed.candles.length + ' bar, close s/d ' + fmtTime(lastCandle.time) + ')';
    } else if (source === 'imported') {
      if (!state.imported) throw new Error('Belum ada data impor. Buka tab Data lalu pilih file CSV/JSON.');
      Core.validateCandles(state.imported.candles);
      candles = state.imported.candles;
      label = 'Impor: ' + state.imported.name + ' (' + state.imported.candles.length + ' bar)';
    } else {
      var syn = collectSynthetic();
      candles = Core.generateSyntheticCandles({
        bars: syn.bars,
        seed: syn.seed,
        baseTimeframeMinutes: settings.baseTimeframeMinutes
      });
      state.prefs.synthetic = syn;
      label = 'Sintetis: ' + syn.bars + ' bar, seed ' + syn.seed + ' (' + settings.baseTimeframeMinutes + ' menit)';
    }
    state.prefs.settings = settings;
    state.prefs.source = source;
    savePrefs();
    updateSourceBadges();
    return { settings: settings, source: source, candles: candles, label: label };
  }

  // ---------- BACKTEST ----------
  function resultDetailHtml(r) {
    var m = r.metrics;
    var html = '<div class="metric-grid">' +
      metric('Saldo akhir', esc(fmtNum(m.finalBalance, 2))) +
      metric('Net profit', esc(fmtSigned(m.netProfit, 2)) + ' (' + esc(fmtSigned(m.netProfitPct, 2)) + '%)', m.netProfit >= 0 ? 'pos' : 'neg') +
      metric('Trade', esc(fmtNum(m.totalTrades, 0)) + ' (' + esc(m.wins) + 'W/' + esc(m.losses) + 'L)') +
      metric('Winrate', esc(fmtNum(m.winRatePct, 2)) + '%') +
      metric('Profit factor', m.profitFactor === null || m.profitFactor === undefined ? '&infin;' : esc(fmtNum(m.profitFactor, 2))) +
      metric('Max drawdown', esc(fmtNum(m.maxDrawdownPct, 2)) + '% (' + esc(fmtNum(m.maxDrawdownAmount, 2)) + ')') +
      metric('Total fee', esc(fmtNum(m.totalFees, 2))) +
      metric('Avg trade', esc(fmtSigned(m.avgTrade, 2))) +
      metric('Total sinyal', esc(fmtNum(m.totalSignals, 0))) +
      metric('Buy & hold', esc(fmtSigned(m.buyHoldPct, 2)) + '%', m.buyHoldPct >= 0 ? 'pos' : 'neg') +
      metric('Bar', esc(fmtNum(m.bars, 0))) +
      metric('Periode', esc(fmtIso(m.startTime)) + '<br>' + esc(fmtIso(m.endTime))) +
    '</div>';
    html += '<div class="chart-wrap"><div class="cap">Kurva ekuitas (saldo)</div><canvas class="spark" data-chart="' + esc(r.strategy.id) + '"></canvas></div>';
    var trades = r.trades.slice(-10).reverse();
    html += '<div class="section-label">10 Trade Terakhir</div>';
    if (!trades.length) html += '<p class="hint">Tidak ada trade pada data ini.</p>';
    else {
      html += '<div class="trade-list">' + trades.map(function (t) { return tradeHtml(t, false); }).join('') + '</div>';
      if (r.trades.length > 10) html += '<p class="hint">Menampilkan 10 dari ' + r.trades.length + ' trade.</p>';
    }
    html += '<p class="hint">Parameter: <code>' + esc(JSON.stringify(r.strategy.params)) + '</code></p>';
    return html;
  }

  function drawSparkline(canvas, curve) {
    if (!curve || curve.length < 2) return;
    var ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 280;
    var h = 64;
    var pad = 6;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var first = curve[0].equity;
    var last = curve[curve.length - 1].equity;
    var min = curve[0].equity;
    var max = curve[0].equity;
    for (var i = 0; i < curve.length; i += 1) {
      if (curve[i].equity < min) min = curve[i].equity;
      if (curve[i].equity > max) max = curve[i].equity;
    }
    var span = max - min;
    if (!isFinite(span)) return;
    if (span === 0) span = Math.max(Math.abs(max), 1) * 0.001;
    var up = last >= first;
    var stroke = up ? '#22c55e' : '#ef4444';
    var fill = up ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)';

    function px(index) { return pad + (index / Math.max(1, curve.length - 1)) * (w - pad * 2); }
    function py(value) { return h - pad - ((value - min) / span) * (h - pad * 2); }

    ctx.beginPath();
    for (var j = 0; j < curve.length; j += 1) {
      var x = px(j);
      var y = py(curve[j].equity);
      if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.lineTo(w - pad, h - pad);
    ctx.lineTo(pad, h - pad);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.beginPath();
    for (var k = 0; k < curve.length; k += 1) {
      var x2 = px(k);
      var y2 = py(curve[k].equity);
      if (k === 0) ctx.moveTo(x2, y2); else ctx.lineTo(x2, y2);
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function renderBacktest() {
    var box = $('bt-results');
    var errBox = $('bt-error');
    if (state.backtest.error) {
      errBox.textContent = state.backtest.error;
      errBox.classList.remove('hidden');
    } else {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }
    if (!state.backtest.results || !state.backtest.results.length) {
      box.innerHTML = '<div class="card placeholder">Tekan <strong>Jalankan Backtest</strong> untuk menguji strategi pada data terpilih.</div>';
      updateSourceBadges();
      return;
    }
    var html = '<div class="result-summary">Sumber: ' + esc(state.backtest.sourceLabel || sourceBadgeText()) + '</div>';
    state.backtest.results.forEach(function (r) {
      var m = r.metrics;
      var open = !!state.backtest.expanded[r.strategy.id];
      var cls = m.netProfit >= 0 ? 'pos' : 'neg';
      html += '<article class="card result-card">' +
        '<button type="button" class="result-head" data-toggle="' + esc(r.strategy.id) + '">' +
          '<span class="result-title"><strong>' + esc(r.strategy.name) + '</strong><span class="muted small">' + esc(r.strategy.id) + '</span></span>' +
          '<span class="result-kpis"><span class="kpi ' + cls + '">' + esc(fmtSigned(m.netProfitPct, 2)) + '%</span><span class="kpi">' + esc(fmtNum(m.totalTrades, 0)) + ' trade</span><span class="chev">' + (open ? '\u25be' : '\u25b8') + '</span></span>' +
        '</button>' +
        '<div class="result-body' + (open ? '' : ' hidden') + '">' + resultDetailHtml(r) + '</div>' +
      '</article>';
    });
    box.innerHTML = html;
    state.backtest.results.forEach(function (r) {
      if (!state.backtest.expanded[r.strategy.id]) return;
      var canvas = box.querySelector('canvas[data-chart="' + r.strategy.id + '"]');
      if (canvas) drawSparkline(canvas, r.equityCurve);
    });
    updateSourceBadges();
  }

  function runBacktestAction() {
    if (state.busy) return;
    state.busy = true;
    var btn = $('bt-run');
    setBtnBusy(btn, true);
    setTimeout(function () {
      try {
        var data = prepareDataForRun();
        var strategyId = $('bt-strategy').value;
        var ids = strategyId === 'all' ? Core.STRATEGY_IDS.slice() : [strategyId];
        var results = ids.map(function (id) {
          var options = {
            candles: data.candles,
            strategyId: id,
            initialBalance: data.settings.initialBalance,
            riskPerTradePct: data.settings.riskPerTradePct,
            maxPositionPct: data.settings.maxPositionPct,
            atrPeriod: data.settings.atrPeriod,
            atrStopMultiple: data.settings.atrStopMultiple,
            takeProfitRR: data.settings.takeProfitRR,
            feeRate: data.settings.feeRate,
            slippageRate: data.settings.slippageRate,
            baseTimeframeMinutes: data.settings.baseTimeframeMinutes,
            minConfidence: data.settings.minConfidence,
            cooldownBars: data.settings.cooldownBars
          };
          return Core.runBacktest(options);
        });
        state.backtest.results = results;
        state.backtest.error = null;
        state.backtest.sourceLabel = data.label;
        state.backtest.expanded = {};
        if (results.length === 1) state.backtest.expanded[results[0].strategy.id] = true;
        renderBacktest();
      } catch (err) {
        state.backtest.results = null;
        state.backtest.error = err && err.message ? err.message : String(err);
        renderBacktest();
      } finally {
        state.busy = false;
        setBtnBusy(btn, false);
      }
    }, 40);
  }

  // ---------- SCAN ----------
  function tfComponents(tf) {
    if (!tf.available || !tf.components) return 'data belum cukup';
    var c = tf.components;
    return 'RSI ' + esc(fmtNum(c.rsi, 0)) + ' &middot; ROC ' + esc(fmtNum(c.rocPct, 2)) + '% &middot; MACD hist ' + esc(fmtNum(c.macdHistogram, 5)) +
      ' &middot; Stoch ' + esc(fmtNum(c.stochK, 0)) + '/' + esc(fmtNum(c.stochD, 0)) + ' &middot; ADX ' + esc(fmtNum(c.adx, 0));
  }

  function renderScan() {
    var box = $('scan-results');
    var errBox = $('scan-error');
    if (state.scan.error) {
      errBox.textContent = state.scan.error;
      errBox.classList.remove('hidden');
    } else {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }
    if (!state.scan.data) {
      box.innerHTML = '<div class="card placeholder">Tekan <strong>Scan Sekarang</strong> untuk melihat sinyal terbaru semua strategi.</div>';
      updateSourceBadges();
      return;
    }
    var scan = state.scan.data.scan;
    var last = scan.lastCandle;
    var m = scan.momentum;
    var labelId = m.label === 'bullish' ? 'Bullish' : m.label === 'bearish' ? 'Bearish' : 'Netral';

    var html = '<div class="result-summary">Sumber: ' + esc(state.scan.data.sourceLabel) + ' &middot; Candle close: ' + esc(fmtTime(last.time)) + '</div>';
    html += '<div class="card"><div class="row-between"><h2>Candle Terakhir</h2><span class="badge">ATR 14: ' + esc(fmtNum(scan.atr, 5)) + '</span></div>' +
      '<div class="quote-row">' +
        metric('Open', esc(fmtNum(last.open, 5))) +
        metric('High', esc(fmtNum(last.high, 5))) +
        metric('Low', esc(fmtNum(last.low, 5))) +
        metric('Close', esc(fmtNum(last.close, 5))) +
      '</div></div>';

    html += '<div class="card"><h2>Momentum Multi-Timeframe</h2>' +
      '<div class="momentum-box">' +
        '<div class="momentum-score ' + esc(m.label) + '">' + esc(fmtSigned(m.score, 2)) + '</div>' +
        '<div class="momentum-meta"><div class="label">' + labelId + (m.aligned ? ' &middot; Selaras' : '') + '</div>' +
        '<div class="sub">' + esc(m.availableCount) + '/' + esc(m.totalTimeframes) + ' timeframe tersedia</div></div>' +
      '</div>';
    m.timeframes.forEach(function (tf) {
      html += '<div class="tf-row">' +
        '<span class="tf-name">' + esc(tfLabel(tf.timeframeMinutes)) + '</span>' +
        '<span class="tf-comp">' + tfComponents(tf) + '</span>' +
        '<span class="tf-score ' + esc(tf.label) + '">' + (tf.available ? esc(fmtSigned(tf.score, 2)) : 'n/a') + '</span>' +
      '</div>';
    });
    html += '<p class="hint">Skor -100 s/d 100; bobot timeframe lebih tinggi lebih besar. Hanya bar yang sudah close yang dipakai (tanpa lookahead).</p></div>';

    html += '<div class="card"><h2>Sinyal 8 Strategi</h2>';
    scan.signals.forEach(function (row) {
      var sig = row.signal;
      var act = sig.action;
      var conf = Math.round((Number(sig.confidence) || 0) * 100);
      var actLabel = act === 'buy' ? 'BUY' : act === 'sell' ? 'SELL' : 'HOLD';
      html += '<div class="signal-item">' +
        '<span class="signal-action ' + esc(act) + '">' + actLabel + '</span>' +
        '<div class="signal-info">' +
          '<div class="signal-name">' + esc(row.name) + (act === 'hold' ? '' : '<span class="signal-conf">keyakinan ' + conf + '%</span>') + '</div>' +
          '<div class="signal-reason">' + esc(sig.reason || '-') + '</div>' +
        '</div>' +
      '</div>';
    });
    html += '<p class="hint">Sinyal dihitung pada candle close terakhir. Tidak ada order yang dikirim dari aplikasi ini.</p></div>';
    box.innerHTML = html;
    updateSourceBadges();
  }

  function runScanAction() {
    if (state.busy) return;
    state.busy = true;
    var btn = $('scan-run');
    setBtnBusy(btn, true);
    setTimeout(function () {
      try {
        var data = prepareDataForRun();
        var scan = Core.scanAllStrategies({
          candles: data.candles,
          baseTimeframeMinutes: data.settings.baseTimeframeMinutes,
          atrPeriod: data.settings.atrPeriod
        });
        state.scan.data = { scan: scan, sourceLabel: data.label };
        state.scan.error = null;
        renderScan();
      } catch (err) {
        state.scan.data = null;
        state.scan.error = err && err.message ? err.message : String(err);
        renderScan();
      } finally {
        state.busy = false;
        setBtnBusy(btn, false);
      }
    }, 40);
  }

  // ---------- PAPER ----------
  function provisionalHtml(t) {
    var sideText = t.side === 'long' ? 'LONG' : 'SHORT';
    return '<div class="provisional"><h3>Posisi Provisional (belum final)</h3><p>' +
      '<span class="side ' + esc(t.side) + '">' + sideText + '</span> ' + esc(fmtNum(t.quantity, 2)) + ' unit @ ' + esc(fmtNum(t.entryPrice, 5)) + '<br>' +
      'SL ' + esc(fmtNum(t.stopLoss, 5)) + ' &middot; TP ' + esc(fmtNum(t.takeProfit, 5)) + ' &middot; PnL berjalan ' + esc(fmtSigned(t.pnl, 2)) + '<br>' +
      'Dibuka ' + esc(fmtIso(t.entryTime)) + ' (candle #' + esc(t.entryIndex) + ')</p></div>';
  }

  function paperSourceDisplay(acc) {
    if (acc.sourceType === 'realtime') {
      var parts = String(acc.sourceName || '').split(':');
      if (parts.length === 3) {
        var sym = rtSymbolInfo(parts[1]);
        var prov = rtProviderInfo(parts[0]);
        return 'Real-time: ' + (sym ? sym.label : parts[1]) + ' ' + tfLabel(parts[2]) + ' via ' + (prov ? prov.label : parts[0]);
      }
      return 'Real-time: ' + (acc.sourceName || '-');
    }
    if (acc.sourceType === 'imported') return 'Impor: ' + (acc.sourceName || '-');
    return 'Sintetis seed ' + (acc.seed === null || acc.seed === undefined ? '-' : acc.seed);
  }

  function renderPaper() {
    var errBox = $('paper-error');
    var notice = $('paper-notice');
    if (state.paper.error) {
      errBox.textContent = state.paper.error;
      errBox.classList.remove('hidden');
    } else {
      errBox.textContent = '';
      errBox.classList.add('hidden');
    }
    if (state.paper.notice) {
      notice.textContent = state.paper.notice;
      notice.classList.remove('hidden');
    } else {
      notice.textContent = '';
      notice.classList.add('hidden');
    }

    var box = $('paper-results');
    var acc = state.paper.account;
    if (!acc) {
      box.innerHTML = '<div class="card placeholder">Belum ada akun paper. Pilih strategi lalu tekan <strong>Jalankan Replay</strong>.</div>';
      updateSourceBadges();
      return;
    }

    var strategy = Core.getStrategy(acc.strategyId);
    var srcText = paperSourceDisplay(acc);
    var html = '<div class="result-summary">Akun paper &middot; ' + esc(srcText) + ' &middot; ' + esc(fmtNum(acc.candles.length, 0)) + ' bar diproses</div>';
    html += '<div class="card"><div class="row-between"><h2>' + esc(strategy.name) + '</h2><span class="badge">' + (acc.provisional ? 'Ada posisi provisional' : 'Semua trade final') + '</span></div>';
    if (!acc.metrics) {
      html += '<p class="hint">Baru ' + esc(fmtNum(acc.candles.length, 0)) + ' bar terkumpul. Minimal ' + PAPER_MIN_BARS + ' bar agar replay backtest berjalan.</p>';
    } else {
      var m = acc.metrics;
      html += '<div class="metric-grid">' +
        metric('Saldo akhir', esc(fmtNum(m.finalBalance, 2))) +
        metric('Net profit', esc(fmtSigned(m.netProfit, 2)) + ' (' + esc(fmtSigned(m.netProfitPct, 2)) + '%)', m.netProfit >= 0 ? 'pos' : 'neg') +
        metric('Trade final', esc(fmtNum(acc.finalizedTradeCount, 0))) +
        metric('Winrate', esc(fmtNum(m.winRatePct, 2)) + '% (' + esc(m.wins) + 'W/' + esc(m.losses) + 'L)') +
        metric('Max drawdown', esc(fmtNum(m.maxDrawdownPct, 2)) + '%') +
        metric('Total fee', esc(fmtNum(m.totalFees, 2))) +
        metric('Total sinyal', esc(fmtNum(m.totalSignals, 0))) +
        metric('Profit factor', m.profitFactor === null || m.profitFactor === undefined ? '&infin;' : esc(fmtNum(m.profitFactor, 2))) +
        metric('Update terakhir', esc(fmtIso(acc.updatedAt))) +
      '</div>';
      if (acc.provisional && acc.provisionalTrade) html += provisionalHtml(acc.provisionalTrade);
    }
    html += '<p class="hint">Trade dengan alasan <em>end_of_data</em> adalah posisi yang belum final (provisional) dan tidak dihitung sebagai trade final. Metrik saldo tetap menandai posisi itu ke harga terakhir.</p></div>';

    var outcome = state.paper.outcome;
    if (outcome) {
      if (!outcome.appended) {
        html += '<div class="card"><h3>Run terakhir</h3><p class="hint">Tidak ada candle baru yang ditambahkan.</p></div>';
      } else {
        html += '<div class="card"><h3>Run terakhir: +' + esc(fmtNum(outcome.appended, 0)) + ' candle</h3>' +
          '<p class="hint">' + (outcome.ready ? 'Replay selesai. Trade final baru: ' + esc(outcome.newTrades.length) + '.' : 'Data belum mencapai ' + PAPER_MIN_BARS + ' bar.') + '</p>' +
          (outcome.newTrades.length ? '<div class="trade-list" style="margin-top:8px">' + outcome.newTrades.map(function (t) { return tradeHtml(t, true); }).join('') + '</div>' : '') +
        '</div>';
      }
    }

    var trades = acc.trades || [];
    html += '<div class="card"><h3>Riwayat Trade Final (' + esc(fmtNum(trades.length, 0)) + ')</h3>';
    if (!trades.length) {
      html += '<p class="hint">Belum ada trade final.</p>';
    } else {
      html += '<div class="trade-list">' + trades.slice(-20).reverse().map(function (t) { return tradeHtml(t, false); }).join('') + '</div>';
      if (trades.length > 20) html += '<p class="hint">Menampilkan 20 trade terbaru dari ' + esc(fmtNum(trades.length, 0)) + '.</p>';
    }
    html += '</div>';
    box.innerHTML = html;
    updateSourceBadges();
  }

  function runPaperAction() {
    if (state.busy) return;
    state.busy = true;
    var btn = $('paper-run');
    setBtnBusy(btn, true);
    setTimeout(function () {
      try {
        var settings = collectSettings();
        var source = currentSource();
        var strategyId = $('paper-strategy').value;
        var windowBars = 0;
        var account = state.paper.account;
        var syn = null;
        var rtFeed = null;

        if (source === 'realtime') {
          rtFeed = state.realtime.data;
          if (!rtFeed) throw new Error('Belum ada data real-time. Buka tab Data lalu tekan Ambil / Refresh Data.');
          if (rtFeed.provider !== $('rt-provider').value || rtFeed.symbolId !== $('rt-symbol').value) {
            throw new Error('Pilihan provider/simbol data real-time berubah. Buka tab Data lalu tekan Ambil / Refresh Data.');
          }
          if (rtFeed.timeframeMinutes !== settings.baseTimeframeMinutes) {
            throw new Error('Timeframe data real-time (' + tfLabel(rtFeed.timeframeMinutes) + ') berbeda dari pengaturan (' + tfLabel(settings.baseTimeframeMinutes) + '). Buka tab Data lalu tekan Ambil / Refresh Data.');
          }
          Core.validateCandles(rtFeed.candles);
        }

        if (!account) {
          syn = source === 'synthetic' ? collectSynthetic() : null;
          if (source === 'imported' && !state.imported) throw new Error('Belum ada data impor. Buka tab Data lalu pilih file CSV/JSON.');
          account = Core.createPaperAccount({ strategyId: strategyId, settings: settings });
          account.sourceType = source;
          account.seed = syn ? syn.seed : null;
          if (source === 'imported') account.sourceName = state.imported.name;
          else if (source === 'realtime') account.sourceName = realtimeSourceKey();
          else account.sourceName = null;
        } else {
          if (account.strategyId !== strategyId) {
            throw new Error('Akun paper memakai strategi "' + account.strategyId + '". Pilih strategi itu atau tekan Reset Akun.');
          }
          if (!settingsMatch(account.settings, settings)) {
            throw new Error('Pengaturan risiko/timeframe berbeda dari akun paper. Kembalikan pengaturan semula atau tekan Reset Akun.');
          }
          if ((account.sourceType || 'synthetic') !== source) {
            throw new Error('Akun paper dibuat dengan sumber data berbeda (' + (account.sourceType || 'synthetic') + '). Tekan Reset Akun untuk mengganti sumber data.');
          }
          if (source === 'synthetic') {
            syn = collectSynthetic();
            if (Number(account.seed) !== syn.seed) {
              throw new Error('Seed data sintetis berbeda dari akun paper (' + account.seed + '). Kembalikan seed semula atau tekan Reset Akun.');
            }
          } else if (source === 'imported') {
            if (!state.imported) throw new Error('Belum ada data impor. Buka tab Data lalu pilih file CSV/JSON.');
            if ((account.sourceName || '') !== state.imported.name) {
              throw new Error('File data impor berbeda dari akun paper (' + (account.sourceName || '-') + '). Tekan Reset Akun untuk memakai file baru.');
            }
          } else {
            if ((account.sourceName || '') !== realtimeSourceKey()) {
              throw new Error('Data real-time berbeda dari akun paper (' + (account.sourceName || '-') + '). Tekan Reset Akun untuk memakai simbol/provider/timeframe baru.');
            }
          }
        }

        var pending = [];
        if (source === 'synthetic') {
          windowBars = readNumber('paper-window', 'Jumlah candle baru', { integer: true, min: 50, max: 2000 });
          syn = syn || collectSynthetic();
          var target = account.candles.length + windowBars;
          if (target > MAX_SYNTHETIC_BARS) {
            throw new Error('Batas data sintetis akun paper ' + MAX_SYNTHETIC_BARS + ' bar. Tekan Reset Akun untuk memulai lagi.');
          }
          var generated = Core.generateSyntheticCandles({
            bars: target,
            seed: syn.seed,
            baseTimeframeMinutes: account.settings.baseTimeframeMinutes
          });
          for (var i = 0; i < generated.length; i += 1) {
            if (account.lastCandleTime === null || generated[i].time > account.lastCandleTime) pending.push(generated[i]);
          }
        } else if (source === 'imported') {
          for (var j = 0; j < state.imported.candles.length; j += 1) {
            var c = state.imported.candles[j];
            if (account.lastCandleTime === null || c.time > account.lastCandleTime) pending.push(c);
          }
          if (!pending.length) {
            state.paper.error = null;
            state.paper.outcome = null;
            state.paper.notice = 'Tidak ada candle baru pada data impor. Akun paper tidak berubah.';
            renderPaper();
            return;
          }
        } else {
          for (var k = 0; k < rtFeed.candles.length; k += 1) {
            var rc = rtFeed.candles[k];
            if (account.lastCandleTime === null || rc.time > account.lastCandleTime) pending.push(rc);
          }
          if (!pending.length) {
            state.paper.error = null;
            state.paper.outcome = null;
            state.paper.notice = 'Tidak ada candle close baru pada data real-time. Akun paper tidak berubah.';
            renderPaper();
            return;
          }
        }

        var outcome = Core.replayPaperAccount({ account: account, newCandles: pending, minBars: PAPER_MIN_BARS });
        state.paper.account = outcome.account;
        state.paper.outcome = {
          appended: outcome.appended,
          ready: outcome.ready,
          newTrades: outcome.newTrades
        };
        state.paper.error = null;
        state.paper.notice = outcome.ready ? null : ('Data terkumpul ' + outcome.account.candles.length + ' bar; minimal ' + PAPER_MIN_BARS + ' bar agar replay berjalan.');

        var saved = storageSet(PAPER_KEY, JSON.stringify(outcome.account));
        if (!saved) {
          state.paper.error = 'Akun paper gagal disimpan ke penyimpanan perangkat (mungkin penuh). Data di layar tetap diperbarui, tetapi tidak akan bertahan setelah aplikasi ditutup.';
        }
        // Simpan juga preferensi sumber/settings yang dipakai.
        state.prefs.settings = settings;
        state.prefs.synthetic = syn ? { bars: syn.bars, seed: syn.seed } : state.prefs.synthetic;
        state.prefs.source = source;
        savePrefs();
        renderPaper();
      } catch (err) {
        state.paper.error = err && err.message ? err.message : String(err);
        state.paper.notice = null;
        renderPaper();
      } finally {
        state.busy = false;
        setBtnBusy(btn, false);
      }
    }, 40);
  }

  var resetArmed = false;
  var resetTimer = null;

  function onPaperReset() {
    var btn = $('paper-reset');
    if (!resetArmed) {
      resetArmed = true;
      btn.textContent = 'Tekan lagi untuk reset';
      btn.classList.add('armed');
      resetTimer = setTimeout(function () {
        resetArmed = false;
        btn.textContent = 'Reset Akun';
        btn.classList.remove('armed');
      }, 4000);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    btn.textContent = 'Reset Akun';
    btn.classList.remove('armed');
    storageRemove(PAPER_KEY);
    state.paper.account = null;
    state.paper.outcome = null;
    state.paper.error = null;
    state.paper.notice = 'Akun paper direset.';
    renderPaper();
  }

  // ---------- DATA ----------
  function refreshImportInfo() {
    var info = $('data-import-info');
    if (state.imported) {
      var cs = state.imported.candles;
      info.textContent = 'Terpakai: ' + state.imported.name + ' \u2014 ' + cs.length + ' bar (' + fmtTime(cs[0].time) + ' s/d ' + fmtTime(cs[cs.length - 1].time) + ').';
    } else {
      info.textContent = 'Format CSV: time,open,high,low,close,volume (volume opsional). Maks 5000 bar. JSON: array candle dengan time dalam milidetik epoch.';
    }
  }

  function updateDataUI() {
    var source = currentSource();
    $('data-realtime').classList.toggle('hidden', source !== 'realtime');
    $('data-synth').classList.toggle('hidden', source !== 'synthetic');
    $('data-import').classList.toggle('hidden', source !== 'imported');
    refreshImportInfo();
    renderDataSummary();
    renderRealtimeStatus();
    updateSourceBadges();
  }

  function handleFile(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    clearDataError();
    hideDataOk();
    $('data-import-info').textContent = 'Membaca ' + file.name + '...';
    input.disabled = true;
    var reader = new FileReader();
    reader.onerror = function () {
      input.disabled = false;
      input.value = '';
      refreshImportInfo();
      showDataError('Gagal membaca file.');
    };
    reader.onload = function () {
      input.disabled = false;
      input.value = '';
      try {
        var text = String(reader.result || '');
        if (text.length > 4 * 1024 * 1024) throw new Error('File terlalu besar (maks 4 MB).');
        var name = file.name || 'data';
        var trimmed = text.replace(/^\uFEFF/, '').trim();
        var candles;
        if (/\.json$/i.test(name) || trimmed.charAt(0) === '[' || trimmed.charAt(0) === '{') {
          var parsed;
          try {
            parsed = JSON.parse(trimmed);
          } catch (e) {
            throw new Error('File JSON tidak valid.');
          }
          candles = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.candles) ? parsed.candles : null);
          if (!candles) throw new Error('JSON harus berisi array candle atau { candles: [...] }.');
        } else {
          candles = Core.parseCsvCandles(text);
        }
        if (!Array.isArray(candles)) throw new Error('Data candle tidak valid.');
        if (candles.length > 5000) {
          throw new Error('Data terlalu banyak untuk aplikasi HP (maks 5000 bar; file berisi ' + candles.length + ' bar).');
        }
        // Normalisasi ke objek polos dengan angka; validasi ketat setelahnya.
        var clean = [];
        for (var i = 0; i < candles.length; i += 1) {
          var c = candles[i] || {};
          clean.push({
            time: Number(c.time),
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: c.volume === undefined || c.volume === null || c.volume === '' ? 0 : Number(c.volume)
          });
        }
        Core.validateCandles(clean);
        state.imported = { name: name, candles: clean };
        state.prefs.source = 'imported';
        savePrefs();
        var radio = document.querySelector('input[name="source"][value="imported"]');
        if (radio) radio.checked = true;
        state.data.preview = clean.slice(-5);
        clearDataError();
        invalidateResults();
        updateDataUI();
        renderDataPreview();
      } catch (err) {
        refreshImportInfo();
        showDataError('Gagal memuat file: ' + (err && err.message ? err.message : String(err)));
      }
    };
    reader.readAsText(file);
  }

  function applyDataSettings() {
    clearDataError();
    hideDataOk();
    try {
      var settings = collectSettings();
      var source = currentSource();
      var preview;
      if (source === 'realtime') {
        var feed = state.realtime.data;
        if (!feed) throw new Error('Belum ada data real-time. Tekan Ambil / Refresh Data terlebih dahulu.');
        if (feed.provider !== $('rt-provider').value || feed.symbolId !== $('rt-symbol').value) {
          throw new Error('Pilihan provider/simbol berubah. Tekan Ambil / Refresh Data terlebih dahulu.');
        }
        if (feed.timeframeMinutes !== settings.baseTimeframeMinutes) {
          throw new Error('Timeframe data real-time (' + tfLabel(feed.timeframeMinutes) + ') berbeda dari pengaturan. Tekan Ambil / Refresh Data untuk timeframe baru.');
        }
        Core.validateCandles(feed.candles);
        preview = feed.candles.slice(-5);
      } else if (source === 'imported') {
        if (!state.imported) throw new Error('Belum ada file impor. Pilih file CSV/JSON terlebih dahulu.');
        Core.validateCandles(state.imported.candles);
        preview = state.imported.candles.slice(-5);
      } else {
        var syn = collectSynthetic();
        var all = Core.generateSyntheticCandles({
          bars: syn.bars,
          seed: syn.seed,
          baseTimeframeMinutes: settings.baseTimeframeMinutes
        });
        state.prefs.synthetic = syn;
        preview = all.slice(-5);
      }
      state.prefs.settings = settings;
      state.prefs.source = source;
      state.data.preview = preview;
      savePrefs();
      invalidateResults();
      updateDataUI();
      renderDataPreview();
      var ok = $('data-ok');
      ok.textContent = 'Pengaturan & data siap dipakai.';
      ok.classList.remove('hidden');
      setTimeout(function () { ok.classList.add('hidden'); }, 3000);
    } catch (err) {
      showDataError(err && err.message ? err.message : String(err));
    }
  }

  function onConfigEdited() {
    clearDataError();
    try {
      state.prefs.synthetic = collectSynthetic();
      savePrefs();
    } catch (e) { /* tampilkan di ringkasan */ }
    invalidateResults();
    updateSourceBadges();
    renderDataSummary();
  }

  function onSettingsEdited() {
    hideDataOk();
    try {
      state.prefs.settings = collectSettings();
      savePrefs();
    } catch (e) { /* validasi saat dijalankan/disimpan */ }
    invalidateResults();
    updateSourceBadges();
    renderDataSummary();
    renderRealtimeStatus();
  }

  function onSourceChanged() {
    clearDataError();
    hideDataOk();
    state.prefs.source = currentSource();
    savePrefs();
    state.data.preview = null;
    if (state.prefs.source === 'synthetic') {
      try {
        var syn = collectSynthetic();
        var settings = collectSettings();
        var generated = Core.generateSyntheticCandles({
          bars: syn.bars,
          seed: syn.seed,
          baseTimeframeMinutes: settings.baseTimeframeMinutes
        });
        state.data.preview = generated.slice(-5);
      } catch (e) { state.data.preview = null; }
    } else if (state.prefs.source === 'imported') {
      if (state.imported) state.data.preview = state.imported.candles.slice(-5);
    } else if (state.prefs.source === 'realtime') {
      var d = state.realtime.data;
      if (d && realtimeMatchesSelection(d)) state.data.preview = d.candles.slice(-5);
      var needFetch = !d || !realtimeMatchesSelection(d);
      if (needFetch && hasNativeBridge()) {
        invalidateResults();
        updateDataUI();
        renderDataPreview();
        requestMarketData({ auto: true });
        return;
      }
      if (needFetch && !hasNativeBridge()) {
        state.realtime.error = 'Pengambilan data pasar hanya tersedia di aplikasi Android (APK). Di browser gunakan data sintetis atau impor.';
        showDataError(state.realtime.error);
      }
    }
    invalidateResults();
    updateDataUI();
    renderDataPreview();
  }

  // ---------- INFO ----------
  function renderInfo() {
    var html = '';
    Core.listStrategies().forEach(function (s) {
      html += '<div class="strategy-item"><h3>' + esc(s.name) + '</h3><p>' + esc(s.description) + '</p><code>' + esc(JSON.stringify(s.defaultParams)) + '</code></div>';
    });
    $('info-strategies').innerHTML = html;
  }

  // ---------- TABS ----------
  function switchTab(name) {
    if (TABS.indexOf(name) === -1) name = 'backtest';
    state.tab = name;
    var buttons = document.querySelectorAll('#tabs button');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].classList.toggle('active', buttons[i].getAttribute('data-tab') === name);
    }
    for (var j = 0; j < TABS.length; j += 1) {
      var sec = $('tab-' + TABS[j]);
      if (sec) sec.classList.toggle('active', TABS[j] === name);
    }
    if (name === 'data') {
      renderDataSummary();
      renderDataPreview();
      renderRealtimeStatus();
    } else if (name === 'paper') {
      renderPaper();
    } else if (name === 'scan') {
      renderScan();
    } else if (name === 'backtest') {
      renderBacktest();
    }
    window.scrollTo(0, 0);
  }

  function bindEvents() {
    var buttons = document.querySelectorAll('#tabs button');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].addEventListener('click', function () { switchTab(this.getAttribute('data-tab')); });
    }
    $('bt-run').addEventListener('click', runBacktestAction);
    $('bt-results').addEventListener('click', function (ev) {
      var node = ev.target;
      while (node && node !== this && !(node.getAttribute && node.getAttribute('data-toggle'))) node = node.parentNode;
      if (!node || node === this || !node.getAttribute) return;
      var id = node.getAttribute('data-toggle');
      state.backtest.expanded[id] = !state.backtest.expanded[id];
      renderBacktest();
    });
    $('scan-run').addEventListener('click', runScanAction);
    $('paper-run').addEventListener('click', runPaperAction);
    $('paper-reset').addEventListener('click', onPaperReset);
    $('data-apply').addEventListener('click', applyDataSettings);
    $('data-file').addEventListener('change', function () { handleFile(this); });
    var radios = document.querySelectorAll('input[name="source"]');
    for (var r = 0; r < radios.length; r += 1) {
      radios[r].addEventListener('change', onSourceChanged);
    }
    $('data-bars').addEventListener('input', onConfigEdited);
    $('data-seed').addEventListener('input', onConfigEdited);
    $('rt-refresh').addEventListener('click', function () { requestMarketData(); });
    $('rt-provider').addEventListener('change', onRealtimeSelectionChanged);
    $('rt-symbol').addEventListener('change', onRealtimeSelectionChanged);
    $('rt-autorefresh').addEventListener('change', onAutoRefreshChanged);
    $('rt-key-clear').addEventListener('click', onClearApiKey);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') realtimeTick();
    });
    ['set-balance', 'set-risk', 'set-atr', 'set-rr', 'set-fee', 'set-slip', 'set-maxpos', 'set-timeframe'].forEach(function (id) {
      $(id).addEventListener('change', onSettingsEdited);
    });
  }

  // ---------- BOOT ----------
  function boot() {
    window.__tradingMarketResponse = handleMarketResponse;
    loadPrefs();
    loadPaperFromStorage();
    populateStrategySelects();
    populateRealtimeControls();
    if (state.paper.account) {
      var exists = false;
      for (var i = 0; i < $('paper-strategy').options.length; i += 1) {
        if ($('paper-strategy').options[i].value === state.paper.account.strategyId) exists = true;
      }
      if (exists) $('paper-strategy').value = state.paper.account.strategyId;
    }
    applyPrefsToInputs();
    state.prefs.source = currentSource();
    bindEvents();
    renderInfo();
    switchTab('backtest');
    updateDataUI();
    renderPaper();
    updateRealtimeBusyUI();
    state.realtime.timer = setInterval(realtimeTick, 15000);
    if (state.prefs.source === 'realtime' && hasNativeBridge()) {
      setTimeout(function () {
        if (currentSource() === 'realtime' && !state.realtime.data && !state.realtime.loading && !state.realtime.error) {
          requestMarketData({ auto: true });
        }
      }, 300);
    }
  }

  boot();
})();
