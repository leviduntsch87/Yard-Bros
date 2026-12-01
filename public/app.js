'use strict';

/* =========================================================================
   Yard Bros CRM — single-page front end
   ========================================================================= */

const STAGES = [
  { id: 'lead', label: 'New Lead' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'estimate', label: 'Estimate Sent' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'lost', label: 'Lost' },
];
const stageLabel = (id) => (STAGES.find((s) => s.id === id) || { label: id }).label;

const PROJECT_TYPES = [
  'Lawn Mowing / Maintenance', 'Landscape Design & Install', 'Hardscaping / Patio', 'Retaining Wall',
  'Sod Installation', 'Seeding & Aeration', 'Mulch & Bed Cleanup', 'Tree & Shrub Trimming',
  'Irrigation / Sprinklers', 'Spring Cleanup', 'Fall Cleanup / Leaf Removal', 'Fencing', 'Snow Removal',
];
const SOURCES = ['Referral', 'Google', 'Facebook', 'Instagram', 'Yard sign', 'Door hanger', 'Repeat customer', 'Nextdoor', 'Other'];
const SERVICE_PRESETS = [
  ['Lawn mowing, edging & blowing', 45], ['Mulch install (per yard)', 85], ['Bed cleanup & weeding', 120],
  ['Shrub trimming', 150], ['Sod install (per sq ft)', 1.5], ['Core aeration', 95], ['Leaf removal', 175], ['Labor (per hour)', 55],
];

const LOGO = '/logo-file';
const state = { me: null, users: [], settings: null, emailConfigured: false };

/* ------------------------------------------------------------------ utils */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money0 = (n) => `$${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => toISO(new Date());
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
const fmtDate = (s, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => (s ? parseISO(s.slice(0, 10)).toLocaleDateString('en-US', opts) : '');
const fmtDay = (s) => fmtDate(s, { weekday: 'short', month: 'short', day: 'numeric' });
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}
function fmtStamp(s) {
  if (!s) return '';
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function startOfWeek(s) { const d = parseISO(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return toISO(d); }
const telHref = (p) => `tel:${String(p).replace(/[^\d+]/g, '')}`;
const smsHref = (p) => `sms:${String(p).replace(/[^\d+]/g, '')}`;
const mapsHref = (c) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.address, c.city, c.zip].filter(Boolean).join(', '))}`;
const isAdmin = () => state.me && state.me.role === 'admin';
const fullAddress = (a, city, zip) => [a, [city, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : method !== 'GET' ? '{}' : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && state.me) { state.me = null; boot(); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `show${isErr ? ' err' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 3000);
}

function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    out[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return out;
}

function showError(form, msg) {
  let box = $('.error', form);
  if (!box) { box = document.createElement('div'); box.className = 'error'; form.prepend(box); }
  box.textContent = msg;
  box.scrollIntoView({ block: 'nearest' });
}

async function submitting(btn, fn) {
  const label = btn.innerHTML;
  btn.disabled = true; btn.textContent = 'Saving…';
  try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = label; }
}

const userOptions = (selected, { blank = 'Unassigned', activeOnly = true } = {}) =>
  `<option value="">${esc(blank)}</option>` + state.users
    .filter((u) => !activeOnly || u.active || u.id === Number(selected))
    .map((u) => `<option value="${u.id}" ${u.id === Number(selected) ? 'selected' : ''}>${esc(u.name)}</option>`).join('');

const stageOptions = (selected) => STAGES.map((s) => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${s.label}</option>`).join('');

async function loadUsers() { state.users = (await api('GET', '/api/users')).users; }

/* ------------------------------------------------------------------ icons */

const I = {
  dashboard: '<path d="M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z"/>',
  pipeline: '<path d="M3 4h4v16H3zm7 0h4v11h-4zm7 0h4v7h-4z"/>',
  customers: '<path d="M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.7 0-8 1.3-8 4v3h8v-3c0-1.2.5-2.2 1.3-3A11 11 0 0 0 8 13zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4z"/>',
  schedule: '<path d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14zM7 11h5v5H7z"/>',
  invoices: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.5 9zM8 13h8v2H8zm0 4h8v2H8z"/>',
  team: '<path d="M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5zm0 6a3 3 0 1 1-3 3 3 3 0 0 1 3-3zm5.1 11.3A8 8 0 0 1 12 21a8 8 0 0 1-5.1-2.7c.1-1.7 3.4-2.6 5.1-2.6s5 .9 5.1 2.6z"/>',
  settings: '<path d="M19.4 13a7.7 7.7 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.3 7.3 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.3 7.3 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.7 7.7 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.3 7.3 0 0 0 1.7 1L11 21h4l.4-2.9a7.3 7.3 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 3.5-3.5 3.5 3.5 0 0 1-3.5 3.5z"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${I[name]}</svg>`;

/* ------------------------------------------------------------------ modals */

function openModal({ title, body, foot = '', wide = false, onMount }) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `
    <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${title}</h2><button class="x" aria-label="Close">&times;</button></div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div>`;
  const close = () => overlay.remove();
  overlay.close = close;
  $('.x', overlay).onclick = close;
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  $('#modal-root').appendChild(overlay);
  const first = $('input:not([type=hidden]), select, textarea', overlay);
  if (first && window.innerWidth > 760) first.focus();
  if (onMount) onMount(overlay, close);
  return overlay;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { const all = $$('#modal-root .overlay'); if (all.length) all[all.length - 1].remove(); }
});
const closeAllModals = () => { $('#modal-root').innerHTML = ''; };

function confirmBox(message, okLabel = 'Confirm', danger = true) {
  return new Promise((resolve) => {
    openModal({
      title: 'Are you sure?',
      body: `<p style="margin:0">${esc(message)}</p>`,
      foot: `<button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okLabel)}</button>`,
      onMount(el, close) {
        $('[data-no]', el).onclick = () => { close(); resolve(false); };
        $('[data-yes]', el).onclick = () => { close(); resolve(true); };
      },
    });
  });
}

/* ------------------------------------------------------------------ auth */

function renderAuth(needsSetup) {
  $('#app').innerHTML = `
    <div class="auth-wrap"><form class="auth-card" novalidate>
      <img class="logo" src="${LOGO}" alt="Yard Bros">
      <h1>${needsSetup ? 'Welcome to Yard Bros' : 'Sign in'}</h1>
      <p class="lead muted">${needsSetup ? 'Create the owner admin account to get started.' : 'Yard Bros team CRM'}</p>
      ${needsSetup ? `<div class="field"><label for="a-name">Your name</label><input id="a-name" name="name" autocomplete="name" required></div>` : ''}
      <div class="field"><label for="a-email">Email</label><input id="a-email" name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label for="a-pass">Password${needsSetup ? ' (8+ characters)' : ''}</label>
        <input id="a-pass" name="password" type="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required></div>
      <button class="btn primary" type="submit">${needsSetup ? 'Create admin account' : 'Sign in'}</button>
      ${needsSetup ? '' : '<p class="small muted" style="text-align:center;margin:16px 0 0">Need an account? Ask a Yard Bros admin to add you.</p>'}
    </form></div>`;
  const form = $('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    try {
      const { user } = await submitting(btn, () => api('POST', needsSetup ? '/api/setup' : '/api/login', formData(form)));
      state.me = user;
      await startApp();
    } catch (err) { showError(form, err.message); }
  };
}

async function boot() {
  closeAllModals();
  try {
    const { user } = await api('GET', '/api/me');
    state.me = user;
    await startApp();
  } catch {
    const { needsSetup } = await api('GET', '/api/setup-status');
    renderAuth(needsSetup);
  }
}

async function startApp() {
  await loadUsers();
  const s = await api('GET', '/api/settings');
  state.settings = s.settings; state.emailConfigured = s.emailConfigured;
  renderShell();
  route();
}

