(function () {
  'use strict';

  const STORAGE_KEY = 'aiwd_admin_key';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const els = {
    loginView: $('#login-view'),
    loginForm: $('#login-form'),
    adminKey: $('#admin-key'),
    loginError: $('#login-error'),
    appView: $('#app-view'),
    sidebar: $('#sidebar'),
    sidebarBackdrop: $('#sidebar-backdrop'),
    nav: $('#nav'),
    content: $('#content'),
    pageTitle: $('#page-title'),
    modeBadge: $('#mode-badge'),
    sidebarMode: $('#sidebar-mode'),
    menuToggle: $('#menu-toggle'),
    refreshBtn: $('#refresh-btn'),
    logoutBtn: $('#logout-btn'),
    modalRoot: $('#modal-root'),
    modalBody: $('#modal-body'),
    modalTitle: $('#modal-title'),
    modalClose: $('#modal-close'),
    modalBackdrop: $('#modal-backdrop'),
    toastRoot: $('#toast-root'),
  };

  const PAGE_TITLES = {
    overview: 'Overview',
    clients: 'Clients',
    conversations: 'Percakapan',
    projects: 'Proyek',
    requests: 'Request Client',
    maintenance: 'Maintenance',
    reports: 'Laporan',
    activities: 'Aktivitas AI',
    simulator: 'Simulator WhatsApp',
  };

  const PROJECT_STATUSES = ['draft', 'planning', 'in_progress', 'testing', 'review', 'completed', 'maintenance', 'on_hold', 'cancelled'];
  const TASK_TYPES = ['health_check', 'error_check', 'database_check', 'api_check', 'performance_check', 'bug_fix', 'backup', 'full_check'];
  const TASK_FREQUENCIES = ['hourly', 'daily', 'weekly', 'monthly', 'manual'];
  const REQUEST_CATEGORIES = ['new_project', 'feature', 'bug', 'maintenance', 'question', 'other'];
  const REQUEST_STATUSES = ['new', 'reviewed', 'approved', 'in_progress', 'completed', 'rejected'];
  const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
  const AGENTS = ['client_support', 'developer_agent', 'problem_solver', 'deployment', 'github', 'maintenance', 'scheduler', 'whatsapp', 'notification', 'admin', 'website_form'];

  const BADGE_COLORS = {
    draft: 'slate', planning: 'purple', in_progress: 'blue', testing: 'purple', review: 'amber',
    completed: 'green', maintenance: 'teal', on_hold: 'amber', cancelled: 'red',
    new: 'blue', reviewed: 'slate', approved: 'teal', rejected: 'red',
    new_project: 'blue', feature: 'purple', bug: 'red', question: 'amber', other: 'slate',
    low: 'slate', medium: 'blue', high: 'amber', urgent: 'red',
    not_ready: 'slate', ready: 'blue', awaiting_approval: 'amber', deployed: 'green',
    active: 'green', inactive: 'slate', blocked: 'red', open: 'green', pending: 'amber', closed: 'slate',
    success: 'green', warning: 'amber', failed: 'red', info: 'slate',
    received: 'slate', queued: 'amber', sent: 'green', delivered: 'green', read: 'blue',
    hourly: 'purple', daily: 'blue', weekly: 'teal', monthly: 'amber', manual: 'slate',
    whatsapp: 'green', system: 'slate', running: 'blue', inbound: 'slate', outbound: 'blue',
  };

  const state = {
    key: sessionStorage.getItem(STORAGE_KEY) || '',
    page: 'overview',
    overview: null,
    projectsCache: [],
    clientsCache: [],
    modalProjectId: null,
    pageNum: { clients: 1, conversations: 1, projects: 1, requests: 1, tasks: 1, logs: 1, reports: 1, activities: 1 },
    filters: {
      clients: { search: '' },
      conversations: { search: '', client_id: '', clientLabel: '' },
      projects: { search: '', status: '' },
      requests: { search: '', status: '', category: '' },
      logs: { project_id: '' },
      reports: { search: '', report_type: '', status: '' },
      activities: { search: '', agent: '', status: '' },
    },
    simulatorResult: null,
    liveSig: {},
    liveInboxSig: '',
    simResultSig: '',
    waBotStatus: null,
    waBotSig: '',
    modalConversationId: null,
    modalConversationSig: '',
  };

  const LIVE_REFRESH_MS = 3500;
  const LIVE_PAGES = ['overview', 'conversations', 'projects', 'requests'];
  const ACTIVE_PROJECT_STATUSES = ['planning', 'in_progress', 'testing', 'review'];

  let projectPollTimer = null;
  let liveTimer = null;
  let liveBusy = false;

  // ---------------------------------------------------------------------------
  // Utilitas
  // ---------------------------------------------------------------------------
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));
  }

  function pretty(value) {
    return String(value ?? '-').replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  }

  function badge(value) {
    if (value === null || value === undefined || value === '') return '<span class="muted">-</span>';
    const color = BADGE_COLORS[value] || 'slate';
    return `<span class="badge badge-${color}">${esc(pretty(value))}</span>`;
  }

  function fmtDate(value) {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return esc(value);
    return date.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function fmtDateOnly(value) {
    if (!value) return '-';
    let date = value;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      const parts = value.slice(0, 10).split('-');
      date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    } else {
      date = new Date(value);
    }
    if (Number.isNaN(date.getTime())) return esc(value);
    return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function fmtBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / 1024 / 1024).toFixed(2)} MB`;
  }

  function fmtDuration(ms) {
    const value = Number(ms) || 0;
    if (value < 1000) return `${value} ms`;
    return `${(value / 1000).toFixed(1)} dtk`;
  }

  function safeLink(url, label) {
    if (!url) return '-';
    const text = String(url);
    if (!/^https?:\/\//i.test(text)) return esc(text);
    return `<a href="${esc(text)}" target="_blank" rel="noopener noreferrer">${esc(label || text)}</a>`;
  }

  function compactJson(value) {
    try {
      return JSON.stringify(value) || '';
    } catch {
      return String(value);
    }
  }

  function truncate(text, max = 160) {
    const value = String(text ?? '');
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
  }

  function toast(message, type = 'info') {
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.textContent = message;
    els.toastRoot.appendChild(node);
    setTimeout(() => node.remove(), 5000);
  }

  function debounce(fn, wait) {
    let timer = null;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------
  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const headers = {};
    if (state.key) headers['x-admin-key'] = state.key;
    let body;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    let response;
    try {
      response = await fetch(`/api${path}`, { method, headers, body });
    } catch (error) {
      throw new Error('Tidak dapat terhubung ke server. Pastikan server berjalan dan coba lagi.');
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      payload = null;
    }

    if (response.status === 401 && !options.skipAuth) {
      handleUnauthorized();
      const error = new Error('Sesi admin tidak valid. Silakan masuk kembali.');
      error.status = 401;
      throw error;
    }
    if (!response.ok) {
      const message = payload?.error?.message || payload?.message || `Permintaan gagal (HTTP ${response.status}).`;
      const error = new Error(message);
      error.status = response.status;
      error.details = payload?.error?.details;
      throw error;
    }
    return payload || { success: true };
  }

  function queryString(params) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
    });
    const text = search.toString();
    return text ? `?${text}` : '';
  }

  // ---------------------------------------------------------------------------
  // Auth & shell
  // ---------------------------------------------------------------------------
  function clearKey() {
    state.key = '';
    sessionStorage.removeItem(STORAGE_KEY);
  }

  function handleUnauthorized() {
    clearKey();
    closeModal();
    showLogin('Sesi admin berakhir atau kunci tidak valid. Silakan masuk kembali.');
  }

  function showLogin(message = '') {
    stopLiveRefresh();
    els.appView.classList.add('hidden');
    els.loginView.classList.remove('hidden');
    els.loginError.textContent = message;
    els.adminKey.value = '';
    setTimeout(() => els.adminKey.focus(), 30);
  }

  function showApp() {
    els.loginView.classList.add('hidden');
    els.appView.classList.remove('hidden');
    startLiveRefresh();
  }

  function applySystem(system) {
    if (!system) return;
    const parts = [];
    if (system.ai_mode === 'openai') {
      els.modeBadge.textContent = `AI: OpenAI (${system.ai_model || 'aktif'})`;
      els.modeBadge.classList.remove('warn');
    } else {
      els.modeBadge.textContent = 'AI: Mode Lokal';
      els.modeBadge.classList.add('warn');
    }
    parts.push(`OpenAI: ${system.ai_mode === 'openai' ? system.ai_model : 'belum dikonfigurasi (mode lokal)'}`);
    const waTransport = system.whatsapp_transport || (system.whatsapp_dry_run ? 'dry_run' : 'cloud_api');
    const whatsappLabel = waTransport === 'whatsapp_web'
      ? 'bot QR terhubung'
      : waTransport === 'cloud_api'
        ? 'Cloud API aktif'
        : (system.whatsapp_web_enabled ? 'bot QR belum tertaut / dry-run' : 'dry-run (belum dikonfigurasi)');
    parts.push(`WhatsApp: ${whatsappLabel}`);
    const hours = system.bot_operating_hours || null;
    if (hours) {
      parts.push(`Jam operasional bot: ${hours.label}${hours.enabled ? ` (${hours.is_open ? 'sedang buka' : 'sedang tutup'})` : ''}`);
    }
    parts.push(`GitHub: ${system.github_enabled ? (system.github_auto_push ? 'aktif + auto-push' : 'aktif') : 'nonaktif'}`);
    parts.push(`Auto-build chat: ${system.auto_build_from_chat ? 'aktif' : 'nonaktif'}`);
    parts.push(`Scheduler: ${system.scheduler?.running ? `aktif (${system.scheduler.interval_ms} ms)` : 'nonaktif'}`);
    parts.push(`Environment: ${system.environment}`);
    els.modeBadge.title = parts.join(' | ');
    const waShort = waTransport === 'whatsapp_web'
      ? 'QR terhubung'
      : waTransport === 'cloud_api'
        ? 'Cloud API'
        : (system.whatsapp_web_enabled ? 'QR belum tertaut' : 'dry-run');
    const botShort = hours ? (hours.enabled ? (hours.is_open ? 'Bot buka' : 'Bot tutup') : 'Bot 24 jam') : null;
    const botSuffix = botShort ? ` • ${botShort}` : '';
    els.sidebarMode.textContent = `WA ${waShort}${botSuffix} • GitHub ${system.github_enabled ? 'aktif' : 'off'} • Auto-build ${system.auto_build_from_chat ? 'on' : 'off'} • ${system.ai_mode === 'openai' ? 'OpenAI' : 'Mode Lokal'}`;
  }

  function setActiveNav(page) {
    $$('.nav-item', els.nav).forEach((button) => {
      button.classList.toggle('active', button.dataset.page === page);
    });
  }

  function openSidebar() {
    els.appView.classList.add('sidebar-open');
  }

  function closeSidebar() {
    els.appView.classList.remove('sidebar-open');
  }

  async function loadPage(name = state.page, { silent = false, live = false } = {}) {
    const page = PAGE_TITLES[name] ? name : 'overview';
    state.page = page;
    setActiveNav(page);
    els.pageTitle.textContent = PAGE_TITLES[page];
    closeSidebar();
    if (!silent) els.content.innerHTML = '<div class="loading">Memuat data...</div>';

    const loaders = {
      overview: renderOverview,
      clients: renderClients,
      conversations: renderConversations,
      projects: renderProjects,
      requests: renderRequests,
      maintenance: renderMaintenance,
      reports: renderReports,
      activities: renderActivities,
      simulator: renderSimulator,
    };

    try {
      await loaders[page]({ live });
    } catch (error) {
      if (error.status === 401) return;
      // Live refresh tidak boleh menimpa halaman dengan pesan error karena gangguan jaringan sesaat.
      if (live) return;
      els.content.innerHTML = `<div class="alert alert-danger">Gagal memuat data: ${esc(error.message)}</div>`;
    }
  }

  // ---------------------------------------------------------------------------
  // Live refresh (tanpa reload manual): pesan masuk, percakapan, request, dan proyek
  // ---------------------------------------------------------------------------
  function liveUnchanged(key, data, live) {
    const sig = JSON.stringify(data);
    const unchanged = Boolean(live) && state.liveSig[key] === sig;
    if (!unchanged) state.liveSig[key] = sig;
    return unchanged;
  }

  function stopLiveRefresh() {
    if (liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
  }

  function startLiveRefresh() {
    if (liveTimer) return;
    liveTimer = setInterval(() => { liveTick(); }, LIVE_REFRESH_MS);
  }

  function isEditingField() {
    const active = document.activeElement;
    if (!active || active === document.body) return false;
    const tag = active.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
    return els.content.contains(active) || els.modalBody.contains(active);
  }

  async function liveTick() {
    if (liveBusy) return;
    if (!state.key || els.appView.classList.contains('hidden')) return;
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    const modalOpen = !els.modalRoot.classList.contains('hidden');
    if (isEditingField()) {
      // Saat mengisi form simulator, status bot QR tetap diperbarui agar QR tidak kedaluwarsa di layar.
      if (!modalOpen && state.page === 'simulator') {
        liveBusy = true;
        try {
          await refreshWhatsAppBotStatus();
        } catch (error) {
          // abaikan
        } finally {
          liveBusy = false;
        }
      }
      return;
    }
    liveBusy = true;
    try {
      if (modalOpen) {
        if (state.modalConversationId) await refreshOpenConversationLive(state.modalConversationId);
        return;
      }
      if (state.page === 'simulator') {
        await refreshSimulatorLive();
        return;
      }
      if (LIVE_PAGES.includes(state.page)) {
        const scrollY = window.scrollY;
        await loadPage(state.page, { silent: true, live: true });
        if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
      }
    } catch (error) {
      // Gangguan jaringan sesaat diabaikan; percobaan berikutnya akan mengulang otomatis.
    } finally {
      liveBusy = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Modal
  // ---------------------------------------------------------------------------
  function openModal(title, html, { wide = false } = {}) {
    clearTimeout(projectPollTimer);
    state.modalProjectId = null;
    state.modalConversationId = null;
    state.modalConversationSig = '';
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = html;
    els.modalRoot.querySelector('.modal').classList.toggle('wide', Boolean(wide));
    els.modalRoot.classList.remove('hidden');
    els.modalBody.scrollTop = 0;
  }

  function closeModal() {
    clearTimeout(projectPollTimer);
    state.modalProjectId = null;
    state.modalConversationId = null;
    state.modalConversationSig = '';
    els.modalRoot.classList.add('hidden');
    els.modalBody.innerHTML = '';
  }

  function fieldHtml(field) {
    const id = `field_${field.name}`;
    const required = field.required ? 'required' : '';
    const full = field.full ? ' full' : '';
    const hint = field.hint ? `<span class="hint">${esc(field.hint)}</span>` : '';
    const value = field.value ?? '';

    if (field.type === 'checkbox') {
      return `<div class="field checkbox${full}"><input id="${id}" name="${esc(field.name)}" type="checkbox" ${field.value ? 'checked' : ''}><label for="${id}">${esc(field.label)}</label>${hint}</div>`;
    }

    let control;
    if (field.type === 'textarea') {
      control = `<textarea id="${id}" name="${esc(field.name)}" rows="${field.rows || 4}" placeholder="${esc(field.placeholder || '')}" ${required}>${esc(value)}</textarea>`;
    } else if (field.type === 'select') {
      control = `<select id="${id}" name="${esc(field.name)}" ${required}>${(field.options || []).map((option) => (
        `<option value="${esc(option.value)}" ${String(option.value) === String(value) ? 'selected' : ''}>${esc(option.label)}</option>`
      )).join('')}</select>`;
    } else {
      const extra = [
        field.min !== undefined ? `min="${field.min}"` : '',
        field.max !== undefined ? `max="${field.max}"` : '',
        field.step !== undefined ? `step="${field.step}"` : '',
      ].filter(Boolean).join(' ');
      control = `<input id="${id}" name="${esc(field.name)}" type="${field.type || 'text'}" value="${esc(value)}" placeholder="${esc(field.placeholder || '')}" ${required} ${extra}>`;
    }
    return `<div class="field${full}"><label for="${id}">${esc(field.label)}</label>${control}${hint}</div>`;
  }

  function openFormModal({ title, fields, submitLabel = 'Simpan', intro = '', wide = false, onSubmit }) {
    const html = `
      ${intro ? `<div class="alert alert-info">${esc(intro)}</div>` : ''}
      <form id="modal-form" autocomplete="off">
        <div class="form-grid">${fields.map(fieldHtml).join('')}</div>
        <div class="form-actions">
          <button type="button" class="btn btn-ghost" id="modal-cancel">Batal</button>
          <button type="submit" class="btn btn-primary" id="modal-submit">${esc(submitLabel)}</button>
        </div>
      </form>`;
    openModal(title, html, { wide });

    const form = $('#modal-form', els.modalBody);
    $('#modal-cancel', els.modalBody).addEventListener('click', closeModal);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = {};
      for (const field of fields) {
        const element = form.elements[field.name];
        if (!element) continue;
        if (field.type === 'checkbox') values[field.name] = element.checked;
        else if (field.type === 'number') values[field.name] = element.value === '' ? null : Number(element.value);
        else values[field.name] = element.value;
      }
      const submitBtn = $('#modal-submit', els.modalBody);
      const originalLabel = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memproses...';
      try {
        const result = await onSubmit(values);
        if (result !== false && !els.modalRoot.classList.contains('hidden')) {
          // onSubmit yang ingin membuka modal lain sudah menutup/mengganti modal sendiri.
          if ($('#modal-submit', els.modalBody) === submitBtn) closeModal();
        }
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        if (document.body.contains(submitBtn)) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalLabel;
        }
      }
    });

    const first = form.querySelector('input:not([type="checkbox"]), select, textarea');
    if (first) first.focus();
  }

  function kvRows(pairs) {
    return pairs
      .filter((pair) => Array.isArray(pair) && pair[1] !== undefined && pair[1] !== null)
      .map(([key, value]) => `<dt>${esc(key)}</dt><dd>${value}</dd>`)
      .join('');
  }

  function paginationHtml(meta, pageKey) {
    if (!meta) return '';
    return `<div class="pagination">
      <span>Halaman ${esc(meta.page)} dari ${esc(meta.totalPages)} • total ${esc(meta.total)} data</span>
      <div class="btn-group">
        <button type="button" class="btn btn-ghost btn-sm" data-goto-page="${esc(pageKey)}" data-delta="-1" ${meta.page <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
        <button type="button" class="btn btn-ghost btn-sm" data-goto-page="${esc(pageKey)}" data-delta="1" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Berikutnya ›</button>
      </div>
    </div>`;
  }

  function optionsHtml(values, selected, { includeEmpty = false, emptyLabel = 'Semua' } = {}) {
    const items = values.map((value) => ({ value, label: pretty(value) }));
    if (includeEmpty) items.unshift({ value: '', label: emptyLabel });
    return items.map((item) => `<option value="${esc(item.value)}" ${String(item.value) === String(selected ?? '') ? 'selected' : ''}>${esc(item.label)}</option>`).join('');
  }

  // ---------------------------------------------------------------------------
  // Overview
  // ---------------------------------------------------------------------------
  async function renderOverview({ live = false } = {}) {
    const res = await api('/dashboard/overview');
    const data = res.data;
    state.overview = data;
    if (liveUnchanged('overview', data, live)) return;
    const { stats, system } = data;
    applySystem(system);

    const upcoming = data.upcoming_maintenance.length
      ? `<ul class="list-plain">${data.upcoming_maintenance.map((task) => `
          <li>
            <div class="li-title">${esc(task.title)} ${badge(task.frequency)}</div>
            <div class="li-sub">${esc(task.project_name)} • jadwal ${fmtDate(task.next_run_at)} • terakhir: ${badge(task.last_status || 'belum pernah')}</div>
          </li>`).join('')}</ul>`
      : '<div class="empty"><strong>Belum ada jadwal maintenance</strong>Tambahkan tugas maintenance pada halaman Maintenance.</div>';

    const recentProjects = data.recent_projects.length
      ? `<div class="table-wrap"><table><thead><tr><th>Proyek</th><th>Status</th><th>Deployment</th><th>Diperbarui</th><th></th></tr></thead><tbody>${data.recent_projects.map((project) => `
          <tr>
            <td><div class="cell-main">${esc(project.name)}</div><div class="cell-sub">${esc(project.client_name || project.business_name || '-')}</div></td>
            <td>${badge(project.status)}</td>
            <td>${badge(project.deployment_status)}</td>
            <td class="nowrap small muted">${fmtDate(project.updated_at)}</td>
            <td class="actions"><button type="button" class="btn btn-ghost btn-xs" data-open-project="${project.id}">Detail</button></td>
          </tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">Belum ada proyek.</div>';

    const recentRequests = data.recent_requests.length
      ? `<ul class="list-plain">${data.recent_requests.map((request) => `
          <li>
            <div class="li-title">${esc(request.title)}</div>
            <div class="li-sub">${esc(request.client_name || '-')} • ${badge(request.category)} ${badge(request.status)} • ${fmtDate(request.created_at)}</div>
          </li>`).join('')}</ul>`
      : '<div class="empty">Belum ada permintaan client.</div>';

    const recentActivities = data.recent_activities.length
      ? `<ul class="list-plain">${data.recent_activities.map((activity) => `
          <li>
            <div class="li-title">${badge(activity.agent)} ${badge(activity.status)} <span class="small muted">${esc(activity.action)}${activity.tool_name ? ` • ${esc(activity.tool_name)}` : ''}</span></div>
            <div class="li-sub">${esc(activity.summary || '-')} • ${fmtDate(activity.created_at)} <button type="button" class="btn btn-ghost btn-xs" data-open-activity="${activity.id}">Detail</button></div>
          </li>`).join('')}</ul>`
      : '<div class="empty">Belum ada aktivitas AI.</div>';

    const recentReports = data.recent_reports.length
      ? `<ul class="list-plain">${data.recent_reports.map((report) => `
          <li>
            <div class="li-title">${esc(report.title)}</div>
            <div class="li-sub">${esc(report.project_name)} • ${badge(report.report_type)} ${badge(report.status)} • ${fmtDate(report.created_at)} <button type="button" class="btn btn-ghost btn-xs" data-open-report="${report.id}">Lihat</button></div>
          </li>`).join('')}</ul>`
      : '<div class="empty">Belum ada laporan proyek.</div>';

    const statusBreakdown = data.project_status_breakdown.length
      ? data.project_status_breakdown.map((row) => `<span class="badge badge-blue">${esc(pretty(row.status))}: ${esc(row.total)}</span>`).join(' ')
      : '<span class="muted">Belum ada proyek</span>';

    els.content.innerHTML = `
      <div class="page-head">
        <div>
          <h2>Ringkasan Sistem</h2>
          <p>Data nyata dari database: client, proyek, permintaan, maintenance, laporan, dan aktivitas AI.</p>
        </div>
        <div class="btn-group">
          <button type="button" class="btn btn-primary" data-goto="simulator">Simulasi Pesan WA</button>
          <button type="button" class="btn btn-ghost" data-goto="projects">Kelola Proyek</button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card accent-blue"><div class="stat-label">Total Client</div><div class="stat-value">${esc(stats.total_clients)}</div><div class="stat-hint">${esc(stats.active_clients)} client aktif</div></div>
        <div class="stat-card accent-teal"><div class="stat-label">Total Proyek</div><div class="stat-value">${esc(stats.total_projects)}</div><div class="stat-hint">${esc(stats.active_projects)} aktif • ${esc(stats.completed_projects)} selesai</div></div>
        <div class="stat-card accent-amber"><div class="stat-label">Request Baru</div><div class="stat-value">${esc(stats.new_requests)}</div><div class="stat-hint">perlu ditinjau admin</div></div>
        <div class="stat-card ${stats.unresolved_issues > 0 ? 'accent-red' : 'accent-blue'}"><div class="stat-label">Masalah Belum Selesai</div><div class="stat-value">${esc(stats.unresolved_issues)}</div><div class="stat-hint">laporan bug terbuka</div></div>
        <div class="stat-card ${stats.failed_maintenance_tasks > 0 ? 'accent-red' : 'accent-green'}"><div class="stat-label">Maintenance Aktif</div><div class="stat-value">${esc(stats.active_maintenance_tasks)}</div><div class="stat-hint">${esc(stats.failed_maintenance_tasks)} tugas gagal terakhir</div></div>
      </div>

      <div class="grid-2 section">
        <div class="card">
          <div class="card-head"><h2>Status Sistem</h2><span class="small muted">${esc(system.environment)}</span></div>
          <div class="card-body">
            <dl class="kv">
              <dt>Lokasi Folder Proyek</dt><dd><span class="mono">${esc(system.projects_dir || '-')}</span> <span class="small muted">setiap proyek otomatis dibuatkan folder &amp; file awal di sini; file dapat diedit admin dari detail proyek</span></dd>
  <dt>Mode AI</dt><dd>${system.ai_mode === 'openai' ? `<span class="badge badge-green">OpenAI</span> <span class="mono">${esc(system.ai_model)}</span>` : '<span class="badge badge-amber">Mode Lokal</span> <span class="small muted">OPENAI_API_KEY belum diisi - generator template & balasan berbasis aturan</span>'}</dd>
              <dt>WhatsApp</dt><dd>${system.whatsapp_transport === 'whatsapp_web' ? '<span class="badge badge-green">Bot QR terhubung</span> <span class="small muted">login WhatsApp Web via scan QR</span>' : system.whatsapp_transport === 'cloud_api' || (system.whatsapp_configured && !system.whatsapp_dry_run) ? '<span class="badge badge-green">Cloud API aktif</span>' : (system.whatsapp_web_enabled ? '<span class="badge badge-amber">Bot QR belum tertaut</span> <span class="small muted">buka Simulator WA lalu scan QR</span>' : '<span class="badge badge-amber">Dry-run</span> <span class="small muted">token/phone ID belum diisi</span>')}</dd>
              <dt>GitHub</dt><dd>${system.github_enabled ? `<span class="badge badge-green">Aktif</span>${system.github_auto_push ? ' <span class="small muted">auto-push setelah build</span>' : ''}` : '<span class="badge badge-slate">Nonaktif</span> <span class="small muted">GITHUB_TOKEN belum diisi</span>'}</dd>
              <dt>Auto-build dari Chat</dt><dd>${system.auto_build_from_chat ? '<span class="badge badge-green">Aktif</span> <span class="small muted">permintaan proyek baru dari chat otomatis dibuatkan proyek & langsung dibangun</span>' : '<span class="badge badge-slate">Nonaktif</span> <span class="small muted">AUTO_BUILD_FROM_CHAT=false — proyek dibuat manual dari halaman Request</span>'}</dd>
              <dt>Scheduler</dt><dd>${system.scheduler?.running ? `<span class="badge badge-green">Berjalan</span> <span class="small muted">interval ${esc(system.scheduler.interval_ms)} ms</span>` : '<span class="badge badge-slate">Tidak berjalan</span>'}</dd>
              <dt>Sebaran Status Proyek</dt><dd><div class="chip-list">${statusBreakdown}</div></dd>
            </dl>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>Jadwal Maintenance Berikutnya</h2><button type="button" class="btn btn-ghost btn-sm" data-goto="maintenance">Kelola</button></div>
          <div class="card-body">${upcoming}</div>
        </div>
      </div>

      <div class="grid-2 section">
        <div class="card">
          <div class="card-head"><h2>Proyek Terbaru</h2></div>
          ${recentProjects}
        </div>
        <div class="card">
          <div class="card-head"><h2>Permintaan Terbaru</h2><button type="button" class="btn btn-ghost btn-sm" data-goto="requests">Semua</button></div>
          <div class="card-body">${recentRequests}</div>
        </div>
      </div>

      <div class="grid-2 section">
        <div class="card">
          <div class="card-head"><h2>Aktivitas AI Terbaru</h2><button type="button" class="btn btn-ghost btn-sm" data-goto="activities">Semua</button></div>
          <div class="card-body">${recentActivities}</div>
        </div>
        <div class="card">
          <div class="card-head"><h2>Laporan Terbaru</h2><button type="button" class="btn btn-ghost btn-sm" data-goto="reports">Semua</button></div>
          <div class="card-body">${recentReports}</div>
        </div>
      </div>
    `;
  }

  // ---------------------------------------------------------------------------
  // Clients
  // ---------------------------------------------------------------------------
  function openClientForm(client, { onSaved } = {}) {
    const editing = Boolean(client);
    const fields = [
      { name: 'wa_phone', label: 'Nomor WhatsApp', value: client?.wa_phone || '', required: true, placeholder: '081234567890 atau 6281234567890', hint: '8–15 digit; otomatis dinormalisasi ke format 62...' },
      { name: 'name', label: 'Nama', value: client?.name || '', placeholder: 'Nama kontak' },
      { name: 'business_name', label: 'Nama Bisnis', value: client?.business_name || '', placeholder: 'Nama usaha/brand' },
      { name: 'email', label: 'Email', type: 'email', value: client?.email || '', placeholder: 'nama@email.com' },
      { name: 'notes', label: 'Catatan', type: 'textarea', value: client?.notes || '', full: true, placeholder: 'Kebutuhan, preferensi, atau catatan penting lain' },
    ];
    if (editing) {
      fields.push({ name: 'status', label: 'Status', type: 'select', value: client.status, options: ['active', 'inactive', 'blocked'].map((value) => ({ value, label: pretty(value) })) });
    }

    openFormModal({
      title: editing ? `Edit Client: ${client.name || client.wa_phone}` : 'Tambah Client',
      fields,
      submitLabel: editing ? 'Simpan Perubahan' : 'Buat Client',
      onSubmit: async (values) => {
        const payload = { ...values };
        if (!editing) delete payload.status;
        const res = editing
          ? await api(`/clients/${client.id}`, { method: 'PUT', body: payload })
          : await api('/clients', { method: 'POST', body: payload });
        if (!editing) state.pageNum.clients = 1;
        toast(res.message || 'Client disimpan.', 'success');
        if (editing && onSaved) { await onSaved(res.data); return; }
        loadPage('clients');
      },
    });
  }

  async function renderClients() {
    const filters = state.filters.clients;
    const res = await api(`/clients${queryString({ page: state.pageNum.clients, limit: 12, search: filters.search })}`);
    const items = res.data;

    const rows = items.length
      ? items.map((client) => `
        <tr>
          <td><div class="cell-main">${esc(client.name || '(Tanpa nama)')}</div><div class="cell-sub">${esc(client.business_name || '-')}</div></td>
          <td class="nowrap mono">${esc(client.wa_phone)}</td>
          <td>${esc(client.email || '-')}</td>
          <td>${badge(client.status)}</td>
          <td class="nowrap">${esc(client.total_projects)} proyek<div class="cell-sub">${esc(client.total_requests)} request • ${esc(client.total_conversations)} percakapan</div></td>
          <td class="nowrap small muted">${fmtDate(client.created_at)}</td>
          <td class="actions">
            <button type="button" class="btn btn-ghost btn-xs" data-edit-client="${client.id}">Edit</button>
            <button type="button" class="btn btn-ghost btn-xs" data-client-conversations="${client.id}">Percakapan</button>
            ${client.status !== 'inactive' ? `<button type="button" class="btn btn-danger btn-xs" data-deactivate-client="${client.id}">Nonaktifkan</button>` : ''}
          </td>
        </tr>`).join('')
      : '<tr><td colspan="7"><div class="empty"><strong>Belum ada client</strong>Tambahkan client atau kirim pesan lewat Simulator WhatsApp.</div></td></tr>';

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Client</h2><p>Kelola data client yang terhubung lewat WhatsApp atau ditambahkan manual. Penghapusan bersifat nonaktif, bukan hapus permanen.</p></div>
        <button type="button" class="btn btn-primary" id="add-client-btn">+ Tambah Client</button>
      </div>
      <div class="card">
        <form class="filter-bar" id="client-filter-form">
          <div class="field"><label for="client-search">Cari client</label><input id="client-search" name="search" type="search" value="${esc(filters.search)}" placeholder="Nama, bisnis, nomor WA, atau email"></div>
          <button type="submit" class="btn btn-dark btn-sm">Cari</button>
          ${filters.search ? '<button type="button" class="btn btn-ghost btn-sm" id="client-search-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nama / Bisnis</th><th>WhatsApp</th><th>Email</th><th>Status</th><th>Aktivitas</th><th>Terdaftar</th><th>Aksi</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${paginationHtml(res.meta, 'clients')}
      </div>`;

    $('#add-client-btn').addEventListener('click', () => openClientForm(null));
    $('#client-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      filters.search = $('#client-search').value.trim();
      state.pageNum.clients = 1;
      loadPage('clients');
    });
    const resetBtn = $('#client-search-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => { filters.search = ''; state.pageNum.clients = 1; loadPage('clients'); });

    $$('[data-edit-client]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const client = items.find((item) => item.id === Number(button.dataset.editClient));
        if (client) openClientForm(client);
      });
    });
    $$('[data-client-conversations]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const client = items.find((item) => item.id === Number(button.dataset.clientConversations));
        if (!client) return;
        state.filters.conversations = { search: '', client_id: String(client.id), clientLabel: client.name || client.wa_phone };
        state.pageNum.conversations = 1;
        loadPage('conversations');
      });
    });
    $$('[data-deactivate-client]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        const client = items.find((item) => item.id === Number(button.dataset.deactivateClient));
        if (!client) return;
        if (!window.confirm(`Nonaktifkan client "${client.name || client.wa_phone}"? Data dan riwayat tetap tersimpan.`)) return;
        try {
          const result = await api(`/clients/${client.id}`, { method: 'DELETE' });
          toast(result.message || 'Client dinonaktifkan.', 'success');
          loadPage('clients');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Percakapan & animasi mengetik
  // ---------------------------------------------------------------------------
  function typingBubbleHtml(label = 'Agen sedang mengetik') {
    return `<div class="chat-msg outbound typing-bubble" role="status" aria-live="polite">
      <span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span>
      <span>${esc(label)}...</span>
    </div>`;
  }

  /** Menampilkan teks balasan sedikit demi sedikit seperti sedang diketik. */
  function typewriteElement(el, { speed = 16, maxSteps = 150 } = {}) {
    if (!el) return;
    const text = el.dataset.typewriterText ?? el.textContent ?? '';
    if (!text) return;
    el.dataset.typewriterText = text;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stepSize = Math.max(1, Math.ceil(text.length / maxSteps));
    el.textContent = '';
    el.classList.add('typing-cursor');
    let index = 0;
    const step = () => {
      index = Math.min(text.length, index + stepSize);
      el.textContent = text.slice(0, index);
      if (index < text.length) {
        window.setTimeout(step, speed);
      } else {
        el.classList.remove('typing-cursor');
      }
    };
    step();
  }

  function chatMessagesHtml(messages, { animateLast = false } = {}) {
    if (!messages.length) return '<div class="empty">Belum ada pesan pada percakapan ini.</div>';
    const lastIndex = messages.length - 1;
    const lastMessage = messages[lastIndex];
    const animateLastAi = animateLast && lastMessage
      && lastMessage.direction === 'outbound'
      && lastMessage.sender_type === 'ai';
    return messages.map((message, index) => {
      const side = message.direction === 'inbound' ? 'inbound' : 'outbound';
      const adminClass = message.sender_type === 'admin' ? ' admin' : '';
      const senderLabel = message.sender_type === 'client' ? 'Client' : message.sender_type === 'admin' ? 'Admin' : message.sender_type === 'ai' ? 'AI' : 'Sistem';
      const animate = animateLastAi && index === lastIndex;
      return `<div class="chat-msg ${side}${adminClass}">
        <div class="chat-meta"><strong>${esc(senderLabel)}</strong> ${badge(message.status)} ${message.dry_run ? '<span class="badge badge-amber">Dry-run</span>' : ''} <span>${fmtDate(message.created_at)}</span></div>
        <div class="chat-text${animate ? ' typing-cursor' : ''}"${animate ? ' data-typewriter="1"' : ''}>${esc(message.content)}</div>
      </div>`;
    }).join('');
  }

  async function openConversation(id) {
    let res;
    try {
      res = await api(`/conversations/${id}`);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    const conversation = res.data;
    const messages = conversation.messages || [];
    const title = conversation.client_name || conversation.wa_phone || `Percakapan #${id}`;

    openModal(`Percakapan: ${title}`, `
      <dl class="kv">
        ${kvRows([
          ['Client', `${esc(conversation.client_name || '-')}${conversation.business_name ? ` <span class="muted">(${esc(conversation.business_name)})</span>` : ''}`],
          ['WhatsApp', `<span class="mono">${esc(conversation.wa_phone || '-')}</span>`],
          ['Channel', badge(conversation.channel)],
          ['Status', badge(conversation.status)],
          ['Subjek', esc(conversation.subject || '-')],
          ['Terakhir aktif', fmtDate(conversation.last_message_at || conversation.updated_at)],
        ])}
      </dl>
      <div class="modal-section">
        <h3>Pesan (<span id="chat-count">${messages.length}</span>)</h3>
        <div class="chat" id="chat-list">${chatMessagesHtml(messages, { animateLast: true })}</div>
      </div>
      <div class="modal-section">
        <h3>Balas sebagai Admin</h3>
        <form id="reply-form">
          <textarea id="reply-content" rows="3" placeholder="Tulis balasan untuk client..." required maxlength="4096"></textarea>
          <div class="form-actions">
            <button type="button" class="btn btn-ghost" id="conv-refresh">⟳ Muat ulang</button>
            <button type="submit" class="btn btn-primary" id="reply-submit">Kirim Balasan</button>
          </div>
        </form>
        <p class="small muted">Jika WhatsApp belum dikonfigurasi (mode dry-run), balasan tetap tersimpan sebagai pesan keluar namun tidak dikirim ke Meta.</p>
      </div>
      <div class="modal-section">
        <div class="btn-group">
          ${conversation.status !== 'closed' ? '<button type="button" class="btn btn-ghost btn-sm" id="conv-close">Tandai Selesai</button>' : '<button type="button" class="btn btn-ghost btn-sm" id="conv-reopen">Buka Kembali</button>'}
          <button type="button" class="btn btn-danger btn-sm" id="conv-delete">Hapus Percakapan</button>
        </div>
      </div>
    `, { wide: true });

    state.modalConversationId = id;
    state.modalConversationSig = JSON.stringify(messages.map((message) => [message.id, message.status, message.dry_run]));
    const chatList = $('#chat-list', els.modalBody);
    chatList.scrollTop = chatList.scrollHeight;
    const typeTarget = $('[data-typewriter="1"]', chatList);
    if (typeTarget) typewriteElement(typeTarget);

    $('#conv-refresh', els.modalBody).addEventListener('click', () => openConversation(id));

    const replyForm = $('#reply-form', els.modalBody);
    replyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const content = $('#reply-content', els.modalBody).value.trim();
      if (!content) return;
      const submitBtn = $('#reply-submit', els.modalBody);
      submitBtn.disabled = true;
      submitBtn.textContent = 'Mengirim...';
      try {
        const result = await api(`/conversations/${id}/messages`, { method: 'POST', body: { content } });
        toast(result.message || 'Balasan tersimpan.', result.data?.delivery?.error ? 'error' : 'success');
        await openConversation(id);
        if (state.page === 'conversations' || state.page === 'overview') loadPage(state.page, { silent: true });
      } catch (error) {
        toast(error.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim Balasan';
      }
    });

    const closeBtn = $('#conv-close', els.modalBody);
    if (closeBtn) closeBtn.addEventListener('click', () => updateConversationStatus(id, 'closed'));
    const reopenBtn = $('#conv-reopen', els.modalBody);
    if (reopenBtn) reopenBtn.addEventListener('click', () => updateConversationStatus(id, 'open'));
    $('#conv-delete', els.modalBody).addEventListener('click', async () => {
      if (!window.confirm('Hapus percakapan ini beserta seluruh pesannya? Tindakan ini tidak dapat dibatalkan.')) return;
      try {
        const result = await api(`/conversations/${id}`, { method: 'DELETE' });
        closeModal();
        toast(result.message || 'Percakapan dihapus.', 'success');
        loadPage(state.page, { silent: true });
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }

  async function refreshOpenConversationLive(id) {
    if (state.modalConversationId !== id) return;
    const replyBox = $('#reply-content', els.modalBody);
    if (replyBox && replyBox.value.trim()) return;

    let res;
    try {
      res = await api(`/conversations/${id}`);
    } catch (error) {
      return;
    }
    if (state.modalConversationId !== id) return;
    const messages = res.data.messages || [];
    const sig = JSON.stringify(messages.map((message) => [message.id, message.status, message.dry_run]));
    if (sig === state.modalConversationSig) return;
    state.modalConversationSig = sig;

    const chatList = $('#chat-list', els.modalBody);
    if (!chatList) return;
    const nearBottom = chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 80;
    chatList.innerHTML = chatMessagesHtml(messages);
    const countEl = $('#chat-count', els.modalBody);
    if (countEl) countEl.textContent = String(messages.length);
    if (nearBottom) chatList.scrollTop = chatList.scrollHeight;
  }

  async function updateConversationStatus(id, status) {
    try {
      await api(`/conversations/${id}`, { method: 'PUT', body: { status } });
      toast(`Status percakapan diubah menjadi ${pretty(status)}.`, 'success');
      await openConversation(id);
      loadPage(state.page, { silent: true });
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function renderConversations({ live = false } = {}) {
    const filters = state.filters.conversations;
    const res = await api(`/conversations${queryString({ page: state.pageNum.conversations, limit: 12, search: filters.search, client_id: filters.client_id })}`);
    const items = res.data;
    if (liveUnchanged('conversations', { items, meta: res.meta }, live)) return;

    const rows = items.length
      ? items.map((conversation) => `
        <tr>
          <td><div class="cell-main">${esc(conversation.client_name || '(Tanpa nama)')}</div><div class="cell-sub">${esc(conversation.business_name || '')} <span class="mono">${esc(conversation.wa_phone || '')}</span></div></td>
          <td>${badge(conversation.channel)}</td>
          <td>${esc(conversation.subject || '-')}</td>
          <td>${badge(conversation.status)}</td>
          <td><div class="cell-clip">${esc(conversation.last_message || '(belum ada pesan)')}</div><div class="cell-sub">${esc(conversation.message_count || 0)} pesan</div></td>
          <td class="nowrap small muted">${fmtDate(conversation.last_message_at || conversation.created_at)}</td>
          <td class="actions">
            <button type="button" class="btn btn-primary btn-xs" data-open-conversation="${conversation.id}">Buka Chat</button>
            <button type="button" class="btn btn-danger btn-xs" data-delete-conversation="${conversation.id}">Hapus</button>
          </td>
        </tr>`).join('')
      : '<tr><td colspan="7"><div class="empty"><strong>Belum ada percakapan</strong>Gunakan Simulator WhatsApp untuk mencoba alur pesan masuk.</div></td></tr>';

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Percakapan</h2><p>Riwayat percakapan WhatsApp client beserta balasan AI dan balasan manual admin.</p></div>
        <button type="button" class="btn btn-primary" data-goto="simulator">Simulasi Pesan WA</button>
      </div>
      ${filters.client_id ? `<div class="alert alert-info">Menampilkan percakapan milik client: <strong>${esc(filters.clientLabel)}</strong> <button type="button" class="btn btn-ghost btn-xs" id="clear-client-filter">Hapus filter client</button></div>` : ''}
      <div class="card">
        <form class="filter-bar" id="conversation-filter-form">
          <div class="field"><label for="conversation-search">Cari percakapan</label><input id="conversation-search" name="search" type="search" value="${esc(filters.search)}" placeholder="Nama client, nomor WA, bisnis, atau subjek"></div>
          <button type="submit" class="btn btn-dark btn-sm">Cari</button>
          ${filters.search ? '<button type="button" class="btn btn-ghost btn-sm" id="conversation-search-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Client</th><th>Channel</th><th>Subjek</th><th>Status</th><th>Pesan Terakhir</th><th>Aktivitas</th><th>Aksi</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${paginationHtml(res.meta, 'conversations')}
      </div>`;

    $('#conversation-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      filters.search = $('#conversation-search').value.trim();
      state.pageNum.conversations = 1;
      loadPage('conversations');
    });
    const resetBtn = $('#conversation-search-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => { filters.search = ''; state.pageNum.conversations = 1; loadPage('conversations'); });
    const clearClientBtn = $('#clear-client-filter');
    if (clearClientBtn) clearClientBtn.addEventListener('click', () => {
      filters.client_id = '';
      filters.clientLabel = '';
      state.pageNum.conversations = 1;
      loadPage('conversations');
    });

    $$('[data-delete-conversation]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        if (!window.confirm('Hapus percakapan ini beserta seluruh pesannya? Tindakan ini tidak dapat dibatalkan.')) return;
        try {
          const result = await api(`/conversations/${button.dataset.deleteConversation}`, { method: 'DELETE' });
          toast(result.message || 'Percakapan dihapus.', 'success');
          loadPage('conversations');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Proyek
  // ---------------------------------------------------------------------------
  async function fetchAllClients() {
    const res = await api('/clients?page=1&limit=100');
    return res.data || [];
  }

  async function fetchAllProjects() {
    const res = await api('/projects?page=1&limit=100');
    return res.data || [];
  }

  function deploymentBadge(status) {
    const value = status || 'not_ready';
    return `<span class="badge badge-${BADGE_COLORS[value] || 'slate'}">Deployment: ${esc(pretty(value))}</span>`;
  }

  async function openProjectForm(project, { onSaved } = {}) {
    const editing = Boolean(project);
    let clients = [];
    if (!editing) {
      try {
        clients = await fetchAllClients();
      } catch (error) {
        toast(error.message, 'error');
        return;
      }
      if (!clients.length) {
        toast('Belum ada client. Tambahkan client terlebih dahulu.', 'error');
        return;
      }
    }

    const fields = [];
    if (!editing) {
      fields.push({
        name: 'client_id',
        label: 'Client',
        type: 'select',
        value: clients[0].id,
        required: true,
        options: clients.map((client) => ({ value: client.id, label: `${client.name || '(Tanpa nama)'} — ${client.wa_phone}${client.business_name ? ` (${client.business_name})` : ''}` })),
      });
    }
    fields.push(
      { name: 'name', label: 'Nama proyek', value: project?.name || '', required: true, placeholder: 'Contoh: Website Company Profile Toko Kue' },
      { name: 'priority', label: 'Prioritas', type: 'select', value: project?.priority || 'medium', options: PRIORITIES.map((value) => ({ value, label: pretty(value) })) },
    );
    if (editing) {
      fields.push({ name: 'status', label: 'Status proyek', type: 'select', value: project.status, options: PROJECT_STATUSES.map((value) => ({ value, label: pretty(value) })) });
    }
    fields.push(
      { name: 'price', label: 'Harga proyek (opsional)', type: 'number', value: project?.price ?? '', min: 0, placeholder: '0' },
      { name: 'deadline', label: 'Deadline (opsional)', type: 'date', value: project?.deadline ? String(project.deadline).slice(0, 10) : '' },
      { name: 'description', label: 'Deskripsi', type: 'textarea', value: project?.description || '', full: true, placeholder: 'Gambaran singkat proyek' },
      { name: 'requirements', label: 'Kebutuhan detail', type: 'textarea', value: project?.requirements || '', full: true, rows: 5, placeholder: 'Fitur wajib, referensi gaya, konten yang tersedia, dsb.' },
    );
    if (editing) {
      fields.push({ name: 'live_url', label: 'Live URL (opsional)', type: 'url', value: project.live_url || '', full: true, placeholder: 'https://domainclient.com' });
    } else {
      fields.push({ name: 'auto_build', label: 'Langsung bangun website setelah proyek dibuat (berjalan di background)', type: 'checkbox', value: true, full: true });
    }

    openFormModal({
      title: editing ? `Edit Proyek: ${project.name}` : 'Tambah Proyek',
      fields,
      wide: true,
      submitLabel: editing ? 'Simpan Perubahan' : 'Buat Proyek',
      onSubmit: async (values) => {
        let res;
        if (editing) {
          const payload = { ...values };
          delete payload.client_id;
          res = await api(`/projects/${project.id}`, { method: 'PUT', body: payload });
        } else {
          res = await api('/projects', {
            method: 'POST',
            body: {
              client_id: Number(values.client_id),
              name: values.name,
              description: values.description,
              requirements: values.requirements,
              priority: values.priority,
              price: values.price,
              deadline: values.deadline,
              auto_build: values.auto_build,
            },
          });
          state.pageNum.projects = 1;
        }
        toast(res.message || 'Proyek disimpan.', 'success');
        if (editing && onSaved) {
          await onSaved(res.data);
          return;
        }
        loadPage('projects');
        if (!editing && values.auto_build) {
          toast('Build berjalan di background. Buka detail proyek untuk memantau status dan laporan.', 'info');
        }
      },
    });
  }

  async function renderProjects({ live = false } = {}) {
    const filters = state.filters.projects;
    const res = await api(`/projects${queryString({ page: state.pageNum.projects, limit: 10, search: filters.search, status: filters.status })}`);
    const items = res.data;
    state.projectsCache = items;
    if (liveUnchanged('projects', { items, meta: res.meta }, live)) return;

    const rows = items.length
      ? items.map((project) => `
        <tr>
          <td>
            <div class="cell-main">${esc(project.name)}</div>
            <div class="cell-sub"><span class="mono">${esc(project.slug)}</span>${project.is_busy ? ' • <span class="badge badge-blue">Sedang diproses</span>' : ''}</div>
          </td>
          <td><div>${esc(project.client_name || '-')}</div><div class="cell-sub mono">${esc(project.wa_phone || '')}</div></td>
          <td>${badge(project.status)}</td>
          <td>${badge(project.priority)}</td>
          <td>${deploymentBadge(project.deployment_status)}</td>
          <td class="nowrap small muted">${fmtDate(project.updated_at)}</td>
          <td class="actions">
            <button type="button" class="btn btn-primary btn-xs" data-open-project="${project.id}">Detail</button>
            ${project.status !== 'cancelled' ? `<button type="button" class="btn btn-ghost btn-xs" data-build-project="${project.id}">Build</button>` : ''}
            ${project.status === 'completed' || project.live_url ? `<a class="btn btn-ghost btn-xs" href="/preview/${encodeURIComponent(project.slug)}/" target="_blank" rel="noopener">Pratinjau ↗</a>` : ''}
          </td>
        </tr>`).join('')
      : '<tr><td colspan="7"><div class="empty"><strong>Belum ada proyek</strong>Buat proyek dari request client atau tambahkan proyek baru.</div></td></tr>';

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Proyek</h2><p>Bangun website dengan agen developer, pantau hasil pengujian, laporan, dan alur persetujuan deployment production.</p></div>
        <button type="button" class="btn btn-primary" id="add-project-btn">+ Tambah Proyek</button>
      </div>
      <div class="card">
        <form class="filter-bar" id="project-filter-form">
          <div class="field"><label for="project-search">Cari proyek</label><input id="project-search" name="search" type="search" value="${esc(filters.search)}" placeholder="Nama proyek, slug, atau client"></div>
          <div class="field" style="flex:0 1 200px"><label for="project-status">Status</label><select id="project-status" name="status">${optionsHtml(PROJECT_STATUSES, filters.status, { includeEmpty: true, emptyLabel: 'Semua status' })}</select></div>
          <button type="submit" class="btn btn-dark btn-sm">Terapkan</button>
          ${filters.search || filters.status ? '<button type="button" class="btn btn-ghost btn-sm" id="project-filter-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Proyek</th><th>Client</th><th>Status</th><th>Prioritas</th><th>Deployment</th><th>Diperbarui</th><th>Aksi</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${paginationHtml(res.meta, 'projects')}
      </div>`;

    $('#add-project-btn').addEventListener('click', () => openProjectForm(null));
    $('#project-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      filters.search = $('#project-search').value.trim();
      filters.status = $('#project-status').value;
      state.pageNum.projects = 1;
      loadPage('projects');
    });
    const resetBtn = $('#project-filter-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      filters.search = '';
      filters.status = '';
      state.pageNum.projects = 1;
      loadPage('projects');
    });
    $$('[data-build-project]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        const project = items.find((item) => item.id === Number(button.dataset.buildProject));
        if (!project) return;
        if (!window.confirm(`Jalankan build proyek "${project.name}"? Agen akan menulis file proyek dan menjalankan pengujian otomatis di background.`)) return;
        button.disabled = true;
        try {
          const result = await api(`/projects/${project.id}/build`, { method: 'POST', body: { instructions: '' } });
          toast(result.message || 'Build dimulai.', 'success');
          loadPage('projects');
        } catch (error) {
          toast(error.message, 'error');
          button.disabled = false;
        }
      });
    });
  }

  function projectDetailHtml(project) {
    const files = project.files || [];
    const reports = project.reports || [];
    const tasks = project.maintenance_tasks || [];
    const activities = project.recent_activities || [];
    const busy = Boolean(project.is_busy);
    const cancelled = project.status === 'cancelled';
    const deploy = project.deployment_status || 'not_ready';
    const previewUrl = `/preview/${encodeURIComponent(project.slug)}/`;

    const filesHtml = files.length
      ? `<div class="table-wrap"><table><thead><tr><th>File</th><th>Bahasa</th><th>Ukuran</th><th>Aksi Terakhir</th><th>Diperbarui</th><th>Aksi</th></tr></thead><tbody>${files.map((file) => `
          <tr>
            <td class="mono">${esc(file.file_path)}</td>
            <td>${esc(file.language || '-')}</td>
            <td class="nowrap">${fmtBytes(file.size_bytes)}</td>
            <td>${badge(file.last_action || '-')}</td>
            <td class="nowrap small muted">${fmtDate(file.updated_at)}</td>
            <td class="actions"><button type="button" class="btn btn-ghost btn-xs" data-pj-file="${esc(file.file_path)}" ${busy ? 'disabled' : ''}>Edit</button></td>
          </tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">Belum ada file tercatat. Klik "Pastikan File" untuk membuat file awal proyek.</div>';

    const reportsHtml = reports.length
      ? `<ul class="list-plain">${reports.map((report) => `
          <li>
            <div class="li-title">${esc(report.title)}</div>
            <div class="li-sub">${badge(report.report_type)} ${badge(report.status)} • ${fmtDate(report.created_at)} <button type="button" class="btn btn-ghost btn-xs" data-pj-report="${report.id}">Lihat Laporan</button></div>
            ${report.summary ? `<div class="small muted" style="margin-top:4px">${esc(report.summary)}</div>` : ''}
          </li>`).join('')}</ul>`
      : '<div class="empty">Belum ada laporan untuk proyek ini.</div>';

    const tasksHtml = tasks.length
      ? `<ul class="list-plain">${tasks.map((task) => `
          <li>
            <div class="li-title">${esc(task.title)} ${badge(task.task_type)} ${badge(task.frequency)}</div>
            <div class="li-sub">Jadwal berikutnya: ${fmtDate(task.next_run_at)} • Terakhir: ${badge(task.last_status || 'belum pernah')}${task.is_active ? '' : ' • <span class="badge badge-slate">Nonaktif</span>'}</div>
          </li>`).join('')}</ul>`
      : '<div class="empty">Belum ada tugas maintenance untuk proyek ini. Tambahkan dari halaman Maintenance.</div>';

    const activitiesHtml = activities.length
      ? `<ul class="list-plain">${activities.map((activity) => `
          <li>
            <div class="li-title">${badge(activity.agent)} ${badge(activity.status)} <span class="small muted">${esc(activity.action)}${activity.tool_name ? ` • ${esc(activity.tool_name)}` : ''} • ${fmtDate(activity.created_at)}</span></div>
            <div class="li-sub">${esc(activity.summary || '-')}${activity.duration_ms ? ` • ${fmtDuration(activity.duration_ms)}` : ''}</div>
          </li>`).join('')}</ul>`
      : '<div class="empty">Belum ada aktivitas AI untuk proyek ini.</div>';

    const buildLabel = busy ? '⏳ Sedang Diproses...' : (['draft', 'planning'].includes(project.status) ? 'Bangun Proyek (Build)' : 'Build Ulang');

    return `
      <div class="chip-list" style="margin-bottom:14px">
        ${badge(project.status)} ${deploymentBadge(deploy)} ${badge(project.priority)}
        ${project.is_busy ? '<span class="badge badge-blue">Background job berjalan</span>' : ''}
      </div>
      ${busy ? '<div class="progress-note" style="margin-bottom:14px">Proyek sedang diproses di background (build atau perbaikan). Detail ini akan diperbarui otomatis setelah proses selesai.</div>' : ''}
      <div class="modal-section">
        <h3>Informasi Proyek</h3>
        <dl class="kv">
          ${kvRows([
            ['Client', `${esc(project.client_name || '-')}${project.business_name ? ` <span class="muted">(${esc(project.business_name)})</span>` : ''} • <span class="mono">${esc(project.wa_phone || '-')}</span>`],
            ['Slug', `<span class="mono">${esc(project.slug)}</span>`],
            ['Lokasi File', `<span class="mono">${esc(project.project_dir || '-')}</span>`],
            ['Deskripsi', esc(project.description || '-')],
            ['Kebutuhan', `<span style="white-space:pre-wrap">${esc(project.requirements || '-')}</span>`],
            ['Harga', project.price !== null && project.price !== undefined ? `Rp ${Number(project.price).toLocaleString('id-ID')}` : '-'],
            ['Deadline', project.deadline ? fmtDateOnly(project.deadline) : '-'],
            ['Pratinjau', `<a href="${previewUrl}" target="_blank" rel="noopener noreferrer">${esc(previewUrl)} ↗</a>`],
            ['Live URL', project.live_url ? safeLink(project.live_url) : '-'],
            ['Repository', project.repo_url ? safeLink(project.repo_url) : '-'],
            ['Deployment disetujui', project.deployment_approved_at ? `${fmtDate(project.deployment_approved_at)} oleh ${esc(project.deployment_approved_by || '-')}` : '-'],
            ['Dibuat / Diperbarui', `${fmtDate(project.created_at)} / ${fmtDate(project.updated_at)}`],
          ])}
        </dl>
      </div>

      <div class="modal-section">
        <h3>Aksi Proyek</h3>
        <div class="btn-group">
          <button type="button" class="btn btn-primary btn-sm" id="pj-build" ${busy || cancelled ? 'disabled' : ''}>${esc(buildLabel)}</button>
          <button type="button" class="btn btn-dark btn-sm" id="pj-fix" ${busy || cancelled ? 'disabled' : ''}>Perbaiki Masalah</button>
          <a class="btn btn-ghost btn-sm" href="${previewUrl}" target="_blank" rel="noopener noreferrer">Buka Pratinjau ↗</a>
          <button type="button" class="btn btn-ghost btn-sm" id="pj-github" ${busy || cancelled ? 'disabled' : ''}>Publish GitHub</button>
          <button type="button" class="btn btn-ghost btn-sm" id="pj-edit" ${busy ? 'disabled' : ''}>Edit Proyek</button>
          <button type="button" class="btn btn-ghost btn-sm" id="pj-refresh">⟳ Muat Ulang Detail</button>
          ${!cancelled ? '<button type="button" class="btn btn-danger btn-sm" id="pj-cancel">Batalkan Proyek</button>' : ''}
        </div>
        <div class="btn-group" style="margin-top:10px">
          <button type="button" class="btn btn-ghost btn-sm" id="pj-prepare" ${busy || cancelled ? 'disabled' : ''}>1. Siapkan Deployment</button>
          <button type="button" class="btn btn-ghost btn-sm" id="pj-request-approval" ${deploy !== 'ready' || busy ? 'disabled' : ''}>2. Ajukan Persetujuan</button>
          <button type="button" class="btn btn-success btn-sm" id="pj-approve" ${deploy !== 'awaiting_approval' ? 'disabled' : ''}>3. Setujui Deployment</button>
          <button type="button" class="btn btn-primary btn-sm" id="pj-mark-live" ${deploy !== 'approved' ? 'disabled' : ''}>4. Tandai Live</button>
        </div>
        <p class="small muted" style="margin:10px 0 0">Alur deployment: Siapkan file (Dockerfile, .dockerignore, panduan) → Ajukan persetujuan → Setujui → jalankan deployment di provider pilihan Anda → catat URL production lewat "Tandai Live". Sistem tidak melakukan deployment otomatis ke production tanpa persetujuan admin.</p>
      </div>

      <div class="modal-section">
        <h3>File Proyek (${files.length})</h3>
        <div class="file-toolbar">
          <button type="button" class="btn btn-primary btn-sm" id="pj-file-new" ${busy || cancelled ? 'disabled' : ''}>+ File Baru</button>
          <button type="button" class="btn btn-ghost btn-sm" id="pj-files-ensure" ${busy ? 'disabled' : ''}>⟳ Pastikan File Ada</button>
          <span class="small muted">Folder: <span class="mono">${esc(project.project_dir || '-')}</span></span>
        </div>
        <p class="small muted" style="margin:0 0 10px">Admin dapat membuka dan mengubah isi file langsung dari sini. Perubahan disimpan ke folder proyek di laptop ini dan tercatat di aktivitas.</p>
        ${filesHtml}
        <div class="file-editor hidden" id="pj-file-editor">
          <div class="file-editor-head">
            <strong id="pj-file-editor-title">Edit File</strong>
            <button type="button" class="btn btn-ghost btn-xs" id="pj-file-close">Tutup Editor</button>
          </div>
          <div class="field">
            <label for="pj-file-path">Path file (relatif terhadap folder proyek)</label>
            <input id="pj-file-path" type="text" spellcheck="false" autocomplete="off" placeholder="public/index.html" ${busy || cancelled ? 'disabled' : ''}>
          </div>
          <div class="field">
            <label for="pj-file-content">Isi file</label>
            <textarea id="pj-file-content" class="code-editor" rows="16" spellcheck="false" ${busy || cancelled ? 'disabled' : ''}></textarea>
          </div>
          <div class="btn-group">
            <button type="button" class="btn btn-primary btn-sm" id="pj-file-save" ${busy || cancelled ? 'disabled' : ''}>Simpan File</button>
            <span class="small muted" id="pj-file-status"></span>
          </div>
        </div>
      </div>

      <div class="modal-section">
        <h3>Laporan Proyek (${reports.length})</h3>
        ${reportsHtml}
      </div>

      <div class="modal-section">
        <h3>Maintenance (${tasks.length})</h3>
        ${tasksHtml}
      </div>

      <div class="modal-section">
        <h3>Aktivitas AI Terbaru (${activities.length})</h3>
        ${activitiesHtml}
      </div>`;
  }

  function scheduleProjectPoll(id) {
    clearTimeout(projectPollTimer);
    projectPollTimer = setTimeout(async () => {
      if (state.modalProjectId !== id || els.modalRoot.classList.contains('hidden')) return;
      try {
        const res = await api(`/projects/${id}`);
        if (state.modalProjectId !== id) return;
        const scroll = els.modalBody.scrollTop;
        renderProjectDetail(res.data);
        els.modalBody.scrollTop = scroll;
        if (!res.data.is_busy) {
          toast('Proses background proyek selesai. Status dan laporan sudah diperbarui.', 'success');
          loadPage(state.page, { silent: true });
        }
      } catch (error) {
        // Polling berhenti dengan sendirinya jika permintaan gagal.
      }
    }, 4000);
  }

  function renderProjectDetail(project) {
    openModal(`Proyek: ${project.name}`, projectDetailHtml(project), { wide: true });
    state.modalProjectId = project.id;
    bindProjectDetail(project);
    if (project.is_busy) scheduleProjectPoll(project.id);
  }

  async function openProjectDetail(id) {
    let res;
    try {
      res = await api(`/projects/${id}`);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    const keepScroll = state.modalProjectId === id && !els.modalRoot.classList.contains('hidden');
    const scroll = keepScroll ? els.modalBody.scrollTop : 0;
    renderProjectDetail(res.data);
    if (keepScroll) els.modalBody.scrollTop = scroll;
  }

  function bindProjectDetail(project) {
    const body = els.modalBody;
    const id = project.id;

    const refreshAll = async () => {
      await openProjectDetail(id);
      if (state.page === 'projects' || state.page === 'overview') loadPage(state.page, { silent: true });
    };

    $('#pj-refresh', body).addEventListener('click', () => openProjectDetail(id));

    $$('[data-pj-report]', body).forEach((button) => {
      button.addEventListener('click', () => openReport(Number(button.dataset.pjReport)));
    });

    // Editor file proyek (admin dapat membaca & mengubah file langsung di folder proyek)
    const fileEditor = $('#pj-file-editor', body);
    const filePathInput = $('#pj-file-path', body);
    const fileContentInput = $('#pj-file-content', body);
    const fileEditorTitle = $('#pj-file-editor-title', body);
    const fileStatus = $('#pj-file-status', body);
    const fileSaveBtn = $('#pj-file-save', body);

    const closeFileEditor = () => {
      if (fileEditor) fileEditor.classList.add('hidden');
      if (fileStatus) fileStatus.textContent = '';
    };

    const openFileEditor = ({ filePath = '', content = '', readonly = false, title = 'Edit File' } = {}) => {
      if (!fileEditor) return;
      fileEditor.classList.remove('hidden');
      if (fileEditorTitle) fileEditorTitle.textContent = title;
      if (filePathInput) {
        filePathInput.value = filePath;
        filePathInput.readOnly = readonly;
      }
      if (fileContentInput) fileContentInput.value = content;
      if (fileStatus) fileStatus.textContent = '';
      fileEditor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    $$('[data-pj-file]', body).forEach((button) => {
      button.addEventListener('click', async () => {
        const filePath = button.dataset.pjFile;
        button.disabled = true;
        try {
          const res = await api(`/projects/${id}/files/content?path=${encodeURIComponent(filePath)}`);
          openFileEditor({
            filePath: res.data.file_path,
            content: res.data.content,
            readonly: true,
            title: `Edit File: ${res.data.file_path}`,
          });
          if (fileStatus) fileStatus.textContent = `${res.data.lines} baris • ${fmtBytes(res.data.size_bytes)} • ${res.data.language || 'text'}`;
          if (fileContentInput) fileContentInput.focus();
        } catch (error) {
          toast(error.message, 'error');
        } finally {
          button.disabled = false;
        }
      });
    });

    const newFileBtn = $('#pj-file-new', body);
    if (newFileBtn) newFileBtn.addEventListener('click', () => {
      openFileEditor({ filePath: '', content: '', readonly: false, title: 'File Baru' });
      if (filePathInput) filePathInput.focus();
    });

    const closeEditorBtn = $('#pj-file-close', body);
    if (closeEditorBtn) closeEditorBtn.addEventListener('click', closeFileEditor);

    if (fileSaveBtn) fileSaveBtn.addEventListener('click', async () => {
      const filePath = filePathInput ? filePathInput.value.trim() : '';
      const content = fileContentInput ? fileContentInput.value : '';
      if (!filePath) {
        toast('Path file wajib diisi (contoh: public/index.html).', 'error');
        if (filePathInput) filePathInput.focus();
        return;
      }
      fileSaveBtn.disabled = true;
      if (fileStatus) fileStatus.textContent = 'Menyimpan...';
      try {
        const res = await api(`/projects/${id}/files`, { method: 'PUT', body: { file_path: filePath, content } });
        toast(res.message || `File ${filePath} disimpan.`, 'success');
        await refreshAll();
      } catch (error) {
        toast(error.message, 'error');
        if (fileStatus) fileStatus.textContent = `Gagal menyimpan: ${error.message}`;
        fileSaveBtn.disabled = false;
      }
    });

    const ensureFilesBtn = $('#pj-files-ensure', body);
    if (ensureFilesBtn) ensureFilesBtn.addEventListener('click', async () => {
      ensureFilesBtn.disabled = true;
      try {
        const res = await api(`/projects/${id}/files/ensure`, { method: 'POST', body: {} });
        toast(res.message || 'File awal proyek sudah dipastikan ada.', 'success');
        await refreshAll();
      } catch (error) {
        toast(error.message, 'error');
        ensureFilesBtn.disabled = false;
      }
    });

    const buildBtn = $('#pj-build', body);
    if (buildBtn) buildBtn.addEventListener('click', async () => {
      if (!window.confirm(`Jalankan build proyek "${project.name}"? Agen akan menulis file proyek dan menjalankan pengujian otomatis.`)) return;
      buildBtn.disabled = true;
      try {
        const res = await api(`/projects/${id}/build`, { method: 'POST', body: { instructions: '' } });
        toast(res.message || 'Build dimulai di background.', 'success');
        await refreshAll();
      } catch (error) {
        toast(error.message, 'error');
        buildBtn.disabled = false;
      }
    });

    const fixBtn = $('#pj-fix', body);
    if (fixBtn) fixBtn.addEventListener('click', () => {
      openFormModal({
        title: `Perbaiki Masalah: ${project.name}`,
        wide: true,
        intro: 'Agen akan memeriksa file proyek, mencari akar penyebab, memperbaiki, dan menjalankan pengujian otomatis. Dalam mode lokal (tanpa OPENAI_API_KEY), perbaikan otomatis tidak tersedia dan hasilnya dilaporkan secara jujur sebagai belum diperbaiki.',
        fields: [
          { name: 'issue', label: 'Laporan masalah', type: 'textarea', rows: 5, required: true, full: true, placeholder: 'Contoh: Formulir kontak mengembalikan error 500 saat dikirim.' },
          { name: 'notify', label: 'Kirim notifikasi WhatsApp ke client setelah selesai', type: 'checkbox', value: true, full: true },
        ],
        submitLabel: 'Mulai Perbaikan',
        onSubmit: async (values) => {
          const res = await api(`/projects/${id}/fix`, { method: 'POST', body: { issue: values.issue, notify: values.notify } });
          toast(res.message || 'Perbaikan dimulai di background.', 'success');
          await refreshAll();
        },
      });
    });

    const prepareBtn = $('#pj-prepare', body);
    if (prepareBtn) prepareBtn.addEventListener('click', async () => {
      prepareBtn.disabled = true;
      try {
        const res = await api(`/projects/${id}/deployment/prepare`, { method: 'POST', body: {} });
        toast(res.message || 'File deployment siap.', 'success');
        await refreshAll();
      } catch (error) {
        toast(error.message, 'error');
        prepareBtn.disabled = false;
      }
    });

    const requestApprovalBtn = $('#pj-request-approval', body);
    if (requestApprovalBtn) requestApprovalBtn.addEventListener('click', async () => {
      if (!window.confirm(`Ajukan persetujuan deployment production untuk "${project.name}"? Belum ada deployment yang dijalankan.`)) return;
      try {
        const res = await api(`/projects/${id}/deployment/request-approval`, { method: 'POST', body: { requested_by: 'admin' } });
        toast(res.message || 'Permintaan persetujuan dibuat.', 'success');
        await refreshAll();
      } catch (error) {
        toast(error.message, 'error');
      }
    });

    const approveBtn = $('#pj-approve', body);
    if (approveBtn) approveBtn.addEventListener('click', async () => {
      if (!window.confirm(`Setujui deployment production untuk "${project.name}"? Persetujuan ini dicatat di laporan deployment.`)) return;
      try {
        const res = await api(`/projects/${id}/deployment/approve`, { method: 'POST', body: { approved_by: 'admin' } });
        toast(res.message || 'Deployment disetujui.', 'success');
        await refreshAll();
      } catch (error) {
        toast(error.message, 'error');
      }
    });

    const markLiveBtn = $('#pj-mark-live', body);
    if (markLiveBtn) markLiveBtn.addEventListener('click', () => {
      openFormModal({
        title: `Tandai Live: ${project.name}`,
        intro: 'Catat URL production setelah Anda benar-benar menjalankan deployment di provider pilihan. Sistem hanya mencatat URL dan status; tidak ada deployment otomatis.',
        fields: [
          { name: 'live_url', label: 'URL production', type: 'url', required: true, full: true, value: project.live_url || '', placeholder: 'https://domainclient.com' },
        ],
        submitLabel: 'Tandai Live',
        onSubmit: async (values) => {
          const res = await api(`/projects/${id}/deployment/complete`, { method: 'POST', body: { live_url: values.live_url, recorded_by: 'admin' } });
          toast(res.message || 'Proyek ditandai live.', 'success');
          await refreshAll();
        },
      });
    });

    const githubBtn = $('#pj-github', body);
    if (githubBtn) githubBtn.addEventListener('click', () => {
      openFormModal({
        title: `Publish ke GitHub: ${project.name}`,
        intro: 'Seluruh file proyek (tanpa .env, data runtime, atau node_modules) akan di-commit ke repository GitHub. GITHUB_TOKEN wajib diisi di .env.',
        fields: [
          { name: 'repo_name', label: 'Nama repository', value: project.repo_name || project.slug, required: true, placeholder: project.slug },
          { name: 'branch', label: 'Branch', value: 'main', required: true },
          { name: 'message', label: 'Pesan commit (opsional)', full: true, placeholder: `Update proyek ${project.name} dari AI Web Developer Agent` },
          { name: 'private', label: 'Repository privat', type: 'checkbox', value: true, full: true },
        ],
        submitLabel: 'Publish Sekarang',
        onSubmit: async (values) => {
          const res = await api(`/projects/${id}/github/push`, {
            method: 'POST',
            body: { repo_name: values.repo_name, branch: values.branch, message: values.message, private: values.private },
          });
          toast(res.message || 'Proyek dipublikasikan ke GitHub.', 'success');
          await refreshAll();
        },
      });
    });

    const editBtn = $('#pj-edit', body);
    if (editBtn) editBtn.addEventListener('click', () => {
      openProjectForm(project, {
        onSaved: async () => {
          await refreshAll();
        },
      });
    });

    const cancelBtn = $('#pj-cancel', body);
    if (cancelBtn) cancelBtn.addEventListener('click', async () => {
      if (!window.confirm(`Batalkan proyek "${project.name}"? Status menjadi cancelled; data dan file tetap tersimpan.`)) return;
      try {
        const res = await api(`/projects/${id}`, { method: 'DELETE' });
        closeModal();
        toast(res.message || 'Proyek dibatalkan.', 'success');
        loadPage(state.page, { silent: true });
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Request client
  // ---------------------------------------------------------------------------
  async function openRequestForm(request) {
    const editing = Boolean(request);
    const fields = [];

    if (!editing) {
      let clients = [];
      try {
        clients = await fetchAllClients();
      } catch (error) {
        toast(error.message, 'error');
        return;
      }
      if (!clients.length) {
        toast('Belum ada client. Tambahkan client terlebih dahulu.', 'error');
        return;
      }
      fields.push({
        name: 'client_id',
        label: 'Client',
        type: 'select',
        value: clients[0].id,
        required: true,
        options: clients.map((client) => ({ value: client.id, label: `${client.name || '(Tanpa nama)'} — ${client.wa_phone}` })),
      });
    }

    fields.push(
      { name: 'title', label: 'Judul permintaan', value: request?.title || '', required: true, placeholder: 'Ringkasan singkat permintaan' },
      { name: 'category', label: 'Kategori', type: 'select', value: request?.category || 'new_project', options: REQUEST_CATEGORIES.map((value) => ({ value, label: pretty(value) })) },
      { name: 'priority', label: 'Prioritas', type: 'select', value: request?.priority || 'medium', options: PRIORITIES.map((value) => ({ value, label: pretty(value) })) },
    );
    if (editing) {
      fields.push({ name: 'status', label: 'Status', type: 'select', value: request.status, options: REQUEST_STATUSES.map((value) => ({ value, label: pretty(value) })) });
    }
    fields.push({ name: 'request_text', label: 'Isi permintaan', type: 'textarea', rows: 6, value: request?.request_text || '', required: true, full: true, placeholder: 'Detail kebutuhan atau keluhan client' });

    openFormModal({
      title: editing ? `Edit Permintaan #${request.id}` : 'Catat Permintaan Client',
      fields,
      wide: true,
      submitLabel: editing ? 'Simpan Perubahan' : 'Catat Permintaan',
      onSubmit: async (values) => {
        let res;
        if (editing) {
          res = await api(`/project-requests/${request.id}`, {
            method: 'PUT',
            body: { title: values.title, request_text: values.request_text, category: values.category, priority: values.priority, status: values.status },
          });
        } else {
          res = await api('/project-requests', {
            method: 'POST',
            body: {
              client_id: Number(values.client_id),
              title: values.title,
              request_text: values.request_text,
              category: values.category,
              priority: values.priority,
              source: 'dashboard',
            },
          });
          state.pageNum.requests = 1;
        }
        toast(res.message || 'Permintaan disimpan.', 'success');
        loadPage(state.page, { silent: true });
      },
    });
  }

  function openRequestDetail(request) {
    openModal(`Permintaan #${request.id}`, `
      <dl class="kv">
        ${kvRows([
          ['Judul', esc(request.title)],
          ['Client', `${esc(request.client_name || '-')}${request.business_name ? ` <span class="muted">(${esc(request.business_name)})</span>` : ''} • <span class="mono">${esc(request.wa_phone || '-')}</span>`],
          ['Kategori', badge(request.category)],
          ['Prioritas', badge(request.priority)],
          ['Status', badge(request.status)],
          ['Sumber', badge(request.source)],
          ['Proyek terkait', request.project_id ? `${esc(request.project_name || '')} (#${esc(request.project_id)}) <button type="button" class="btn btn-ghost btn-xs" data-req-open-project="${esc(request.project_id)}">Buka Proyek</button>` : '-'],
          ['Dibuat', fmtDate(request.created_at)],
        ])}
      </dl>
      <div class="modal-section">
        <h3>Isi Permintaan</h3>
        <pre class="report" style="max-height:none">${esc(request.request_text || '')}</pre>
      </div>
    `, { wide: true });
    const openProjectBtn = $('[data-req-open-project]', els.modalBody);
    if (openProjectBtn) openProjectBtn.addEventListener('click', () => openProjectDetail(Number(openProjectBtn.dataset.reqOpenProject)));
  }

  function createProjectFromRequest(request) {
    openFormModal({
      title: `Jadikan Proyek: Permintaan #${request.id}`,
      wide: true,
      intro: `Proyek baru akan dibuat untuk client ${request.client_name || request.wa_phone} dari permintaan ini. Jika opsi "langsung bangun" dicentang, agen akan membangun website di background (mode mengikuti konfigurasi server: OpenAI atau generator lokal).`,
      fields: [
        { name: 'name', label: 'Nama proyek', value: request.title, required: true, full: true },
        { name: 'priority', label: 'Prioritas', type: 'select', value: request.priority || 'medium', options: PRIORITIES.map((value) => ({ value, label: pretty(value) })) },
        { name: 'deadline', label: 'Deadline (opsional)', type: 'date', value: '' },
        { name: 'description', label: 'Deskripsi', type: 'textarea', rows: 3, value: request.request_text || '', full: true },
        { name: 'requirements', label: 'Kebutuhan detail', type: 'textarea', rows: 5, value: request.request_text || '', full: true },
        { name: 'auto_build', label: 'Langsung bangun website di background setelah proyek dibuat', type: 'checkbox', value: true, full: true },
      ],
      submitLabel: 'Buat Proyek',
      onSubmit: async (values) => {
        const res = await api(`/project-requests/${request.id}/create-project`, {
          method: 'POST',
          body: {
            name: values.name,
            description: values.description,
            requirements: values.requirements,
            priority: values.priority,
            deadline: values.deadline,
            auto_build: values.auto_build,
          },
        });
        toast(res.message || 'Proyek dibuat.', 'success');
        state.pageNum.projects = 1;
        loadPage('requests');
        if (res.data?.project?.id) {
          toast(`Proyek #${res.data.project.id} (${res.data.project.name}) dibuat. Buka menu Proyek untuk detail dan laporan.`, 'info');
        }
      },
    });
  }

  async function renderRequests({ live = false } = {}) {
    const filters = state.filters.requests;
    const res = await api(`/project-requests${queryString({ page: state.pageNum.requests, limit: 10, search: filters.search, status: filters.status, category: filters.category })}`);
    const items = res.data;
    if (liveUnchanged('requests', { items, meta: res.meta }, live)) return;

    const rows = items.length
      ? items.map((request) => {
        const canCreateProject = !request.project_id && !['completed', 'rejected'].includes(request.status);
        return `
        <tr>
          <td>
            <div class="cell-main">#${esc(request.id)} • ${esc(request.title)}</div>
            <div class="cell-sub cell-clip">${esc(request.request_text)}</div>
          </td>
          <td><div>${esc(request.client_name || '-')}</div><div class="cell-sub mono">${esc(request.wa_phone || '')}</div></td>
          <td>${badge(request.category)}</td>
          <td>${badge(request.priority)}</td>
          <td>${badge(request.status)}</td>
          <td>${request.project_id ? `<button type="button" class="btn btn-ghost btn-xs" data-open-project="${request.project_id}">${esc(request.project_name || `Proyek #${request.project_id}`)}</button>` : '<span class="muted">-</span>'}</td>
          <td class="nowrap small muted">${fmtDate(request.created_at)}</td>
          <td class="actions">
            <button type="button" class="btn btn-ghost btn-xs" data-request-detail="${request.id}">Detail</button>
            <button type="button" class="btn btn-ghost btn-xs" data-request-edit="${request.id}">Edit</button>
            ${canCreateProject ? `<button type="button" class="btn btn-primary btn-xs" data-request-project="${request.id}">Jadikan Proyek</button>` : ''}
            <button type="button" class="btn btn-danger btn-xs" data-request-delete="${request.id}">Hapus</button>
          </td>
        </tr>`;
      }).join('')
      : '<tr><td colspan="8"><div class="empty"><strong>Belum ada permintaan</strong>Permintaan dari WhatsApp, simulator, formulir website, atau input manual akan muncul di sini.</div></td></tr>';

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Request Client</h2><p>Semua permintaan client tercatat di sini: proyek baru, fitur, bug, maintenance, dan pertanyaan. Tinjau lalu jadikan proyek bila disetujui.</p></div>
        <button type="button" class="btn btn-primary" id="add-request-btn">+ Catat Permintaan</button>
      </div>
      <div class="card">
        <form class="filter-bar" id="request-filter-form">
          <div class="field"><label for="request-search">Cari permintaan</label><input id="request-search" name="search" type="search" value="${esc(filters.search)}" placeholder="Judul, isi, nama client, atau nomor WA"></div>
          <div class="field" style="flex:0 1 180px"><label for="request-status">Status</label><select id="request-status" name="status">${optionsHtml(REQUEST_STATUSES, filters.status, { includeEmpty: true, emptyLabel: 'Semua status' })}</select></div>
          <div class="field" style="flex:0 1 180px"><label for="request-category">Kategori</label><select id="request-category" name="category">${optionsHtml(REQUEST_CATEGORIES, filters.category, { includeEmpty: true, emptyLabel: 'Semua kategori' })}</select></div>
          <button type="submit" class="btn btn-dark btn-sm">Terapkan</button>
          ${filters.search || filters.status || filters.category ? '<button type="button" class="btn btn-ghost btn-sm" id="request-filter-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Permintaan</th><th>Client</th><th>Kategori</th><th>Prioritas</th><th>Status</th><th>Proyek</th><th>Dibuat</th><th>Aksi</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${paginationHtml(res.meta, 'requests')}
      </div>`;

    $('#add-request-btn').addEventListener('click', () => openRequestForm(null));
    $('#request-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      filters.search = $('#request-search').value.trim();
      filters.status = $('#request-status').value;
      filters.category = $('#request-category').value;
      state.pageNum.requests = 1;
      loadPage('requests');
    });
    const resetBtn = $('#request-filter-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      filters.search = '';
      filters.status = '';
      filters.category = '';
      state.pageNum.requests = 1;
      loadPage('requests');
    });

    const findRequest = (id) => items.find((item) => item.id === Number(id));

    $$('[data-request-detail]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const request = findRequest(button.dataset.requestDetail);
        if (request) openRequestDetail(request);
      });
    });
    $$('[data-request-edit]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const request = findRequest(button.dataset.requestEdit);
        if (request) openRequestForm(request);
      });
    });
    $$('[data-request-project]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const request = findRequest(button.dataset.requestProject);
        if (request) createProjectFromRequest(request);
      });
    });
    $$('[data-request-delete]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        const request = findRequest(button.dataset.requestDelete);
        if (!request) return;
        if (!window.confirm(`Hapus permintaan #${request.id} "${request.title}"? Tindakan ini tidak dapat dibatalkan.`)) return;
        try {
          const result = await api(`/project-requests/${request.id}`, { method: 'DELETE' });
          toast(result.message || 'Permintaan dihapus.', 'success');
          loadPage('requests');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Maintenance
  // ---------------------------------------------------------------------------
  const TASK_TYPE_LABELS = {
    health_check: 'Health Check (HTTP)',
    error_check: 'Error Check (HTTP)',
    database_check: 'Database Check',
    api_check: 'API Health Check',
    performance_check: 'Performance Check',
    bug_fix: 'Bug Fix (perlu OpenAI)',
    backup: 'Backup Database',
    full_check: 'Full Check (lengkap)',
  };

  async function openTaskForm(task = null) {
    let projects;
    try {
      projects = await fetchAllProjects();
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    if (!projects.length) {
      toast('Belum ada proyek. Buat proyek terlebih dahulu sebelum menambah tugas maintenance.', 'error');
      return;
    }
    const projectOptions = projects.map((project) => ({ value: project.id, label: `${project.name} (${project.status})` }));

    openFormModal({
      title: task ? `Edit Tugas: ${task.title}` : 'Tambah Tugas Maintenance',
      wide: true,
      intro: 'Tugas akan dijalankan scheduler sesuai frekuensi (hourly/daily/weekly/monthly) atau manual saja. Setiap eksekusi mencatat log dan laporan proyek.',
      fields: [
        { name: 'project_id', label: 'Proyek', type: 'select', value: task?.project_id ?? projects[0].id, options: projectOptions, required: true, full: !task },
        { name: 'title', label: 'Judul tugas', value: task?.title || '', required: true, placeholder: 'Contoh: Health check harian website' },
        { name: 'task_type', label: 'Jenis tugas', type: 'select', value: task?.task_type || 'full_check', options: TASK_TYPES.map((value) => ({ value, label: TASK_TYPE_LABELS[value] || pretty(value) })) },
        { name: 'frequency', label: 'Frekuensi', type: 'select', value: task?.frequency || 'daily', options: TASK_FREQUENCIES.map((value) => ({ value, label: value === 'manual' ? 'Manual saja' : pretty(value) })) },
        { name: 'config', label: 'Config (JSON, opsional)', type: 'textarea', rows: 4, value: task ? JSON.stringify(task.config || {}, null, 2) : '{}', full: true, hint: 'Contoh: {"max_response_ms": 2000, "include_backup": true, "auto_fix": false, "notify_client": false, "check_url": "", "api_url": "", "issue": ""}' },
        { name: 'is_active', label: 'Aktif (dijalankan otomatis oleh scheduler)', type: 'checkbox', value: task ? Boolean(task.is_active) : true, full: true },
      ],
      submitLabel: task ? 'Simpan Perubahan' : 'Buat Tugas',
      onSubmit: async (values) => {
        let config;
        try {
          config = values.config && values.config.trim() ? JSON.parse(values.config) : {};
        } catch (error) {
          throw new Error('Config harus berupa JSON yang valid, contoh: {"max_response_ms": 2000}.');
        }
        if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Config harus berupa objek JSON.');
        const payload = {
          project_id: Number(values.project_id),
          title: values.title,
          task_type: values.task_type,
          frequency: values.frequency,
          config,
          is_active: values.is_active,
        };
        const res = task
          ? await api(`/maintenance/tasks/${task.id}`, { method: 'PUT', body: payload })
          : await api('/maintenance/tasks', { method: 'POST', body: payload });
        toast(res.message || 'Tugas maintenance disimpan.', 'success');
        if (!task) state.pageNum.tasks = 1;
        loadPage('maintenance');
      },
    });
  }

  async function runTaskNow(task) {
    if (!window.confirm(`Jalankan tugas "${task.title}" sekarang? Proses dapat memerlukan beberapa detik.`)) return;
    toast('Menjalankan tugas maintenance...', 'info');
    try {
      const res = await api(`/maintenance/tasks/${task.id}/run`, { method: 'POST', body: {} });
      toast(res.message || 'Tugas maintenance selesai.', res.data?.status === 'failed' ? 'error' : res.data?.status === 'warning' ? 'info' : 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
    loadPage('maintenance');
  }

  async function openLog(id) {
    let res;
    try {
      res = await api(`/maintenance/logs/${id}`);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    const log = res.data;
    const details = log.details || {};
    const checks = Array.isArray(details.checks) ? details.checks : [];
    const checksHtml = checks.length
      ? `<ul class="list-plain">${checks.map((check) => {
        const statusBadge = check.ok === false ? '<span class="badge badge-red">Gagal</span>' : check.warning ? '<span class="badge badge-amber">Peringatan</span>' : '<span class="badge badge-green">Lulus</span>';
        const copy = { ...check };
        delete copy.ok;
        delete copy.name;
        return `<li><div class="li-title">${statusBadge} <span class="mono">${esc(check.name || '-')}</span></div><div class="li-sub mono" style="white-space:pre-wrap">${esc(compactJson(copy))}</div></li>`;
      }).join('')}</ul>`
      : '<div class="empty">Tidak ada detail pemeriksaan.</div>';

    openModal(`Log Maintenance #${log.id}`, `
      <dl class="kv">
        ${kvRows([
          ['Tugas', `${esc(log.task_title || '-')} ${badge(log.task_type)}`],
          ['Proyek', esc(log.project_name || '-')],
          ['Status', badge(log.status)],
          ['Ringkasan', esc(log.summary || '-')],
          ['Pemicu', badge(details.trigger || '-')],
          ['Mulai', fmtDate(log.started_at)],
          ['Selesai', fmtDate(log.finished_at)],
          ['Durasi', fmtDuration(log.duration_ms)],
        ])}
      </dl>
      <div class="modal-section">
        <h3>Detail Pemeriksaan (${checks.length})</h3>
        ${checksHtml}
      </div>
      <div class="modal-section">
        <h3>Data Mentah</h3>
        <pre class="code">${esc(JSON.stringify(log.details, null, 2) || 'null')}</pre>
      </div>
    `, { wide: true });
  }

  async function renderMaintenance() {
    const logFilters = state.filters.logs;
    const [tasksRes, logsRes, projects] = await Promise.all([
      api(`/maintenance/tasks${queryString({ page: state.pageNum.tasks, limit: 10 })}`),
      api(`/maintenance/logs${queryString({ page: state.pageNum.logs, limit: 10, project_id: logFilters.project_id })}`),
      fetchAllProjects(),
    ]);
    const tasks = tasksRes.data;
    const logs = logsRes.data;

    const taskRows = tasks.length
      ? tasks.map((task) => `
        <tr>
          <td><div class="cell-main">${esc(task.title)}</div><div class="cell-sub">${esc(task.project_name || '-')} ${badge(task.task_type)}</div></td>
          <td>${badge(task.frequency)}</td>
          <td class="nowrap small">${task.is_active ? (task.next_run_at ? fmtDate(task.next_run_at) : '<span class="muted">Manual / tanpa jadwal</span>') : '<span class="muted">Nonaktif</span>'}</td>
          <td class="small">${task.last_run_at ? `${fmtDate(task.last_run_at)}<div class="cell-sub">${badge(task.last_status || '-')}</div>` : '<span class="muted">Belum pernah dijalankan</span>'}</td>
          <td>${task.is_active ? badge('active') : badge('inactive')}</td>
          <td class="nowrap small muted">${esc(task.total_logs ?? 0)} log</td>
          <td class="actions">
            <button type="button" class="btn btn-primary btn-xs" data-run-task="${task.id}">Jalankan</button>
            <button type="button" class="btn btn-ghost btn-xs" data-edit-task="${task.id}">Edit</button>
            <button type="button" class="btn btn-danger btn-xs" data-delete-task="${task.id}">Hapus</button>
          </td>
        </tr>`).join('')
      : '<tr><td colspan="7"><div class="empty"><strong>Belum ada tugas maintenance</strong>Tambahkan tugas seperti health check harian atau backup database.</div></td></tr>';

    const logRows = logs.length
      ? logs.map((log) => `
        <tr>
          <td class="nowrap small muted">${fmtDate(log.finished_at || log.started_at)}</td>
          <td><div class="cell-main">${esc(log.task_title || '-')}</div><div class="cell-sub">${esc(log.project_name || '-')} ${badge(log.task_type)}</div></td>
          <td>${badge(log.status)}</td>
          <td><div class="cell-clip">${esc(log.summary || '-')}</div></td>
          <td class="nowrap small">${fmtDuration(log.duration_ms)}</td>
          <td class="actions"><button type="button" class="btn btn-ghost btn-xs" data-open-log="${log.id}">Detail</button></td>
        </tr>`).join('')
      : '<tr><td colspan="6"><div class="empty">Belum ada log maintenance.</div></td></tr>';

    const projectFilterOptions = [{ value: '', label: 'Semua proyek' }, ...projects.map((project) => ({ value: project.id, label: project.name }))];

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Maintenance</h2><p>Jadwalkan pemeriksaan berkala (health, error, API, database, performa, backup, perbaikan bug) dan tinjau log beserta laporannya.</p></div>
        <button type="button" class="btn btn-primary" id="add-task-btn">+ Tambah Tugas</button>
      </div>

      <div class="card section">
        <div class="card-head"><h2>Tugas Maintenance</h2><span class="small muted">Scheduler berjalan di server dan menjalankan tugas yang jatuh tempo</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Tugas</th><th>Frekuensi</th><th>Jadwal Berikutnya</th><th>Terakhir Dijalankan</th><th>Status</th><th>Log</th><th>Aksi</th></tr></thead>
            <tbody>${taskRows}</tbody>
          </table>
        </div>
        ${paginationHtml(tasksRes.meta, 'tasks')}
      </div>

      <div class="card section">
        <div class="card-head"><h2>Log Maintenance</h2></div>
        <form class="filter-bar" id="log-filter-form">
          <div class="field" style="flex:0 1 260px"><label for="log-project">Filter proyek</label><select id="log-project" name="project_id">${projectFilterOptions.map((option) => `<option value="${esc(option.value)}" ${String(option.value) === String(logFilters.project_id) ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select></div>
          <button type="submit" class="btn btn-dark btn-sm">Terapkan</button>
          ${logFilters.project_id ? '<button type="button" class="btn btn-ghost btn-sm" id="log-filter-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Waktu</th><th>Tugas / Proyek</th><th>Status</th><th>Ringkasan</th><th>Durasi</th><th>Aksi</th></tr></thead>
            <tbody>${logRows}</tbody>
          </table>
        </div>
        ${paginationHtml(logsRes.meta, 'logs')}
      </div>`;

    $('#add-task-btn').addEventListener('click', () => openTaskForm(null));
    $('#log-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      logFilters.project_id = $('#log-project').value;
      state.pageNum.logs = 1;
      loadPage('maintenance');
    });
    const resetBtn = $('#log-filter-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      logFilters.project_id = '';
      state.pageNum.logs = 1;
      loadPage('maintenance');
    });

    const findTask = (id) => tasks.find((task) => task.id === Number(id));
    $$('[data-run-task]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const task = findTask(button.dataset.runTask);
        if (task) runTaskNow(task);
      });
    });
    $$('[data-edit-task]', els.content).forEach((button) => {
      button.addEventListener('click', () => {
        const task = findTask(button.dataset.editTask);
        if (task) openTaskForm(task);
      });
    });
    $$('[data-delete-task]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        const task = findTask(button.dataset.deleteTask);
        if (!task) return;
        if (!window.confirm(`Hapus tugas maintenance "${task.title}" beserta log-nya? Tindakan ini tidak dapat dibatalkan.`)) return;
        try {
          const result = await api(`/maintenance/tasks/${task.id}`, { method: 'DELETE' });
          toast(result.message || 'Tugas maintenance dihapus.', 'success');
          loadPage('maintenance');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Laporan
  // ---------------------------------------------------------------------------
  async function openReport(id) {
    let res;
    try {
      res = await api(`/reports/${id}`);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    const report = res.data;

    openModal(report.title, `
      <div class="chip-list" style="margin-bottom:12px">${badge(report.report_type)} ${badge(report.status)} <span class="small muted">Proyek: ${esc(report.project_name || '-')} • ${fmtDate(report.created_at)}</span></div>
      ${report.summary ? `<div class="alert alert-info">${esc(report.summary)}</div>` : ''}
      <pre class="report">${esc(report.content || '(Tidak ada isi laporan)')}</pre>
      <div class="modal-section">
        <div class="btn-group">
          <button type="button" class="btn ${report.status === 'final' ? 'btn-ghost' : 'btn-success'} btn-sm" id="report-toggle-status">${report.status === 'final' ? 'Tandai Draft' : 'Tandai Final'}</button>
          <button type="button" class="btn btn-danger btn-sm" id="report-delete">Hapus Laporan</button>
        </div>
      </div>
      ${report.metadata ? `<div class="modal-section"><h3>Metadata</h3><pre class="code">${esc(JSON.stringify(report.metadata, null, 2))}</pre></div>` : ''}
    `, { wide: true });

    $('#report-toggle-status', els.modalBody).addEventListener('click', async () => {
      const next = report.status === 'final' ? 'draft' : 'final';
      try {
        await api(`/reports/${id}`, { method: 'PUT', body: { status: next } });
        toast(`Laporan ditandai ${pretty(next)}.`, 'success');
        await openReport(id);
        loadPage(state.page, { silent: true });
      } catch (error) {
        toast(error.message, 'error');
      }
    });

    $('#report-delete', els.modalBody).addEventListener('click', async () => {
      if (!window.confirm('Hapus laporan ini? Tindakan ini tidak dapat dibatalkan.')) return;
      try {
        const result = await api(`/reports/${id}`, { method: 'DELETE' });
        closeModal();
        toast(result.message || 'Laporan dihapus.', 'success');
        loadPage(state.page, { silent: true });
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  }

  async function renderReports() {
    const filters = state.filters.reports;
    const res = await api(`/reports${queryString({ page: state.pageNum.reports, limit: 12, search: filters.search, report_type: filters.report_type, status: filters.status })}`);
    const items = res.data;

    const rows = items.length
      ? items.map((report) => `
        <tr>
          <td><div class="cell-main">${esc(report.title)}</div><div class="cell-sub">${esc(report.project_name || '-')}</div></td>
          <td>${badge(report.report_type)}</td>
          <td>${badge(report.status)}</td>
          <td><div class="cell-clip">${esc(report.summary || '-')}</div></td>
          <td class="nowrap small muted">${fmtDate(report.created_at)}</td>
          <td class="actions">
            <button type="button" class="btn btn-primary btn-xs" data-open-report="${report.id}">Lihat</button>
            <button type="button" class="btn btn-ghost btn-xs" data-toggle-report="${report.id}">${report.status === 'final' ? 'Jadikan Draft' : 'Tandai Final'}</button>
            <button type="button" class="btn btn-danger btn-xs" data-delete-report="${report.id}">Hapus</button>
          </td>
        </tr>`).join('')
      : '<tr><td colspan="6"><div class="empty"><strong>Belum ada laporan</strong>Laporan dibuat otomatis setelah build proyek, perbaikan bug, maintenance, dan deployment.</div></td></tr>';

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Laporan</h2><p>Laporan proyek, perbaikan bug, maintenance, dan deployment. Hanya laporan dengan status final yang boleh dianggap selesai.</p></div>
      </div>
      <div class="card">
        <form class="filter-bar" id="report-filter-form">
          <div class="field"><label for="report-search">Cari laporan</label><input id="report-search" name="search" type="search" value="${esc(filters.search)}" placeholder="Judul, ringkasan, atau nama proyek"></div>
          <div class="field" style="flex:0 1 180px"><label for="report-type">Tipe</label><select id="report-type" name="report_type">${optionsHtml(['project', 'bug_fix', 'maintenance', 'deployment'], filters.report_type, { includeEmpty: true, emptyLabel: 'Semua tipe' })}</select></div>
          <div class="field" style="flex:0 1 160px"><label for="report-status">Status</label><select id="report-status" name="status">${optionsHtml(['draft', 'final'], filters.status, { includeEmpty: true, emptyLabel: 'Semua status' })}</select></div>
          <button type="submit" class="btn btn-dark btn-sm">Terapkan</button>
          ${filters.search || filters.report_type || filters.status ? '<button type="button" class="btn btn-ghost btn-sm" id="report-filter-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Laporan</th><th>Tipe</th><th>Status</th><th>Ringkasan</th><th>Dibuat</th><th>Aksi</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${paginationHtml(res.meta, 'reports')}
      </div>`;

    $('#report-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      filters.search = $('#report-search').value.trim();
      filters.report_type = $('#report-type').value;
      filters.status = $('#report-status').value;
      state.pageNum.reports = 1;
      loadPage('reports');
    });
    const resetBtn = $('#report-filter-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      filters.search = '';
      filters.report_type = '';
      filters.status = '';
      state.pageNum.reports = 1;
      loadPage('reports');
    });

    const findReport = (id) => items.find((item) => item.id === Number(id));
    $$('[data-toggle-report]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        const report = findReport(button.dataset.toggleReport);
        if (!report) return;
        const next = report.status === 'final' ? 'draft' : 'final';
        try {
          await api(`/reports/${report.id}`, { method: 'PUT', body: { status: next } });
          toast(`Laporan ditandai ${pretty(next)}.`, 'success');
          loadPage('reports');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
    $$('[data-delete-report]', els.content).forEach((button) => {
      button.addEventListener('click', async () => {
        if (!window.confirm('Hapus laporan ini? Tindakan ini tidak dapat dibatalkan.')) return;
        try {
          const result = await api(`/reports/${button.dataset.deleteReport}`, { method: 'DELETE' });
          toast(result.message || 'Laporan dihapus.', 'success');
          loadPage('reports');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Aktivitas AI
  // ---------------------------------------------------------------------------
  async function openActivity(id) {
    let res;
    try {
      res = await api(`/ai-activities/${id}`);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    const activity = res.data;
    openModal(`Aktivitas AI #${activity.id}`, `
      <dl class="kv">
        ${kvRows([
          ['Waktu', fmtDate(activity.created_at)],
          ['Agen', badge(activity.agent)],
          ['Aksi', `<span class="mono">${esc(activity.action)}</span>`],
          ['Tool', activity.tool_name ? `<span class="mono">${esc(activity.tool_name)}</span>` : '-'],
          ['Status', badge(activity.status)],
          ['Proyek', esc(activity.project_name || '-')],
          ['Client', esc(activity.client_name || '-')],
          ['Durasi', fmtDuration(activity.duration_ms)],
          ['Ringkasan', esc(activity.summary || '-')],
        ])}
      </dl>
      <div class="modal-section">
        <h3>Input</h3>
        <pre class="code">${esc(activity.input === null || activity.input === undefined ? 'null' : JSON.stringify(activity.input, null, 2))}</pre>
      </div>
      <div class="modal-section">
        <h3>Output</h3>
        <pre class="code">${esc(activity.output === null || activity.output === undefined ? 'null' : JSON.stringify(activity.output, null, 2))}</pre>
      </div>
    `, { wide: true });
  }

  async function renderActivities() {
    const filters = state.filters.activities;
    const res = await api(`/ai-activities${queryString({ page: state.pageNum.activities, limit: 15, search: filters.search, agent: filters.agent, status: filters.status })}`);
    const items = res.data;

    const rows = items.length
      ? items.map((activity) => `
        <tr>
          <td class="nowrap small muted">${fmtDate(activity.created_at)}</td>
          <td>${badge(activity.agent)}</td>
          <td><div class="cell-main mono">${esc(activity.action)}</div>${activity.tool_name ? `<div class="cell-sub mono">${esc(activity.tool_name)}</div>` : ''}</td>
          <td>${badge(activity.status)}</td>
          <td><div class="cell-clip">${esc(activity.summary || '-')}</div></td>
          <td class="small">${esc(activity.project_name || '-')}<div class="cell-sub">${esc(activity.client_name || '')}</div></td>
          <td class="nowrap small">${fmtDuration(activity.duration_ms)}</td>
          <td class="actions"><button type="button" class="btn btn-ghost btn-xs" data-open-activity="${activity.id}">Detail</button></td>
        </tr>`).join('')
      : '<tr><td colspan="8"><div class="empty">Belum ada aktivitas AI yang tercatat.</div></td></tr>';

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Aktivitas AI</h2><p>Jejak audit seluruh tindakan agen: tool call, pembuatan laporan, deployment, maintenance, dan pengiriman pesan.</p></div>
        <button type="button" class="btn btn-ghost" id="activity-refresh">⟳ Muat ulang</button>
      </div>
      <div class="card">
        <form class="filter-bar" id="activity-filter-form">
          <div class="field"><label for="activity-search">Cari aktivitas</label><input id="activity-search" name="search" type="search" value="${esc(filters.search)}" placeholder="Aksi, nama tool, atau ringkasan"></div>
          <div class="field" style="flex:0 1 190px"><label for="activity-agent">Agen</label><select id="activity-agent" name="agent">${optionsHtml(AGENTS, filters.agent, { includeEmpty: true, emptyLabel: 'Semua agen' })}</select></div>
          <div class="field" style="flex:0 1 160px"><label for="activity-status">Status</label><select id="activity-status" name="status">${optionsHtml(['success', 'failed', 'warning', 'info'], filters.status, { includeEmpty: true, emptyLabel: 'Semua status' })}</select></div>
          <button type="submit" class="btn btn-dark btn-sm">Terapkan</button>
          ${filters.search || filters.agent || filters.status ? '<button type="button" class="btn btn-ghost btn-sm" id="activity-filter-reset">Reset</button>' : ''}
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Waktu</th><th>Agen</th><th>Aksi</th><th>Status</th><th>Ringkasan</th><th>Proyek / Client</th><th>Durasi</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${paginationHtml(res.meta, 'activities')}
      </div>`;

    $('#activity-refresh').addEventListener('click', () => loadPage('activities'));
    $('#activity-filter-form').addEventListener('submit', (event) => {
      event.preventDefault();
      filters.search = $('#activity-search').value.trim();
      filters.agent = $('#activity-agent').value;
      filters.status = $('#activity-status').value;
      state.pageNum.activities = 1;
      loadPage('activities');
    });
    const resetBtn = $('#activity-filter-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      filters.search = '';
      filters.agent = '';
      filters.status = '';
      state.pageNum.activities = 1;
      loadPage('activities');
    });
  }

  // ---------------------------------------------------------------------------
  // Simulator WhatsApp
  // ---------------------------------------------------------------------------
  const SIM_EXAMPLES = [
    { name: 'Bu Sari', message: 'Halo, saya ingin membuat website company profile untuk toko kue saya.' },
    { name: 'Pak Budi', message: 'Halo kak, website kami error. Halaman kontak tidak bisa dibuka dan muncul pesan error.' },
    { name: 'Rina', message: 'Saya mau tanya berapa estimasi biaya pembuatan website toko online?' },
    { name: 'Andi', message: 'Selamat pagi, apakah bisa tambah fitur katalog produk di website kami?' },
    { name: 'Dewi', message: 'Halo, saya butuh maintenance rutin dan backup bulanan untuk website toko saya.' },
    { name: 'Tono', message: 'Halo, jam operasional layanan chat ini sampai jam berapa ya?' },
  ];

  function autoProjectHtml(auto) {
    const project = auto?.project;
    if (!auto || !project) return '';
    const slug = project.slug || '';
    const previewUrl = slug ? `/preview/${encodeURIComponent(slug)}/` : '';
    const finished = ['completed', 'maintenance', 'on_hold', 'cancelled'].includes(project.status);
    const busy = !finished;
    const previewReady = ['completed', 'maintenance'].includes(project.status) || Boolean(project.live_url);
    const created = Boolean(auto.created);
    const alertClass = !created
      ? 'alert-info'
      : (project.status === 'completed' || project.status === 'maintenance'
        ? 'alert-success'
        : (busy ? 'alert-info' : 'alert-warn'));
    const headline = created
      ? (project.status === 'completed' || project.status === 'maintenance'
        ? 'Proyek otomatis selesai dibangun dan lulus pengujian'
        : (auto.build_started ? 'Proyek sedang dibangun otomatis di background' : 'Proyek otomatis dibuat'))
      : 'Permintaan ditautkan ke proyek yang sedang dikerjakan';
    const note = created
      ? (project.status === 'completed' || project.status === 'maintenance'
        ? 'Notifikasi selesai sudah dikirim ke percakapan client.'
        : (auto.build_started
          ? 'Anda tidak perlu menekan tombol apa pun: build berjalan otomatis dan status di panel ini diperbarui berkala. Notifikasi dikirim ke percakapan setelah selesai.'
          : (auto.error ? `Build belum dapat dimulai: ${auto.error}` : 'Tim akan menindaklanjuti proyek ini.')))
      : 'Tidak ada proyek baru yang dibuat; detail tambahan tercatat pada proyek tersebut.';

    return `
      <div class="modal-section">
        <h3>Proyek Otomatis</h3>
        <div class="alert ${alertClass}">
          <strong>${esc(headline)}</strong>
          <div class="small" style="margin-top:4px">${esc(note)}</div>
        </div>
        <dl class="kv">
          ${kvRows([
            ['Proyek', `#${esc(project.id)} — ${esc(project.name)}${slug ? ` <span class="mono muted small">${esc(slug)}</span>` : ''}`],
            ['Status', `${badge(project.status)}${created && busy ? ' <span class="badge badge-blue">Build berjalan / antre</span>' : ''}${!created ? ' <span class="small muted">tertaut ke proyek aktif</span>' : ''}`],
            ['Pratinjau', previewReady && previewUrl ? `<a href="${previewUrl}" target="_blank" rel="noopener noreferrer">${esc(previewUrl)} ↗</a>` : '<span class="muted">Tersedia setelah build selesai</span>'],
          ])}
        </dl>
        <div class="btn-group" style="margin-top:10px">
          <button type="button" class="btn btn-primary btn-sm" data-open-project="${esc(project.id)}">Buka Proyek</button>
          ${previewReady && previewUrl ? `<a class="btn btn-ghost btn-sm" href="${previewUrl}" target="_blank" rel="noopener noreferrer">Buka Pratinjau ↗</a>` : ''}
        </div>
      </div>`;
  }

  function waBotSignature(status) {
    if (!status) return '';
    const web = status.whatsapp_web || {};
    return JSON.stringify([
      status.transport,
      status.dry_run,
      web.enabled,
      web.started,
      web.connecting,
      web.connected,
      web.needs_pairing,
      web.last_error,
      web.user?.phone ?? null,
      web.qr_generated_at ?? null,
      web.qr_data_url ? web.qr_data_url.length : 0,
      web.qr_data_url ?? null,
      web.presence_available ?? null,
      status.operating_hours
        ? [
          status.operating_hours.enabled,
          status.operating_hours.is_open,
          status.operating_hours.label,
          status.operating_hours.current_time,
          status.operating_hours.timezone_label,
        ]
        : null,
    ]);
  }

  function waBotPanelHtml(status) {
    if (!status) {
      return '<div class="loading">Memuat status bot WhatsApp...</div>';
    }
    const web = status.whatsapp_web || {};
    const transport = status.transport || 'dry_run';
    const connected = Boolean(web.connected);
    const transportBadge = transport === 'whatsapp_web'
      ? '<span class="badge badge-green">● Bot QR terhubung</span>'
      : transport === 'cloud_api'
        ? '<span class="badge badge-green">● Cloud API aktif</span>'
        : '<span class="badge badge-amber">● Belum tertaut (dry-run)</span>';

    const schedule = status.operating_hours || null;
    const scheduleBadge = schedule
      ? (!schedule.enabled
        ? '<span class="badge badge-blue">Aktif 24 jam</span>'
        : schedule.is_open
          ? '<span class="badge badge-green"><span class="pulse-dot">●</span> Dalam jam operasional</span>'
          : '<span class="badge badge-amber">● Di luar jam operasional — bot tidak membalas</span>')
      : '';
    const scheduleHtml = schedule
      ? `<div class="bot-schedule">
          <span class="bot-schedule-label">Jam operasional bot</span>
          <strong>${esc(schedule.label || '-')}</strong>
          ${scheduleBadge}
          <span class="small muted">Sekarang ${esc(schedule.current_time || '-')} ${esc(schedule.timezone_label || '')}</span>
        </div>`
      : '';

    let body = '';
    if (transport === 'cloud_api') {
      body = '<div class="alert alert-success"><strong>Cloud API aktif.</strong> Pesan masuk dan keluar memakai WhatsApp Cloud API resmi dari Meta.</div>';
    } else if (!web.enabled) {
      body = '<div class="alert alert-warn"><strong>Bot QR nonaktif.</strong> Set <code>WHATSAPP_WEB_ENABLED=true</code> di <code>.env</code> lalu restart server untuk mengaktifkan bot scan QR.</div>';
    } else if (connected) {
      const phone = web.user?.phone ? `+${esc(web.user.phone)}` : '(nomor belum terbaca)';
      const scheduleText = schedule
        ? ` Jam operasional bot: <strong>${esc(schedule.label)}</strong>. Di luar jam tersebut bot tidak membalas otomatis, tetapi pesan Anda tetap tersimpan untuk ditindaklanjuti.`
        : '';
      body = `
        <div class="alert alert-success"><strong>Bot WhatsApp terhubung.</strong> Terkirim sebagai ${phone}. Pesan dari nomor lain yang masuk ke nomor ini akan otomatis dibalas AI, dicatat di dashboard, dan permintaan proyek baru langsung dibangun.${scheduleText}</div>
        <div class="btn-group">
          <button type="button" class="btn btn-ghost btn-sm" data-wa-web-action="restart">Restart Koneksi</button>
          <button type="button" class="btn btn-danger btn-sm" data-wa-web-action="logout">Logout &amp; Hapus Sesi</button>
        </div>`;
    } else if (web.qr_data_url) {
      body = `
        <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
          <div>
            <img src="${esc(web.qr_data_url)}" alt="QR login WhatsApp" width="260" height="260" style="width:260px;height:260px;background:#fff;border-radius:12px;padding:8px">
            <div class="small muted" style="margin-top:6px">QR dibuat ${esc(fmtDate(web.qr_generated_at))} &middot; diperbarui otomatis</div>
          </div>
          <div style="flex:1;min-width:220px">
            <div class="alert alert-info"><strong>Scan QR ini dari WhatsApp di HP:</strong><br>WhatsApp &rarr; Perangkat Tertaut &rarr; Tautkan Perangkat &rarr; scan QR di samping.</div>
            <p class="small muted">QR berlaku sekitar 20&ndash;60 detik. Jika kedaluwarsa, WhatsApp mengirim QR baru dan panel ini memperbaruinya otomatis. Setelah scan berhasil, status berubah menjadi <strong>Terhubung</strong>.</p>
            <div class="btn-group">
              <button type="button" class="btn btn-ghost btn-sm" data-wa-web-action="restart">Minta QR Baru</button>
            </div>
          </div>
        </div>`;
    } else {
      const err = web.last_error ? `<div class="alert alert-danger" style="margin-top:10px"><strong>Kendala koneksi:</strong> ${esc(web.last_error)}</div>` : '';
      body = `
        <div class="alert alert-info"><strong>Menunggu QR dari WhatsApp...</strong> Bot sedang menghubungkan diri ke WhatsApp Web. QR akan tampil di sini otomatis dalam beberapa detik.</div>
        ${err}
        <div class="btn-group">
          <button type="button" class="btn btn-primary btn-sm" data-wa-web-action="start">Mulai / Tampilkan QR</button>
          <button type="button" class="btn btn-ghost btn-sm" data-wa-web-action="restart">Restart Bot</button>
        </div>`;
    }

    const activeNote = status.dry_run
      ? '<strong>dry-run</strong> (balasan hanya disimpan, belum dikirim nyata ke WhatsApp)'
      : `<strong>aktif</strong> lewat ${transport === 'whatsapp_web' ? 'Bot QR (WhatsApp Web)' : 'WhatsApp Cloud API'}`;
    return `
      <div class="card-head" style="padding:0 0 12px;border:0"><h2>Bot WhatsApp</h2>${transportBadge}</div>
      ${scheduleHtml}
      ${body}
      <p class="small muted" style="margin-bottom:0">Status pengiriman: ${activeNote}. ${web.enabled ? 'Bot QR berjalan di background dan menyambung ulang otomatis selama sesi masih valid. Efek mengetik aktif saat bot mengirim balasan.' : ''}</p>`;
  }

  async function fetchWhatsAppStatus() {
    const res = await api('/whatsapp/status');
    return res.data;
  }

  function applyWaBotStatus(status, { force = false } = {}) {
    state.waBotStatus = status;
    const sig = waBotSignature(status);
    if (!force && sig === state.waBotSig) return;
    state.waBotSig = sig;
    const panel = $('#wa-bot-panel');
    if (panel) panel.innerHTML = waBotPanelHtml(status);
  }

  async function refreshWhatsAppBotStatus() {
    try {
      const status = await fetchWhatsAppStatus();
      applyWaBotStatus(status);
    } catch (error) {
      // Gangguan jaringan sesaat: panel tetap memakai status terakhir.
    }
  }

  async function handleWaWebAction(action, button) {
    if (!['start', 'restart', 'logout'].includes(action)) return;
    if (action === 'logout' && !window.confirm('Logout bot WhatsApp? Sesi perangkat tertaut akan dihapus dan Anda perlu scan QR lagi.')) {
      return;
    }
    const labels = { start: 'Memulai bot...', restart: 'Restart bot...', logout: 'Logout...' };
    const previous = button.textContent;
    button.disabled = true;
    button.textContent = labels[action];
    try {
      const res = await api(`/whatsapp/web/${action}`, { method: 'POST' });
      applyWaBotStatus(res.data, { force: true });
      toast(res.message || 'Status bot WhatsApp diperbarui.', 'success');
    } catch (error) {
      toast(error.message, 'error');
      button.disabled = false;
      button.textContent = previous;
    }
    refreshWhatsAppBotStatus();
  }

  function simulatorResultHtml(result, { animate = false } = {}) {
    const delivery = result.delivery || {};
    const request = result.request || null;
    if (result.skipped) {
      const hours = result.operating_hours || {};
      return `
        <div class="result-fade">
          <div class="alert alert-warn">
            <strong>Pesan tersimpan, belum dibalas otomatis.</strong>
            <div class="small" style="margin-top:4px">Bot sedang berada di luar jam operasional${hours.label ? ` (${esc(hours.label)})` : ''}. Pesan client tetap tercatat di percakapan dan akan ditindaklanjuti pada jam operasional berikutnya.</div>
          </div>
          <dl class="kv">
            ${kvRows([
              ['Client', `${esc(result.client?.name || '(Tanpa nama)')} <span class="mono muted">${esc(result.client?.wa_phone || '')}</span>`],
              ['Percakapan', `#${esc(result.conversation_id)}`],
              ['Jam operasional', hours.label ? `${esc(hours.label)} <span class="badge badge-amber">Di luar jam operasional</span>` : '<span class="muted">-</span>'],
              ['Permintaan tercatat', '<span class="muted">Tidak diproses otomatis di luar jam operasional</span>'],
            ])}
          </dl>
          <div class="modal-section">
            <div class="btn-group">
              <button type="button" class="btn btn-primary btn-sm" data-open-conversation="${esc(result.conversation_id)}">Buka Percakapan</button>
            </div>
          </div>
        </div>`;
    }
    const replyClass = animate ? ' typing-cursor' : '';
    const replyAttr = animate ? ' data-typewriter="1"' : '';
    return `
      <div class="result-fade">
        <div class="alert alert-success">Pesan diproses dalam mode <strong>${esc(pretty(result.mode || 'lokal'))}</strong>.</div>
        <dl class="kv">
          ${kvRows([
            ['Client', `${esc(result.client?.name || '(Tanpa nama)')} <span class="mono muted">${esc(result.client?.wa_phone || '')}</span>`],
            ['Percakapan', `#${esc(result.conversation_id)}`],
            ['Pengiriman', delivery.dryRun
              ? '<span class="badge badge-amber">Dry-run</span> <span class="small muted">tersimpan, belum dikirim ke WhatsApp (bot QR belum tertaut / Cloud API belum diisi)</span>'
              : delivery.sent
                ? `<span class="badge badge-green">Terkirim</span> <span class="small muted">${delivery.transport === 'whatsapp_web' ? 'lewat Bot QR (WhatsApp Web)' : 'lewat WhatsApp Cloud API'}</span>`
                : `<span class="badge badge-red">Gagal</span> <span class="small muted">${esc(delivery.error || '')}</span>`],
            ['Permintaan tercatat', request ? `#${esc(request.id)} — ${esc(request.title)} ${badge(request.category)} ${badge(request.status)}` : '<span class="muted">Tidak ada permintaan baru (mis. hanya sapaan)</span>'],
          ])}
        </dl>
        ${autoProjectHtml(result.auto_project)}
        <div class="modal-section">
          <h3>Balasan Agen</h3>
          <div class="chat-msg outbound"><div class="chat-meta"><strong>AI Support</strong> ${badge('sent')}</div><div class="chat-text${replyClass}"${replyAttr}>${esc(result.reply || '')}</div></div>
        </div>
        <div class="modal-section">
          <div class="btn-group">
            <button type="button" class="btn btn-primary btn-sm" data-open-conversation="${esc(result.conversation_id)}">Buka Percakapan</button>
            <button type="button" class="btn btn-ghost btn-sm" data-goto="requests">Lihat Request</button>
          </div>
        </div>
      </div>`;
  }

  function inboxMessagesHtml(items) {
    if (!items.length) {
      return '<div class="empty"><strong>Belum ada pesan masuk</strong>Pesan dari simulator atau webhook WhatsApp akan langsung tampil di sini tanpa perlu refresh.</div>';
    }
    return `<ul class="list-plain">${items.map((message) => `
      <li>
        <div class="li-title">${esc(message.client_name || '(Tanpa nama)')} <span class="mono muted small">${esc(message.wa_phone || '')}</span> <span class="small muted">• ${fmtDate(message.created_at)}</span></div>
        <div class="inbox-text">${esc(message.content || '')}</div>
        <div class="btn-group" style="margin-top:8px">
          <button type="button" class="btn btn-ghost btn-xs" data-open-conversation="${esc(message.conversation_id)}">Buka Chat</button>
        </div>
      </li>`).join('')}</ul>`;
  }

  async function fetchInboxMessages() {
    const res = await api('/messages?direction=inbound&limit=10');
    return res.data || [];
  }

  async function refreshSimulatorInbox({ force = false } = {}) {
    const box = $('#sim-inbox');
    if (!box) return;
    let items;
    try {
      items = await fetchInboxMessages();
    } catch (error) {
      return;
    }
    const sig = JSON.stringify(items);
    if (!force && sig === state.liveInboxSig) return;
    state.liveInboxSig = sig;
    box.innerHTML = inboxMessagesHtml(items);
  }

  async function refreshSimulatorLive() {
    await Promise.allSettled([refreshSimulatorInbox(), refreshWhatsAppBotStatus()]);

    // Perbarui status proyek otomatis di panel hasil sampai build selesai.
    const auto = state.simulatorResult?.auto_project;
    const project = auto?.project;
    if (!auto || !project || !auto.created || !auto.build_started) return;
    if (!ACTIVE_PROJECT_STATUSES.includes(project.status)) return;

    let detail;
    try {
      const res = await api(`/projects/${project.id}`);
      detail = res.data;
    } catch (error) {
      return;
    }
    const next = {
      ...project,
      status: detail.status,
      slug: detail.slug ?? project.slug,
      deployment_status: detail.deployment_status ?? project.deployment_status,
      live_url: detail.live_url ?? project.live_url,
      is_busy: Boolean(detail.is_busy),
      updated_at: detail.updated_at ?? project.updated_at,
    };
    const sig = JSON.stringify([next.id, next.status, next.deployment_status, next.is_busy]);
    if (sig === state.simResultSig) return;
    state.simResultSig = sig;
    auto.project = next;
    const resultBox = $('#sim-result');
    if (resultBox) resultBox.innerHTML = simulatorResultHtml(state.simulatorResult);
  }

  async function renderSimulator() {
    const draft = state.simDraft || (state.simDraft = { phone: '', name: '', message: '' });
    const last = state.simulatorResult;
    let inboxItems = [];
    let inboxError = '';
    const [statusResult, inboxResult] = await Promise.allSettled([fetchWhatsAppStatus(), fetchInboxMessages()]);
    if (inboxResult.status === 'fulfilled') {
      inboxItems = inboxResult.value;
      state.liveInboxSig = JSON.stringify(inboxItems);
    } else {
      inboxError = inboxResult.reason?.message || 'Gagal memuat pesan masuk.';
    }
    if (statusResult.status === 'fulfilled') {
      state.waBotStatus = statusResult.value;
      state.waBotSig = waBotSignature(state.waBotStatus);
    }

    els.content.innerHTML = `
      <div class="page-head">
        <div><h2>Simulator WhatsApp</h2><p>Kirim pesan seolah-olah dari client WhatsApp untuk menguji agen customer support tanpa webhook Meta. Pesan, permintaan, dan balasan benar-benar tersimpan di database.</p></div>
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-head"><h2>Pesan Masuk Simulasi</h2></div>
          <div class="card-body">
            <form id="sim-form" autocomplete="off">
              <div class="form-grid">
                <div class="field"><label for="sim-phone">Nomor WhatsApp</label><input id="sim-phone" name="phone" type="text" value="${esc(draft.phone)}" placeholder="081234567890" required></div>
                <div class="field"><label for="sim-name">Nama (opsional)</label><input id="sim-name" name="name" type="text" value="${esc(draft.name)}" placeholder="Nama client"></div>
                <div class="field full"><label for="sim-message">Pesan</label><textarea id="sim-message" name="message" rows="4" required placeholder="Contoh: Halo, saya ingin membuat website company profile untuk toko kue saya.">${esc(draft.message)}</textarea></div>
              </div>
              <div class="form-actions">
                <button type="button" class="btn btn-ghost" id="sim-fill-example">Isi contoh</button>
                <button type="submit" class="btn btn-primary" id="sim-submit">Kirim Pesan Simulasi</button>
              </div>
            </form>
            <p class="small muted" style="margin-bottom:0">Contoh pesan: sapaan, permintaan proyek baru, laporan bug, permintaan fitur, maintenance, atau pertanyaan harga. Permintaan proyek baru otomatis dibuatkan proyek dan langsung dibangun di background (lihat panel Hasil dan halaman Proyek).</p>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>Hasil</h2></div>
          <div class="card-body" id="sim-result">${last ? simulatorResultHtml(last) : '<div class="empty"><strong>Belum ada hasil</strong>Kirim pesan simulasi untuk melihat balasan agen dan data yang tercatat.</div>'}</div>
        </div>
      </div>
      <div class="card" style="margin-top:18px">
        <div class="card-body" id="wa-bot-panel">${waBotPanelHtml(state.waBotStatus)}</div>
      </div>
      <div class="card" style="margin-top:18px">
        <div class="card-head"><h2>Pesan Masuk Terbaru</h2><span class="badge badge-green">● Live</span></div>
        <div class="card-body" id="sim-inbox">${inboxError ? `<div class="alert alert-danger">${esc(inboxError)}</div>` : inboxMessagesHtml(inboxItems)}</div>
        <div class="pagination"><span>Diperbarui otomatis setiap ${Math.round(LIVE_REFRESH_MS / 1000)} detik — termasuk pesan yang masuk lewat webhook WhatsApp.</span></div>
      </div>`;

    const form = $('#sim-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const phone = $('#sim-phone').value.trim();
      const name = $('#sim-name').value.trim();
      const message = $('#sim-message').value.trim();
      state.simDraft = { phone, name, message };
      if (!phone || !message) {
        toast('Nomor WhatsApp dan pesan wajib diisi.', 'error');
        return;
      }
      const submitBtn = $('#sim-submit');
      const resultBox = $('#sim-result');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memproses...';
      resultBox.innerHTML = `
        <div class="result-fade">
          <div class="chat-msg inbound">
            <div class="chat-meta"><strong>Client</strong></div>
            <div class="chat-text">${esc(message)}</div>
          </div>
          ${typingBubbleHtml('Agen sedang mengetik')}
        </div>`;
      try {
        const [res] = await Promise.all([
          api('/simulator/whatsapp', { method: 'POST', body: { phone, name: name || null, message } }),
          sleep(700),
        ]);
        state.simulatorResult = res.data;
        state.simResultSig = '';
        resultBox.innerHTML = simulatorResultHtml(res.data, { animate: true });
        const typeTarget = $('[data-typewriter="1"]', resultBox);
        if (typeTarget) typewriteElement(typeTarget);
        form.reset();
        state.simDraft = { phone: '', name: '', message: '' };
        $('#sim-phone').value = res.data.client?.wa_phone || '';
        refreshSimulatorInbox();
        toast(res.message || 'Pesan simulasi diproses.', 'success');
      } catch (error) {
        resultBox.innerHTML = `<div class="alert alert-danger result-fade">${esc(error.message)}</div>`;
        toast(error.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim Pesan Simulasi';
      }
    });

    $('#sim-fill-example').addEventListener('click', () => {
      const example = SIM_EXAMPLES[Math.floor(Math.random() * SIM_EXAMPLES.length)];
      $('#sim-name').value = example.name;
      $('#sim-message').value = example.message;
      if (!$('#sim-phone').value) $('#sim-phone').value = '081234567890';
    });
  }

  // ---------------------------------------------------------------------------
  // Delegasi event konten & inisialisasi
  // ---------------------------------------------------------------------------
  function handleContentClick(event) {
    const target = event.target.closest('button, a');
    if (!target || !els.content.contains(target)) return;

    if (target.matches('[data-wa-web-action]')) {
      event.preventDefault();
      handleWaWebAction(target.dataset.waWebAction, target);
      return;
    }
    if (target.matches('[data-goto]')) {
      event.preventDefault();
      loadPage(target.dataset.goto);
      return;
    }
    if (target.matches('[data-goto-page]')) {
      const key = target.dataset.gotoPage;
      state.pageNum[key] = Math.max(1, (state.pageNum[key] || 1) + Number(target.dataset.delta || 0));
      loadPage(state.page);
      return;
    }
    if (target.matches('[data-open-project]')) {
      event.preventDefault();
      openProjectDetail(Number(target.dataset.openProject));
      return;
    }
    if (target.matches('[data-open-report]')) {
      event.preventDefault();
      openReport(Number(target.dataset.openReport));
      return;
    }
    if (target.matches('[data-open-activity]')) {
      event.preventDefault();
      openActivity(Number(target.dataset.openActivity));
      return;
    }
    if (target.matches('[data-open-conversation]')) {
      event.preventDefault();
      openConversation(Number(target.dataset.openConversation));
      return;
    }
    if (target.matches('[data-open-log]')) {
      event.preventDefault();
      openLog(Number(target.dataset.openLog));
    }
  }

  async function checkSession() {
    try {
      const res = await api('/dashboard/overview', { skipAuth: true });
      applySystem(res.data.system);
      state.overview = res.data;
      showApp();
      await loadPage('overview', { silent: true });
    } catch (error) {
      if (error.status === 401) {
        clearKey();
        showLogin('Admin key tidak valid atau sudah berubah. Silakan masuk kembali.');
      } else {
        showApp();
        await loadPage('overview');
      }
    }
  }

  function init() {
    els.loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const key = els.adminKey.value.trim();
      if (key.length < 8) {
        els.loginError.textContent = 'Admin key tidak valid (terlalu pendek).';
        return;
      }
      els.loginError.textContent = '';
      const submitBtn = els.loginForm.querySelector('button[type="submit"]');
      const originalLabel = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memeriksa...';

      const previousKey = state.key;
      state.key = key;
      try {
        const res = await api('/dashboard/overview', { skipAuth: true });
        sessionStorage.setItem(STORAGE_KEY, key);
        applySystem(res.data.system);
        state.overview = res.data;
        showApp();
        await loadPage('overview', { silent: true });
        toast('Berhasil masuk sebagai admin.', 'success');
      } catch (error) {
        state.key = previousKey;
        els.loginError.textContent = error.status === 401 ? 'Admin key tidak valid.' : error.message;
        els.adminKey.select();
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      }
    });

    els.nav.addEventListener('click', (event) => {
      const button = event.target.closest('.nav-item');
      if (button) loadPage(button.dataset.page);
    });
    els.logoutBtn.addEventListener('click', () => {
      clearKey();
      closeModal();
      showLogin('Anda telah keluar.');
      toast('Berhasil keluar.', 'info');
    });
    els.refreshBtn.addEventListener('click', () => loadPage(state.page));
    els.menuToggle.addEventListener('click', openSidebar);
    els.sidebarBackdrop.addEventListener('click', closeSidebar);
    els.modalClose.addEventListener('click', closeModal);
    els.modalBackdrop.addEventListener('click', closeModal);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !els.modalRoot.classList.contains('hidden')) closeModal();
    });
    els.content.addEventListener('click', handleContentClick);

    if (!state.key) showLogin();
    else checkSession();
  }

  init();
})();