/* ------------------------------------------------------------------ shell & routing */

const NAV = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'customers', label: 'Customers' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'team', label: 'Team', admin: true },
  { id: 'settings', label: 'Settings' },
];

function renderShell() {
  const items = NAV.filter((n) => !n.admin || isAdmin());
  const links = items.map((n) => `<a href="#/${n.id}" data-nav="${n.id}">${icon(n.id)}<span>${n.label}</span></a>`).join('');
  $('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand"><img src="${LOGO}" alt=""><div><b>YARD BROS</b><span>Landscaping CRM</span></div></div>
        <nav class="nav">${links}</nav>
        <div class="me"><b>${esc(state.me.name)}</b><span class="pill role-${state.me.role}" style="margin-top:4px">${state.me.role === 'admin' ? 'Admin' : 'Employee'}</span>
          <button class="btn sm" data-logout>Sign out</button></div>
      </aside>
      <div>
        <header class="topbar"><img src="${LOGO}" alt=""><b>YARD BROS</b><button class="btn sm" data-logout>Sign out</button></header>
        <main class="main" id="view"></main>
      </div>
    </div>
    <nav class="mobile-nav">${links}</nav>`;
  $$('[data-logout]').forEach((b) => { b.onclick = async () => { await api('POST', '/api/logout'); state.me = null; location.hash = ''; boot(); }; });
}

const VIEWS = {};
let currentView = null;
function route() {
  if (!state.me) return;
  let id = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
  if (!VIEWS[id] || (id === 'team' && !isAdmin())) id = 'dashboard';
  currentView = id;
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === id));
  const view = $('#view');
  view.innerHTML = '<div class="empty">Loading…</div>';
  VIEWS[id](view).catch((e) => { view.innerHTML = `<div class="error">${esc(e.message)}</div>`; });
}
window.addEventListener('hashchange', route);
const refresh = () => { if (currentView) VIEWS[currentView]($('#view')).catch((e) => toast(e.message, true)); };

/* ------------------------------------------------------------------ dashboard */

VIEWS.dashboard = async (view) => {
  const d = await api('GET', `/api/dashboard?today=${todayISO()}`);
  const open = d.counts.lead + d.counts.contacted + d.counts.estimate;
  const openValue = d.values.lead + d.values.contacted + d.values.estimate;
  const max = Math.max(1, ...STAGES.map((s) => d.counts[s.id]));
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Hey ${esc(state.me.name.split(' ')[0])} 👋</h1><div class="muted">${fmtDate(todayISO(), { weekday: 'long', month: 'long', day: 'numeric' })}</div></div>
      <div class="actions"><button class="btn primary" data-new-customer>+ New customer</button><button class="btn" data-new-job>+ Schedule job</button></div>
    </div>
    <div class="stats">
      <div class="card stat"><div class="k">Open leads</div><div class="v">${open}</div><div class="s">${money0(openValue)} potential</div></div>
      <div class="card stat"><div class="k">Jobs today</div><div class="v">${d.today.length}</div><div class="s">${d.upcoming.length ? `Next: ${fmtDay(d.upcoming[0].date)}` : 'Nothing else booked'}</div></div>
      <div class="card stat"><div class="k">Unpaid invoices</div><div class="v">${money0(d.invoices.outstanding)}</div><div class="s" style="${d.invoices.overdue ? 'color:var(--danger)' : ''}">${money0(d.invoices.overdue)} overdue</div></div>
      <div class="card stat"><div class="k">Paid this month</div><div class="v">${money0(d.invoices.paidThisMonth)}</div><div class="s">${d.counts.completed} jobs completed all-time</div></div>
    </div>
    <div class="dash-grid">
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card"><div class="card-head"><h2>Today's jobs</h2><a href="#/schedule" class="small">Full schedule →</a></div>
          ${d.today.length ? d.today.map(jobRow).join('') : '<div class="empty">No jobs on the schedule today.</div>'}</div>
        <div class="card"><div class="card-head"><h2>Coming up</h2></div>
          ${d.upcoming.length ? d.upcoming.map((j) => jobRow(j, true)).join('') : '<div class="empty">No upcoming jobs. Schedule one from a customer.</div>'}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card"><div class="card-head"><h2>Pipeline</h2><a href="#/pipeline" class="small">Open board →</a></div>
          <div class="card-body funnel">${STAGES.map((s) => `
            <div class="funnel-row"><span>${s.label}</span><div class="funnel-bar"><i style="width:${(d.counts[s.id] / max) * 100}%"></i></div><b style="text-align:right">${d.counts[s.id]}</b></div>`).join('')}
          </div></div>
        <div class="card"><div class="card-head"><h2>New leads</h2></div>
          ${d.recentLeads.length ? d.recentLeads.map((c) => `
            <div class="list-row" data-customer="${c.id}"><div class="grow"><b>${esc(c.name)}</b><span class="small muted">${esc(c.project_type || 'Project TBD')} · ${esc(c.phone || 'no phone')}</span></div>
            <span class="small muted">${fmtStamp(c.created_at)}</span></div>`).join('') : '<div class="empty">No new leads right now.</div>'}</div>
      </div>
    </div>`;
  bindCommon(view);
};

function jobRow(j, showDate = false) {
  return `<div class="list-row" data-job="${j.id}">
    <div class="time">${showDate ? `${fmtDate(j.date, { month: 'short', day: 'numeric' })}<div class="small muted" style="font-weight:500">${fmtTime(j.start_time)}</div>` : fmtTime(j.start_time)}</div>
    <div class="grow"><b>${esc(j.customer_name)} — ${esc(j.title)}</b>
      <span class="small muted">${esc(fullAddress(j.customer_address, j.customer_city, '') || 'No address')} · ${esc(j.assigned_name || 'Unassigned')}</span></div>
    ${j.status !== 'scheduled' ? `<span class="pill ${j.status}">${j.status}</span>` : ''}
  </div>`;
}

function bindCommon(root) {
  $$('[data-customer]', root).forEach((el) => { el.onclick = () => openCustomer(Number(el.dataset.customer)); });
  $$('[data-job]', root).forEach((el) => { el.onclick = () => openJob(Number(el.dataset.job)); });
  $$('[data-invoice]', root).forEach((el) => { el.onclick = () => openInvoice(Number(el.dataset.invoice)); });
  $$('[data-new-customer]', root).forEach((el) => { el.onclick = () => customerForm(); });
  $$('[data-new-job]', root).forEach((el) => { el.onclick = () => jobForm({}); });
  $$('[data-new-invoice]', root).forEach((el) => { el.onclick = () => invoiceForm({}); });
}

/* ------------------------------------------------------------------ pipeline */

let pipelineMine = false;
VIEWS.pipeline = async (view) => {
  const { customers } = await api('GET', '/api/customers');
  const list = pipelineMine ? customers.filter((c) => c.assigned_to === state.me.id) : customers;
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Customer pipeline</h1><div class="muted small">Drag cards between stages. Scheduling a job moves a customer to Scheduled automatically.</div></div>
      <div class="actions">
        <div class="tabs"><button data-f="all" class="${pipelineMine ? '' : 'on'}">Everyone</button><button data-f="mine" class="${pipelineMine ? 'on' : ''}">Assigned to me</button></div>
        <button class="btn primary" data-new-customer>+ New customer</button>
      </div>
    </div>
    <div class="board">${STAGES.map((s) => {
      const cards = list.filter((c) => c.stage === s.id);
      const total = cards.reduce((sum, c) => sum + (c.estimated_value || 0), 0);
      return `<section class="column" data-stage="${s.id}">
        <div class="column-head"><b>${s.label} <span class="pill ${s.id}" style="margin-left:4px">${cards.length}</span></b><span>${money0(total)}</span></div>
        ${cards.map((c) => `
          <article class="deal" draggable="true" data-id="${c.id}">
            <b>${esc(c.name)}</b>
            <div class="meta">${esc(c.project_type || 'Project TBD')}</div>
            ${c.phone ? `<div class="meta">${esc(c.phone)}</div>` : ''}
            ${c.next_job ? `<div class="meta">📅 ${fmtDay(c.next_job.slice(0, 10))} ${fmtTime(c.next_job.slice(11))}</div>` : ''}
            <div class="row"><span class="value">${c.estimated_value ? money0(c.estimated_value) : ''}</span><span class="small muted">${esc(c.assigned_name || '')}</span></div>
            <select aria-label="Move ${esc(c.name)} to stage">${stageOptions(c.stage)}</select>
          </article>`).join('') || '<div class="small muted" style="padding:4px">Nothing here</div>'}
      </section>`;
    }).join('')}</div>`;
  bindCommon(view);
  $$('[data-f]', view).forEach((b) => { b.onclick = () => { pipelineMine = b.dataset.f === 'mine'; refresh(); }; });

  const move = async (id, stage) => {
    try { await api('PATCH', `/api/customers/${id}`, { stage }); toast(`Moved to ${stageLabel(stage)}`); } catch (e) { toast(e.message, true); }
    refresh();
  };
  $$('.deal', view).forEach((card) => {
    card.addEventListener('click', (e) => { if (e.target.tagName !== 'SELECT') openCustomer(Number(card.dataset.id)); });
    card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', card.dataset.id); card.classList.add('dragging'); });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    $('select', card).addEventListener('change', (e) => move(card.dataset.id, e.target.value));
  });
  $$('.column', view).forEach((col) => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drag-over'); });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', (e) => {
      e.preventDefault(); col.classList.remove('drag-over');
      const id = e.dataTransfer.getData('text/plain');
      const card = $(`.deal[data-id="${id}"]`, view);
      if (card && card.closest('.column') !== col) move(id, col.dataset.stage);
    });
  });
};

/* ------------------------------------------------------------------ customers */

let customerSearch = ''; let customerStage = '';
VIEWS.customers = async (view) => {
  const { customers } = await api('GET', `/api/customers?q=${encodeURIComponent(customerSearch)}`);
  const list = customerStage ? customers.filter((c) => c.stage === customerStage) : customers;
  view.innerHTML = `
    <div class="page-head"><h1>Customers</h1><div class="actions"><button class="btn primary" data-new-customer>+ New customer</button></div></div>
    <div class="toolbar">
      <input type="search" placeholder="Search name, phone, address, project…" value="${esc(customerSearch)}" aria-label="Search customers">
      <select aria-label="Filter by stage"><option value="">All stages</option>${stageOptions(customerStage)}</select>
    </div>
    <div class="card table-wrap">
      ${list.length ? `<table class="data"><thead><tr><th>Name</th><th>Phone</th><th class="hide-sm">Address</th><th class="hide-sm">Project</th><th>Stage</th><th class="num hide-sm">Est. value</th><th class="hide-sm">Assigned</th></tr></thead><tbody>
        ${list.map((c) => `<tr class="click" data-customer="${c.id}">
          <td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td>
          <td class="hide-sm">${esc(fullAddress(c.address, c.city, c.zip))}</td><td class="hide-sm">${esc(c.project_type)}</td>
          <td><span class="pill ${c.stage}">${stageLabel(c.stage)}</span></td>
          <td class="num hide-sm">${c.estimated_value ? money0(c.estimated_value) : ''}</td><td class="hide-sm">${esc(c.assigned_name || '')}</td></tr>`).join('')}
      </tbody></table>` : `<div class="empty">${customerSearch || customerStage ? 'No customers match.' : 'No customers yet. Add your first one!'}</div>`}
    </div>`;
  bindCommon(view);
  const search = $('input[type=search]', view);
  let t;
  search.oninput = () => { clearTimeout(t); t = setTimeout(() => { customerSearch = search.value; refresh(); }, 250); };
  if (customerSearch) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
  $('select', view).onchange = (e) => { customerStage = e.target.value; refresh(); };
};

function customerForm(c = null, onSaved) {
  const v = c || { stage: 'lead', preferred_contact: 'phone', assigned_to: '' };
  openModal({
    title: c ? `Edit ${esc(c.name)}` : 'New customer',
    wide: true,
    body: `<form novalidate>
      <div class="form-section">Contact</div>
      <div class="grid2">
        <div class="field"><label>Full name *</label><input name="name" value="${esc(v.name)}" required></div>
        <div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(v.phone)}"></div>
        <div class="field"><label>Email</label><input name="email" type="email" value="${esc(v.email)}"></div>
        <div class="field"><label>Preferred contact</label><select name="preferred_contact">
          ${['phone', 'text', 'email'].map((p) => `<option value="${p}" ${v.preferred_contact === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></div>
      </div>
      <div class="form-section">Property</div>
      <div class="grid3">
        <div class="field span2"><label>Street address</label><input name="address" value="${esc(v.address)}" autocomplete="street-address"></div>
        <div class="field"><label>Gate / access code</label><input name="gate_code" value="${esc(v.gate_code)}"></div>
        <div class="field"><label>City</label><input name="city" value="${esc(v.city)}"></div>
        <div class="field"><label>ZIP</label><input name="zip" value="${esc(v.zip)}"></div>
        <div class="field"><label>Property / lot size</label><input name="property_size" value="${esc(v.property_size)}" placeholder="e.g. 1/4 acre"></div>
      </div>
      <div class="form-section">Project</div>
      <div class="grid2">
        <div class="field"><label>Project type</label><input name="project_type" list="dl-types" value="${esc(v.project_type)}" placeholder="Pick or type"></div>
        <div class="field"><label>Estimated value ($)</label><input name="estimated_value" type="number" min="0" step="0.01" value="${v.estimated_value || ''}"></div>
        <div class="field span2"><label>Project details</label><textarea name="description" placeholder="What does the customer want done? Measurements, materials, pets, special requests…">${esc(v.description)}</textarea></div>
        <div class="field"><label>Lead source</label><input name="source" list="dl-sources" value="${esc(v.source)}"></div>
        <div class="field"><label>Pipeline stage</label><select name="stage">${stageOptions(v.stage)}</select></div>
        <div class="field"><label>Assigned to</label><select name="assigned_to">${userOptions(v.assigned_to)}</select></div>
      </div>
      <datalist id="dl-types">${PROJECT_TYPES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <datalist id="dl-sources">${SOURCES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    </form>`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>${c ? 'Save changes' : 'Add customer'}</button>`,
    onMount(el, close) {
      const form = $('form', el);
      $('[data-cancel]', el).onclick = close;
      const save = async () => {
        try {
          const body = formData(form);
          const res = await submitting($('[data-save]', el), () => (c ? api('PATCH', `/api/customers/${c.id}`, body) : api('POST', '/api/customers', body)));
          close();
          toast(c ? 'Customer updated' : 'Customer added');
          refresh();
          if (onSaved) onSaved(res.customer); else if (!c) openCustomer(res.customer.id);
        } catch (e) { showError(form, e.message); }
      };
      $('[data-save]', el).onclick = save;
      form.onsubmit = (e) => { e.preventDefault(); save(); };
    },
  });
}

async function openCustomer(id) {
  let data; let invoices;
  try {
    [data, { invoices }] = await Promise.all([api('GET', `/api/customers/${id}`), api('GET', `/api/invoices?customer_id=${id}`)]);
  } catch (e) { return toast(e.message, true); }
  const { customer: c, jobs, notes } = data;
  const addr = fullAddress(c.address, c.city, c.zip);
  const field = (k, v, full) => `<div class="${full ? 'full' : ''}"><div class="k">${k}</div><div class="v">${v || '<span class="muted">—</span>'}</div></div>`;
  const overlay = openModal({
    title: `${esc(c.name)} <span class="pill ${c.stage}" style="vertical-align:middle;margin-left:6px">${stageLabel(c.stage)}</span>`,
    wide: true,
    body: `
      <div class="quick">
        ${c.phone ? `<a class="btn sm" href="${telHref(c.phone)}">📞 Call</a><a class="btn sm" href="${smsHref(c.phone)}">💬 Text</a>` : ''}
        ${c.email ? `<a class="btn sm" href="mailto:${esc(c.email)}">✉️ Email</a>` : ''}
        ${addr ? `<a class="btn sm" href="${mapsHref(c)}" target="_blank" rel="noopener">📍 Directions</a>` : ''}
        <button class="btn sm accent" data-sched>+ Schedule job</button>
        <button class="btn sm" data-inv>+ Create invoice</button>
      </div>
      <div class="detail-grid">
        ${field('Phone', esc(c.phone))}${field('Email', esc(c.email))}
        ${field('Address', esc(addr), true)}
        ${field('Gate / access code', esc(c.gate_code))}${field('Preferred contact', esc(c.preferred_contact))}
        ${field('Project type', esc(c.project_type))}${field('Estimated value', c.estimated_value ? money(c.estimated_value) : '')}
        ${field('Project details', `<div style="white-space:pre-wrap">${esc(c.description)}</div>`, true)}
        ${field('Property size', esc(c.property_size))}${field('Lead source', esc(c.source))}
        <div><div class="k">Pipeline stage</div><select data-stage style="margin-top:4px">${stageOptions(c.stage)}</select></div>
        <div><div class="k">Assigned to</div><select data-assign style="margin-top:4px">${userOptions(c.assigned_to)}</select></div>
      </div>

      <div class="section"><div class="section-head"><h3>Scheduled jobs (${jobs.length})</h3></div>
        ${jobs.length ? jobs.map((j) => `<div class="mini" data-job="${j.id}"><div><b>${esc(j.title)}</b><div class="small muted">${fmtDay(j.date)} · ${fmtTime(j.start_time)} · ${j.duration_hours}h · ${esc(j.assigned_name || 'Unassigned')}</div></div><span class="pill ${j.status}">${j.status}</span></div>`).join('') : '<div class="small muted">No jobs yet.</div>'}
      </div>

      <div class="section"><div class="section-head"><h3>Invoices (${invoices.length})</h3></div>
        ${invoices.length ? invoices.map((i) => `<div class="mini" data-invoice="${i.id}"><div><b>${esc(i.number)}</b> <span class="small muted">· ${fmtDate(i.issue_date)}</span></div><div style="display:flex;gap:8px;align-items:center"><b>${money(i.total)}</b>${invoicePill(i)}</div></div>`).join('') : '<div class="small muted">No invoices yet.</div>'}
      </div>

      <div class="section"><div class="section-head"><h3>Notes & activity</h3></div>
        <form data-note style="display:flex;gap:8px;margin-bottom:12px"><input name="body" placeholder="Add a note (call outcome, measurements, special requests…)" aria-label="New note"><button class="btn primary">Add</button></form>
        ${notes.map((n) => `<div class="note"><div class="by">${esc(n.author || 'Someone')} · ${fmtStamp(n.created_at)}</div><div class="body">${esc(n.body)}</div></div>`).join('') || '<div class="small muted">No notes yet.</div>'}
      </div>`,
    foot: `${isAdmin() ? '<button class="btn danger left" data-del>Delete customer</button>' : ''}<button class="btn" data-close>Close</button><button class="btn primary" data-edit>Edit details</button>`,
    onMount(el, close) {
      const reopen = () => { close(); return openCustomer(id); };
      bindCommon(el);
      $('[data-close]', el).onclick = close;
      $('[data-edit]', el).onclick = () => { close(); customerForm(c, () => openCustomer(id)); };
      $('[data-sched]', el).onclick = () => jobForm({ customer_id: c.id, title: c.project_type }, reopen);
      $('[data-inv]', el).onclick = () => invoiceForm({ customer_id: c.id }, reopen);
      $('[data-stage]', el).onchange = async (e) => {
        try { await api('PATCH', `/api/customers/${id}`, { stage: e.target.value }); toast(`Moved to ${stageLabel(e.target.value)}`); refresh(); reopen(); } catch (err) { toast(err.message, true); }
      };
      $('[data-assign]', el).onchange = async (e) => {
        try { await api('PATCH', `/api/customers/${id}`, { assigned_to: e.target.value }); toast('Assignment updated'); refresh(); } catch (err) { toast(err.message, true); }
      };
      $('[data-note]', el).onsubmit = async (e) => {
        e.preventDefault();
        const body = e.target.body.value.trim();
        if (!body) return;
        try { await api('POST', `/api/customers/${id}/notes`, { body }); reopen(); } catch (err) { toast(err.message, true); }
      };
      const del = $('[data-del]', el);
      if (del) del.onclick = async () => {
        if (!(await confirmBox(`Delete ${c.name}? This also deletes their jobs, invoices and notes.`, 'Delete customer'))) return;
        try { await api('DELETE', `/api/customers/${id}`); close(); toast('Customer deleted'); refresh(); } catch (err) { toast(err.message, true); }
      };
    },
  });
  return overlay;
}

/* ------------------------------------------------------------------ schedule */

let weekStart = null; let scheduleMine = false;
VIEWS.schedule = async (view) => {
  if (!weekStart) weekStart = startOfWeek(todayISO());
  const end = addDays(weekStart, 6);
  const { jobs } = await api('GET', `/api/jobs?from=${weekStart}&to=${end}${scheduleMine ? '&mine=1' : ''}`);
  const today = todayISO();
  const days = [...Array(7)].map((_, i) => addDays(weekStart, i));
  view.innerHTML = `
    <div class="page-head">
      <h1>Schedule</h1>
      <div class="actions">
        <div class="week-nav"><button class="btn sm" data-prev aria-label="Previous week">‹</button><b>${fmtDate(weekStart, { month: 'short', day: 'numeric' })} – ${fmtDate(end, { month: 'short', day: 'numeric', year: 'numeric' })}</b><button class="btn sm" data-next aria-label="Next week">›</button><button class="btn sm" data-today>Today</button></div>
        <div class="tabs"><button data-f="all" class="${scheduleMine ? '' : 'on'}">All crews</button><button data-f="mine" class="${scheduleMine ? 'on' : ''}">My jobs</button></div>
        <button class="btn primary" data-new-job>+ Schedule job</button>
      </div>
    </div>
    <div class="week">${days.map((d) => {
      const dj = jobs.filter((j) => j.date === d);
      return `<div class="day ${d === today ? 'today' : ''}">
        <div class="day-head"><div><b>${fmtDate(d, { weekday: 'short' })}</b> <span class="date">${parseISO(d).getDate()}</span></div><button data-add="${d}" aria-label="Add job on ${fmtDay(d)}">+</button></div>
        <div class="day-body">${dj.map((j) => `
          <div class="job ${j.status}" data-job="${j.id}">
            <span class="t">${fmtTime(j.start_time)}</span> · ${j.duration_hours}h
            <b>${esc(j.customer_name)}</b>
            <div>${esc(j.title)}</div>
            <div class="muted">${esc(j.customer_address || '')}</div>
            <div class="muted">👷 ${esc(j.assigned_name || 'Unassigned')}</div>
          </div>`).join('')}</div>
      </div>`;
    }).join('')}</div>`;
  bindCommon(view);
  $('[data-prev]', view).onclick = () => { weekStart = addDays(weekStart, -7); refresh(); };
  $('[data-next]', view).onclick = () => { weekStart = addDays(weekStart, 7); refresh(); };
  $('[data-today]', view).onclick = () => { weekStart = startOfWeek(todayISO()); refresh(); };
  $$('[data-f]', view).forEach((b) => { b.onclick = () => { scheduleMine = b.dataset.f === 'mine'; refresh(); }; });
  $$('[data-add]', view).forEach((b) => { b.onclick = () => jobForm({ date: b.dataset.add }); });
};

async function jobForm(preset = {}, onSaved) {
  const editing = !!preset.id;
  let customers = [];
  if (!preset.customer_id || !editing) {
    try { customers = (await api('GET', '/api/customers')).customers.filter((c) => c.stage !== 'lost'); } catch (e) { return toast(e.message, true); }
  }
  if (!editing && !preset.customer_id && !customers.length) {
    toast('Add a customer first, then schedule their job.', true);
    return customerForm();
  }
  const v = { date: todayISO(), start_time: '08:00', duration_hours: 2, status: 'scheduled', assigned_to: state.me.id, ...preset };
  const fixedCustomer = editing || (preset.customer_id && !customers.length);
  openModal({
    title: editing ? 'Edit job' : 'Schedule a job',
    body: `<form novalidate>
      <div class="field"><label>Customer *</label>${fixedCustomer && editing
        ? `<input value="${esc(v.customer_name || '')}" disabled>`
        : `<select name="customer_id">${customers.map((c) => `<option value="${c.id}" data-type="${esc(c.project_type)}" ${c.id === Number(v.customer_id) ? 'selected' : ''}>${esc(c.name)}${c.address ? ` — ${esc(c.address)}` : ''}</option>`).join('')}</select>`}</div>
      <div class="field"><label>Job title *</label><input name="title" list="dl-jobtypes" value="${esc(v.title || '')}" placeholder="e.g. Weekly mow, Patio install day 1"></div>
      <div class="grid3">
        <div class="field"><label>Date *</label><input name="date" type="date" value="${esc(v.date)}"></div>
        <div class="field"><label>Start time</label><input name="start_time" type="time" value="${esc(v.start_time)}"></div>
        <div class="field"><label>Hours</label><input name="duration_hours" type="number" min="0.25" max="24" step="0.25" value="${v.duration_hours}"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Crew / assigned to</label><select name="assigned_to">${userOptions(v.assigned_to)}</select></div>
        ${editing ? `<div class="field"><label>Status</label><select name="status">${['scheduled', 'completed', 'canceled'].map((s) => `<option ${s === v.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>` : ''}
      </div>
      <div class="field"><label>Job notes</label><textarea name="notes" placeholder="Materials, equipment, what to bring…">${esc(v.notes || '')}</textarea></div>
      <datalist id="dl-jobtypes">${PROJECT_TYPES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
    </form>`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>${editing ? 'Save job' : 'Add to schedule'}</button>`,
    onMount(el, close) {
      const form = $('form', el);
      $('[data-cancel]', el).onclick = close;
      const sel = $('select[name=customer_id]', form);
      const title = $('input[name=title]', form);
      if (sel && !title.value) title.value = sel.selectedOptions[0]?.dataset.type || '';
      if (sel) sel.onchange = () => { if (!title.dataset.touched) title.value = sel.selectedOptions[0]?.dataset.type || ''; };
      title.oninput = () => { title.dataset.touched = '1'; };
      $('[data-save]', el).onclick = async () => {
        const body = formData(form);
        if (!sel && !editing) body.customer_id = v.customer_id;
        try {
          await submitting($('[data-save]', el), () => (editing ? api('PATCH', `/api/jobs/${v.id}`, body) : api('POST', '/api/jobs', body)));
          close();
          toast(editing ? 'Job updated' : 'Job added to the schedule');
          refresh();
          if (onSaved) onSaved();
        } catch (e) { showError(form, e.message); }
      };
    },
  });
}

async function openJob(id) {
  let j;
  try {
    j = (await api('GET', `/api/jobs/${id}`)).job;
  } catch (e) { return toast(e.message, true); }
  const addr = fullAddress(j.customer_address, j.customer_city, j.customer_zip);
  openModal({
    title: esc(j.title),
    body: `
      <div class="quick">
        ${j.customer_phone ? `<a class="btn sm" href="${telHref(j.customer_phone)}">📞 Call</a><a class="btn sm" href="${smsHref(j.customer_phone)}">💬 Text</a>` : ''}
        ${addr ? `<a class="btn sm" href="${mapsHref({ address: j.customer_address, city: j.customer_city, zip: j.customer_zip })}" target="_blank" rel="noopener">📍 Directions</a>` : ''}
      </div>
      <div class="detail-grid">
        <div><div class="k">When</div><div class="v">${fmtDay(j.date)} · ${fmtTime(j.start_time)} (${j.duration_hours}h)</div></div>
        <div><div class="k">Status</div><div class="v"><span class="pill ${j.status}">${j.status}</span></div></div>
        <div><div class="k">Customer</div><div class="v"><a href="#" data-cust>${esc(j.customer_name)}</a></div></div>
        <div><div class="k">Phone</div><div class="v">${esc(j.customer_phone) || '—'}</div></div>
        <div class="full"><div class="k">Address</div><div class="v">${esc(addr) || '—'}</div></div>
        <div><div class="k">Gate / access code</div><div class="v">${esc(j.customer_gate_code) || '—'}</div></div>
        <div><div class="k">Crew</div><div class="v">${esc(j.assigned_name || 'Unassigned')}</div></div>
        <div class="full"><div class="k">Project</div><div class="v">${esc(j.project_type || '')}<div style="white-space:pre-wrap" class="muted">${esc(j.project_description)}</div></div></div>
        ${j.notes ? `<div class="full"><div class="k">Job notes</div><div class="v" style="white-space:pre-wrap">${esc(j.notes)}</div></div>` : ''}
      </div>`,
    foot: `<button class="btn danger left" data-del>Delete</button>
      <button class="btn" data-edit>Edit</button>
      <button class="btn" data-inv>Create invoice</button>
      ${j.status === 'scheduled' ? '<button class="btn primary" data-done>✓ Mark complete</button>' : ''}`,
    onMount(el, close) {
      $('[data-cust]', el).onclick = (e) => { e.preventDefault(); close(); openCustomer(j.customer_id); };
      $('[data-edit]', el).onclick = () => { close(); jobForm(j); };
      $('[data-inv]', el).onclick = () => { close(); invoiceForm({ customer_id: j.customer_id, job_id: j.id, fromJob: j }); };
      const done = $('[data-done]', el);
      if (done) done.onclick = async () => {
        try {
          await api('PATCH', `/api/jobs/${j.id}`, { status: 'completed' });
          close(); toast('Job marked complete'); refresh();
          if (await confirmBox(`Nice work! Create an invoice for ${j.customer_name} now?`, 'Create invoice', false)) {
            invoiceForm({ customer_id: j.customer_id, job_id: j.id, fromJob: j });
          }
        } catch (e) { toast(e.message, true); }
      };
      $('[data-del]', el).onclick = async () => {
        if (!(await confirmBox('Delete this job from the schedule?', 'Delete job'))) return;
        try { await api('DELETE', `/api/jobs/${j.id}`); close(); toast('Job deleted'); refresh(); } catch (e) { toast(e.message, true); }
      };
    },
  });
}

/* ------------------------------------------------------------------ invoices */

function invoicePill(i) {
  if (i.overdue) return '<span class="pill overdue">Overdue</span>';
  return `<span class="pill ${i.status}">${i.status[0].toUpperCase() + i.status.slice(1)}</span>`;
}

let invoiceFilter = 'all';
VIEWS.invoices = async (view) => {
  const { invoices } = await api('GET', '/api/invoices');
  const filters = { all: () => true, draft: (i) => i.status === 'draft', sent: (i) => i.status === 'sent' && !i.overdue, overdue: (i) => i.overdue, paid: (i) => i.status === 'paid' };
  const list = invoices.filter(filters[invoiceFilter]);
  const owed = invoices.filter((i) => i.status === 'sent').reduce((s, i) => s + i.total, 0);
  const overdue = invoices.filter((i) => i.overdue).reduce((s, i) => s + i.total, 0);
  const drafts = invoices.filter((i) => i.status === 'draft').length;
  view.innerHTML = `
    <div class="page-head"><h1>Invoices</h1><div class="actions"><button class="btn primary" data-new-invoice>+ New invoice</button></div></div>
    <div class="stats" style="grid-template-columns:repeat(3,1fr)">
      <div class="card stat"><div class="k">Waiting on payment</div><div class="v">${money(owed)}</div></div>
      <div class="card stat"><div class="k">Overdue</div><div class="v" style="${overdue ? 'color:var(--danger)' : ''}">${money(overdue)}</div></div>
      <div class="card stat"><div class="k">Drafts to send</div><div class="v">${drafts}</div></div>
    </div>
    ${state.emailConfigured ? '' : `<div class="card card-body small" style="margin-bottom:12px;background:var(--warn-bg);border-color:#f0d9a8">
      Email delivery isn't set up on the server yet, so "Send" opens your own email app with the invoice link filled in. To send straight from the CRM, set the SMTP settings described in the README.</div>`}
    <div class="toolbar"><div class="tabs">${Object.keys(filters).map((f) => `<button data-f="${f}" class="${f === invoiceFilter ? 'on' : ''}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div></div>
    <div class="card table-wrap">
      ${list.length ? `<table class="data"><thead><tr><th>Invoice</th><th>Customer</th><th class="hide-sm">Date</th><th class="hide-sm">Due</th><th class="num">Total</th><th>Status</th></tr></thead><tbody>
        ${list.map((i) => `<tr class="click" data-invoice="${i.id}"><td><b>${esc(i.number)}</b></td><td>${esc(i.customer_name)}</td>
          <td class="hide-sm">${fmtDate(i.issue_date)}</td><td class="hide-sm">${fmtDate(i.due_date)}</td><td class="num"><b>${money(i.total)}</b></td><td>${invoicePill(i)}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No invoices here.</div>'}
    </div>`;
  bindCommon(view);
  $$('[data-f]', view).forEach((b) => { b.onclick = () => { invoiceFilter = b.dataset.f; refresh(); }; });
};

async function invoiceForm(preset = {}, onSaved) {
  const editing = preset.id ? preset : null;
  let customers;
  try { customers = (await api('GET', '/api/customers')).customers; } catch (e) { return toast(e.message, true); }
  if (!customers.length) { toast('Add a customer before creating an invoice.', true); return customerForm(); }
  const s = state.settings;
  const issue = editing ? editing.issue_date : todayISO();
  const due = editing ? editing.due_date : addDays(issue, Number(s.invoice_terms_days) || 14);
  let items = editing ? editing.items.map((i) => ({ ...i })) : [];
  if (!items.length && preset.fromJob) items.push({ description: `${preset.fromJob.title} — ${fmtDate(preset.fromJob.date)}`, quantity: 1, unit_price: '' });
  if (!items.length) {
    const cust = customers.find((c) => c.id === Number(preset.customer_id));
    items.push({ description: cust?.project_type || '', quantity: 1, unit_price: cust?.estimated_value || '' });
  }
  const custId = editing ? editing.customer_id : Number(preset.customer_id) || customers[0].id;

  openModal({
    title: editing ? `Edit invoice ${esc(editing.number)}` : 'New invoice',
    wide: true,
    body: `<form novalidate>
      <div class="grid2">
        <div class="field"><label>Customer *</label><select name="customer_id" ${editing ? 'disabled' : ''}>${customers.map((c) => `<option value="${c.id}" ${c.id === custId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>For job (optional)</label><select name="job_id"><option value="">—</option></select></div>
      </div>
      <div class="grid3">
        <div class="field"><label>Invoice date</label><input name="issue_date" type="date" value="${issue}"></div>
        <div class="field"><label>Due date</label><input name="due_date" type="date" value="${due}"></div>
        <div class="field"><label>Sales tax %</label><input name="tax_rate" type="number" min="0" max="100" step="0.001" value="${editing ? editing.tax_rate : Number(s.default_tax_rate) || 0}"></div>
      </div>
      <div class="form-section">Line items</div>
      <table class="items"><thead><tr><th style="width:55%">Description</th><th>Qty</th><th>Rate ($)</th><th style="text-align:right">Amount</th><th></th></tr></thead><tbody></tbody></table>
      <div class="presets"><button type="button" class="btn sm" data-add-line>+ Add line</button>
        ${SERVICE_PRESETS.map(([d, p], i) => `<button type="button" class="btn sm ghost" data-preset="${i}">+ ${esc(d)}</button>`).join('')}</div>
      <div class="totals"><div><span>Subtotal</span><span data-sub></span></div><div><span>Tax</span><span data-tax></span></div><div class="grand"><span>Total</span><span data-total></span></div></div>
      <div class="field" style="margin-top:14px"><label>Notes to customer</label><textarea name="notes" placeholder="Thanks for your business! Warranty info, next service date…">${esc(editing ? editing.notes : '')}</textarea></div>
    </form>`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn" data-save>${editing ? 'Save changes' : 'Save draft'}</button>${editing ? '' : '<button class="btn primary" data-save-send>Save & send</button>'}`,
    onMount(el, close) {
      const form = $('form', el);
      const tbody = $('tbody', el);
      const custSel = $('select[name=customer_id]', form);
      const jobSel = $('select[name=job_id]', form);

      const loadJobs = async () => {
        try {
          const { jobs } = await api('GET', `/api/customers/${custSel.value}`);
          const selected = editing ? editing.job_id : preset.job_id;
          jobSel.innerHTML = '<option value="">—</option>' + jobs.map((j) => `<option value="${j.id}" ${j.id === Number(selected) ? 'selected' : ''}>${esc(j.title)} · ${fmtDate(j.date)}</option>`).join('');
        } catch { /* optional */ }
      };
      loadJobs();
      custSel.onchange = loadJobs;

      const renderItems = () => {
        tbody.innerHTML = items.map((it, i) => `<tr>
          <td><input data-i="${i}" data-k="description" value="${esc(it.description)}" placeholder="Service or material" aria-label="Description"></td>
          <td><input data-i="${i}" data-k="quantity" type="number" min="0" step="any" value="${it.quantity}" aria-label="Quantity"></td>
          <td><input data-i="${i}" data-k="unit_price" type="number" min="0" step="0.01" value="${it.unit_price}" aria-label="Rate"></td>
          <td class="amt" data-amt="${i}"></td>
          <td><button type="button" class="x" data-rm="${i}" aria-label="Remove line">&times;</button></td></tr>`).join('');
        $$('input', tbody).forEach((inp) => { inp.oninput = () => { items[inp.dataset.i][inp.dataset.k] = inp.value; totals(); }; });
        $$('[data-rm]', tbody).forEach((b) => { b.onclick = () => { items.splice(Number(b.dataset.rm), 1); if (!items.length) items.push({ description: '', quantity: 1, unit_price: '' }); renderItems(); }; });
        totals();
      };
      const totals = () => {
        let sub = 0;
        items.forEach((it, i) => {
          const amt = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
          sub += amt;
          const cell = $(`[data-amt="${i}"]`, tbody); if (cell) cell.textContent = money(amt);
        });
        const tax = Math.round(sub * (Number(form.tax_rate.value) || 0)) / 100;
        $('[data-sub]', el).textContent = money(sub);
        $('[data-tax]', el).textContent = money(tax);
        $('[data-total]', el).textContent = money(sub + tax);
      };
      form.tax_rate.oninput = totals;
      $('[data-add-line]', el).onclick = () => { items.push({ description: '', quantity: 1, unit_price: '' }); renderItems(); $$('input[data-k=description]', tbody).pop().focus(); };
      $$('[data-preset]', el).forEach((b) => {
        b.onclick = () => {
          const [d, p] = SERVICE_PRESETS[Number(b.dataset.preset)];
          const blank = items.findIndex((it) => !it.description && !it.unit_price);
          if (blank >= 0) items[blank] = { description: d, quantity: 1, unit_price: p }; else items.push({ description: d, quantity: 1, unit_price: p });
          renderItems();
        };
      });
      renderItems();
      $('[data-cancel]', el).onclick = close;

      const save = async (send, btn) => {
        const body = formData(form);
        body.customer_id = custSel.value;
        body.items = items.filter((it) => String(it.description).trim());
        try {
          const { invoice } = await submitting(btn, () => (editing ? api('PATCH', `/api/invoices/${editing.id}`, body) : api('POST', '/api/invoices', body)));
          close();
          toast(editing ? 'Invoice updated' : `Invoice ${invoice.number} created`);
          refresh();
          if (onSaved) await onSaved();
          if (send) sendInvoice(invoice.id); else if (!editing) openInvoice(invoice.id);
        } catch (e) { showError(form, e.message); }
      };
      $('[data-save]', el).onclick = (e) => save(false, e.currentTarget);
      const ss = $('[data-save-send]', el);
      if (ss) ss.onclick = (e) => save(true, e.currentTarget);
    },
  });
}

async function openInvoice(id) {
  let inv;
  try { inv = (await api('GET', `/api/invoices/${id}`)).invoice; } catch (e) { return toast(e.message, true); }
  openModal({
    title: `Invoice ${esc(inv.number)} ${invoicePill(inv)}`,
    wide: true,
    body: `
      <div class="quick">
        <a class="btn sm" href="${esc(inv.public_url)}" target="_blank" rel="noopener">🖨️ Open / print / PDF</a>
        <button class="btn sm" data-copy>🔗 Copy customer link</button>
        ${inv.sent_at ? `<span class="small muted" style="align-self:center">Last sent ${fmtStamp(inv.sent_at)}</span>` : ''}
        ${inv.paid_at ? `<span class="small muted" style="align-self:center">Paid ${fmtStamp(inv.paid_at)}</span>` : ''}
      </div>
      <iframe src="${esc(inv.public_url)}" title="Invoice preview" style="width:100%;height:560px;border:1px solid var(--border);border-radius:10px;background:#fff"></iframe>`,
    foot: `
      ${isAdmin() ? '<button class="btn danger left" data-del>Delete</button>' : '<span class="left"></span>'}
      ${inv.status !== 'void' && inv.status !== 'paid' ? '<button class="btn" data-void>Void</button>' : ''}
      ${inv.status !== 'paid' ? '<button class="btn" data-edit>Edit</button>' : '<button class="btn" data-unpay>Mark unpaid</button>'}
      ${inv.status !== 'paid' && inv.status !== 'void' ? '<button class="btn" data-paid>✓ Mark paid</button><button class="btn primary" data-send>✉️ Send to customer</button>' : ''}
      ${inv.status === 'void' ? '<button class="btn" data-unvoid>Restore as draft</button>' : ''}`,
    onMount(el, close) {
      const setStatus = async (status, msg) => {
        try { await api('PATCH', `/api/invoices/${id}`, { status }); close(); toast(msg); refresh(); openInvoice(id); } catch (e) { toast(e.message, true); }
      };
      const on = (sel, fn) => { const b = $(sel, el); if (b) b.onclick = fn; };
      on('[data-copy]', async () => {
        try { await navigator.clipboard.writeText(inv.public_url); toast('Link copied — paste it in a text or email'); } catch { prompt('Copy this link:', inv.public_url); }
      });
      on('[data-edit]', () => { close(); invoiceForm(inv, null); });
      on('[data-send]', () => { close(); sendInvoice(id); });
      on('[data-paid]', () => setStatus('paid', 'Marked as paid 💰'));
      on('[data-unpay]', () => setStatus('sent', 'Marked unpaid'));
      on('[data-unvoid]', () => setStatus('draft', 'Restored as draft'));
      on('[data-void]', async () => { if (await confirmBox('Void this invoice? The customer will see it as void.', 'Void invoice')) setStatus('void', 'Invoice voided'); });
      on('[data-del]', async () => {
        if (!(await confirmBox(`Permanently delete invoice ${inv.number}?`, 'Delete invoice'))) return;
        try { await api('DELETE', `/api/invoices/${id}`); close(); toast('Invoice deleted'); refresh(); } catch (e) { toast(e.message, true); }
      });
    },
  });
}

async function sendInvoice(id) {
  let inv;
  try { inv = (await api('GET', `/api/invoices/${id}`)).invoice; } catch (e) { return toast(e.message, true); }
  const s = state.settings;
  const defaultMsg = `Hi ${inv.customer_name},\n\nThank you for choosing ${s.company_name}! Your invoice ${inv.number} for ${money(inv.total)} is due ${fmtDate(inv.due_date)}.\n\nView your invoice online: ${inv.public_url}\n\nThanks,\n${state.me.name}\n${s.company_name}`;
  openModal({
    title: `Send invoice ${esc(inv.number)}`,
    body: `<form novalidate>
      ${state.emailConfigured ? '' : '<div class="small" style="background:var(--warn-bg);padding:10px 12px;border-radius:8px;margin-bottom:12px">Your email app will open with this message ready to send. You can also copy the link and text it.</div>'}
      <div class="field"><label>Customer email</label><input name="to" type="email" value="${esc(inv.customer_email)}" placeholder="customer@example.com"></div>
      <div class="field"><label>Message</label><textarea name="message" style="min-height:200px">${esc(defaultMsg)}</textarea></div>
      <div class="small muted">Total: <b>${money(inv.total)}</b> · Due ${fmtDate(inv.due_date)}</div>
    </form>`,
    foot: `${inv.customer_phone ? `<a class="btn left" data-sms href="${smsHref(inv.customer_phone)}?&body=${encodeURIComponent(`Hi ${inv.customer_name}, here's your ${s.company_name} invoice for ${money(inv.total)}: ${inv.public_url}`)}">💬 Text link instead</a>` : ''}
      <button class="btn" data-cancel>Cancel</button><button class="btn primary" data-go>${state.emailConfigured ? 'Send email' : 'Open email app'}</button>`,
    onMount(el, close) {
      const form = $('form', el);
      $('[data-cancel]', el).onclick = close;
      const sms = $('[data-sms]', el);
      if (sms) sms.addEventListener('click', async () => {
        try { await api('POST', `/api/invoices/${id}/send`, { channel: 'text' }); toast('Marked as sent — finish in your messages app'); } catch (err) { toast(err.message, true); }
        close(); refresh();
      });
      $('[data-go]', el).onclick = async (e) => {
        const body = formData(form);
        try {
          const r = await submitting(e.currentTarget, () => api('POST', `/api/invoices/${id}/send`, body));
          close();
          if (r.emailed) toast(`Invoice emailed to ${r.to}`);
          else {
            window.location.href = `mailto:${encodeURIComponent(r.to)}?subject=${encodeURIComponent(r.subject)}&body=${encodeURIComponent(r.message)}`;
            toast('Marked as sent — finish sending in your email app');
          }
          refresh();
        } catch (err) { showError(form, err.message); }
      };
    },
  });
}

/* ------------------------------------------------------------------ team (admin) */

VIEWS.team = async (view) => {
  await loadUsers();
  view.innerHTML = `
    <div class="page-head"><div><h1>Team</h1><div class="muted small">Add employees, give admin access, reset passwords and turn off accounts for people who leave.</div></div>
      <div class="actions"><button class="btn primary" data-add>+ Add team member</button></div></div>
    <div class="card table-wrap"><table class="data"><thead><tr><th>Name</th><th class="hide-sm">Email</th><th class="hide-sm">Phone</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
      ${state.users.map((u) => `<tr>
        <td><b>${esc(u.name)}</b>${u.id === state.me.id ? ' <span class="small muted">(you)</span>' : ''}</td>
        <td class="hide-sm">${esc(u.email)}</td><td class="hide-sm">${esc(u.phone)}</td>
        <td><span class="pill role-${u.role}">${u.role === 'admin' ? 'Admin' : 'Employee'}</span></td>
        <td>${u.active ? 'Active' : '<span class="pill void">Deactivated</span>'}</td>
        <td style="text-align:right;white-space:nowrap">
          ${u.id !== state.me.id ? `<button class="btn sm" data-role="${u.id}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>` : ''}
          <button class="btn sm" data-edit="${u.id}">Edit</button>
        </td></tr>`).join('')}
    </tbody></table></div>
    <p class="small muted">Admins can manage the team, change company settings and delete customers or invoices. Employees can add and update customers, jobs and invoices.</p>`;
  $('[data-add]', view).onclick = () => userForm();
  $$('[data-edit]', view).forEach((b) => { b.onclick = () => userForm(state.users.find((u) => u.id === Number(b.dataset.edit))); });
  $$('[data-role]', view).forEach((b) => {
    b.onclick = async () => {
      const u = state.users.find((x) => x.id === Number(b.dataset.role));
      const role = u.role === 'admin' ? 'employee' : 'admin';
      if (!(await confirmBox(role === 'admin' ? `Give ${u.name} full admin access?` : `Remove admin access from ${u.name}?`, role === 'admin' ? 'Make admin' : 'Remove admin', role !== 'admin'))) return;
      try { await api('PATCH', `/api/users/${u.id}`, { role }); toast(`${u.name} is now ${role === 'admin' ? 'an admin' : 'an employee'}`); refresh(); } catch (e) { toast(e.message, true); }
    };
  });
};

function userForm(u = null) {
  const self = u && u.id === state.me.id;
  openModal({
    title: u ? `Edit ${esc(u.name)}` : 'Add team member',
    body: `<form novalidate>
      <div class="grid2">
        <div class="field"><label>Name *</label><input name="name" value="${esc(u?.name)}"></div>
        <div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(u?.phone)}"></div>
        <div class="field span2"><label>Email (used to sign in) *</label><input name="email" type="email" value="${esc(u?.email)}"></div>
        <div class="field"><label>${u ? 'Reset password (leave blank to keep)' : 'Temporary password * (8+ chars)'}</label><input name="password" type="text" autocomplete="off"></div>
        <div class="field"><label>Role</label><select name="role" ${self ? 'disabled' : ''}>
          <option value="employee" ${u?.role !== 'admin' ? 'selected' : ''}>Employee</option><option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>Admin</option></select></div>
      </div>
      ${u ? '' : '<p class="small muted">Share the email and temporary password with them. They can change it under Settings after signing in.</p>'}
    </form>`,
    foot: `${u && !self ? `<button class="btn ${u.active ? 'danger' : ''} left" data-toggle>${u.active ? 'Deactivate account' : 'Reactivate account'}</button>` : ''}
      <button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>${u ? 'Save' : 'Add member'}</button>`,
    onMount(el, close) {
      const form = $('form', el);
      $('[data-cancel]', el).onclick = close;
      $('[data-save]', el).onclick = async (e) => {
        const body = formData(form);
        if (self) delete body.role;
        try {
          await submitting(e.currentTarget, () => (u ? api('PATCH', `/api/users/${u.id}`, body) : api('POST', '/api/users', body)));
          close(); toast(u ? 'Saved' : `${body.name} added to the team`);
          await loadUsers();
          if (self) { state.me = (await api('GET', '/api/me')).user; renderShell(); route(); } else refresh();
        } catch (err) { showError(form, err.message); }
      };
      const t = $('[data-toggle]', el);
      if (t) t.onclick = async () => {
        if (u.active && !(await confirmBox(`Deactivate ${u.name}? They will be signed out and can't log in. Their history stays.`, 'Deactivate'))) return;
        try { await api('PATCH', `/api/users/${u.id}`, { active: !u.active }); close(); toast(u.active ? 'Account deactivated' : 'Account reactivated'); refresh(); } catch (err) { toast(err.message, true); }
      };
    },
  });
}

/* ------------------------------------------------------------------ settings */

VIEWS.settings = async (view) => {
  const s = state.settings;
  const ro = isAdmin() ? '' : 'disabled';
  view.innerHTML = `
    <div class="page-head"><h1>Settings</h1></div>
    <div class="dash-grid">
      <form class="card" data-company novalidate>
        <div class="card-head"><h2>Company & invoices</h2>${isAdmin() ? '' : '<span class="small muted">Admins only</span>'}</div>
        <div class="card-body">
          <div class="field"><label>Company name</label><input name="company_name" value="${esc(s.company_name)}" ${ro}></div>
          <div class="grid2">
            <div class="field"><label>Phone</label><input name="company_phone" value="${esc(s.company_phone)}" ${ro}></div>
            <div class="field"><label>Email (customers reply here)</label><input name="company_email" type="email" value="${esc(s.company_email)}" ${ro}></div>
          </div>
          <div class="field"><label>Mailing address</label><textarea name="company_address" style="min-height:60px" ${ro}>${esc(s.company_address)}</textarea></div>
          <div class="grid2">
            <div class="field"><label>Default sales tax %</label><input name="default_tax_rate" type="number" min="0" max="100" step="0.001" value="${esc(s.default_tax_rate)}" ${ro}></div>
            <div class="field"><label>Payment due (days)</label><input name="invoice_terms_days" type="number" min="0" max="365" value="${esc(s.invoice_terms_days)}" ${ro}></div>
          </div>
          <div class="field"><label>How customers pay (shown on every invoice)</label><textarea name="payment_instructions" ${ro}>${esc(s.payment_instructions)}</textarea></div>
          <div class="small muted" style="margin-bottom:12px">Invoice email: <b>${state.emailConfigured ? 'Connected — invoices are emailed directly' : 'Not connected — invoices open in your email app'}</b></div>
          ${isAdmin() ? '<button class="btn primary">Save company settings</button>' : ''}
        </div>
      </form>
      <form class="card" data-pass novalidate style="align-self:start">
        <div class="card-head"><h2>My password</h2></div>
        <div class="card-body">
          <div class="field"><label>Current password</label><input name="current" type="password" autocomplete="current-password"></div>
          <div class="field"><label>New password (8+ characters)</label><input name="password" type="password" autocomplete="new-password"></div>
          <button class="btn primary">Change password</button>
        </div>
      </form>
    </div>`;
  const company = $('[data-company]', view);
  company.onsubmit = async (e) => {
    e.preventDefault();
    try {
      state.settings = (await submitting($('button', company), () => api('PUT', '/api/settings', formData(company)))).settings;
      toast('Settings saved');
    } catch (err) { showError($('.card-body', company), err.message); }
  };
  const pass = $('[data-pass]', view);
  pass.onsubmit = async (e) => {
    e.preventDefault();
    try { await submitting($('button', pass), () => api('PUT', '/api/me/password', formData(pass))); pass.reset(); toast('Password changed'); } catch (err) { showError($('.card-body', pass), err.message); }
  };
};

boot();
