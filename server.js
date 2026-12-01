'use strict';

const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SESSION_DAYS = 30;
const COOKIE = 'yb_session';

const STAGES = ['lead', 'contacted', 'estimate', 'scheduled', 'in_progress', 'completed', 'lost'];
const JOB_STATUSES = ['scheduled', 'completed', 'canceled'];

// ---------------------------------------------------------------- database

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'yardbros.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone         TEXT DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','employee')),
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS customers (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    name              TEXT NOT NULL,
    phone             TEXT DEFAULT '',
    email             TEXT DEFAULT '',
    address           TEXT DEFAULT '',
    city              TEXT DEFAULT '',
    zip               TEXT DEFAULT '',
    preferred_contact TEXT DEFAULT 'phone',
    source            TEXT DEFAULT '',
    project_type      TEXT DEFAULT '',
    description       TEXT DEFAULT '',
    property_size     TEXT DEFAULT '',
    estimated_value   REAL DEFAULT 0,
    gate_code         TEXT DEFAULT '',
    stage             TEXT NOT NULL DEFAULT 'lead',
    assigned_to       INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    title          TEXT NOT NULL,
    date           TEXT NOT NULL,
    start_time     TEXT DEFAULT '08:00',
    duration_hours REAL DEFAULT 2,
    assigned_to    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status         TEXT NOT NULL DEFAULT 'scheduled',
    notes          TEXT DEFAULT '',
    created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body        TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    number       TEXT NOT NULL UNIQUE,
    customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    job_id       INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    issue_date   TEXT NOT NULL,
    due_date     TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','paid','void')),
    tax_rate     REAL NOT NULL DEFAULT 0,
    notes        TEXT DEFAULT '',
    public_token TEXT NOT NULL UNIQUE,
    sent_at      TEXT,
    paid_at      TEXT,
    created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoice_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id  INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    quantity    REAL NOT NULL DEFAULT 1,
    unit_price  REAL NOT NULL DEFAULT 0,
    sort        INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
  );

  CREATE INDEX IF NOT EXISTS idx_jobs_date ON jobs(date);
  CREATE INDEX IF NOT EXISTS idx_customers_stage ON customers(stage);
`);

const q = (sql) => db.prepare(sql);
const plain = (row) => (row ? { ...row } : row);
const all = (sql, ...args) => q(sql).all(...args).map(plain);
const get = (sql, ...args) => plain(q(sql).get(...args));
const run = (sql, ...args) => q(sql).run(...args);

// ---------------------------------------------------------------- auth helpers

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, active: !!u.active, created_at: u.created_at };
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, userId, expires);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: SESSION_DAYS * 864e5,
    path: '/',
  });
}

function countAdmins() {
  return get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;
}

// Simple in-memory throttle for login attempts.
const attempts = new Map();
function throttled(key) {
  const now = Date.now();
  const rec = attempts.get(key) || { n: 0, t: now };
  if (now - rec.t > 15 * 60e3) { rec.n = 0; rec.t = now; }
  rec.n += 1;
  attempts.set(key, rec);
  return rec.n > 10;
}

// ---------------------------------------------------------------- validation

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);

const str = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const isTime = (v) => /^\d{2}:\d{2}$/.test(v || '');

function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }

function userIdOrNull(v) {
  if (v === '' || v == null) return null;
  const id = Number(v);
  if (!get('SELECT id FROM users WHERE id = ?', id)) throw bad('Assigned team member not found');
  return id;
}

const CUSTOMER_FIELDS = {
  name: (v) => { const s = str(v, 120); if (!s) throw bad('Customer name is required'); return s; },
  phone: (v) => str(v, 40),
  email: (v) => str(v, 160),
  address: (v) => str(v, 200),
  city: (v) => str(v, 80),
  zip: (v) => str(v, 20),
  preferred_contact: (v) => (['phone', 'text', 'email'].includes(v) ? v : 'phone'),
  source: (v) => str(v, 80),
  project_type: (v) => str(v, 80),
  description: (v) => str(v, 4000),
  property_size: (v) => str(v, 80),
  estimated_value: (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; },
  gate_code: (v) => str(v, 60),
  stage: (v) => { if (!STAGES.includes(v)) throw bad('Invalid pipeline stage'); return v; },
  assigned_to: userIdOrNull,
};

const JOB_FIELDS = {
  customer_id: (v) => { const id = Number(v); if (!get('SELECT id FROM customers WHERE id = ?', id)) throw bad('Customer not found'); return id; },
  title: (v) => { const s = str(v, 160); if (!s) throw bad('Job title is required'); return s; },
  date: (v) => { if (!isDate(v)) throw bad('A valid date is required'); return v; },
  start_time: (v) => { if (!isTime(v)) throw bad('A valid start time is required'); return v; },
  duration_hours: (v) => { const n = Number(v); if (!Number.isFinite(n) || n <= 0 || n > 24) throw bad('Duration must be between 0 and 24 hours'); return n; },
  assigned_to: userIdOrNull,
  status: (v) => { if (!JOB_STATUSES.includes(v)) throw bad('Invalid job status'); return v; },
  notes: (v) => str(v, 4000),
};

function pick(body, fields, { partial }) {
  const out = {};
  for (const [key, fn] of Object.entries(fields)) {
    if (body[key] === undefined) {
      if (!partial && (key === 'name' || key === 'title' || key === 'date' || key === 'customer_id')) out[key] = fn(undefined);
      continue;
    }
    out[key] = fn(body[key]);
  }
  return out;
}

// ---------------------------------------------------------------- app

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

// Resolve the logged-in user for every API request.
app.use('/api', (req, res, next) => {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    const row = get(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`, token, Date.now());
    if (row) { req.user = row; req.token = token; }
  }
  // Cross-site protection: state-changing requests must be JSON (forces a CORS preflight).
  if (!['GET', 'HEAD'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Requests must be JSON' });
  }
  next();
});

const wrap = (fn) => (req, res, next) => { try { fn(req, res, next); } catch (e) { next(e); } };
const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please sign in' }));
const requireAdmin = (req, res, next) =>
  req.user && req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only' });

// ---- setup & sessions

app.get('/api/setup-status', wrap((req, res) => {
  res.json({ needsSetup: get('SELECT COUNT(*) AS n FROM users').n === 0 });
}));

app.post('/api/setup', wrap((req, res) => {
  if (get('SELECT COUNT(*) AS n FROM users').n > 0) throw new HttpError(409, 'Setup has already been completed');
  const name = str(req.body.name, 120);
  const email = str(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');
  if (!name) throw bad('Name is required');
  if (!validEmail(email)) throw bad('A valid email is required');
  if (password.length < 8) throw bad('Password must be at least 8 characters');
  const r = run("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')", name, email, hashPassword(password));
  startSession(res, Number(r.lastInsertRowid));
  res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid)) });
}));

app.post('/api/login', wrap((req, res) => {
  const email = str(req.body.email, 160).toLowerCase();
  if (throttled(`${req.ip}|${email}`)) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  const user = get('SELECT * FROM users WHERE email = ?', email);
  if (!user || !verifyPassword(String(req.body.password || ''), user.password_hash)) throw new HttpError(401, 'Wrong email or password');
  if (!user.active) throw new HttpError(403, 'This account has been deactivated. Ask an admin.');
  attempts.delete(`${req.ip}|${email}`);
  startSession(res, user.id);
  res.json({ user: publicUser(user) });
}));

app.post('/api/logout', wrap((req, res) => {
  if (req.token) run('DELETE FROM sessions WHERE token = ?', req.token);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));

app.get('/api/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

app.put('/api/me/password', requireUser, wrap((req, res) => {
  if (!verifyPassword(String(req.body.current || ''), req.user.password_hash)) throw bad('Current password is incorrect');
  const next = String(req.body.password || '');
  if (next.length < 8) throw bad('New password must be at least 8 characters');
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), req.user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token != ?', req.user.id, req.token);
  res.json({ ok: true });
}));

// ---- team (users)

app.get('/api/users', requireUser, wrap((req, res) => {
  const rows = all('SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE');
  res.json({ users: rows.map(publicUser) });
}));

app.post('/api/users', requireAdmin, wrap((req, res) => {
  const name = str(req.body.name, 120);
  const email = str(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');
  const role = req.body.role === 'admin' ? 'admin' : 'employee';
  if (!name) throw bad('Name is required');
  if (!validEmail(email)) throw bad('A valid email is required');
  if (password.length < 8) throw bad('Temporary password must be at least 8 characters');
  if (get('SELECT id FROM users WHERE email = ?', email)) throw bad('Someone already uses that email');
  const r = run('INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    name, email, str(req.body.phone, 40), hashPassword(password), role);
  res.status(201).json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid)) });
}));

app.patch('/api/users/:id', requireAdmin, wrap((req, res) => {
  const target = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!target) throw new HttpError(404, 'Team member not found');
  const b = req.body;
  const updates = {};
  if (b.name !== undefined) { updates.name = str(b.name, 120); if (!updates.name) throw bad('Name is required'); }
  if (b.phone !== undefined) updates.phone = str(b.phone, 40);
  if (b.email !== undefined) {
    updates.email = str(b.email, 160).toLowerCase();
    if (!validEmail(updates.email)) throw bad('A valid email is required');
    const clash = get('SELECT id FROM users WHERE email = ? AND id != ?', updates.email, target.id);
    if (clash) throw bad('Someone already uses that email');
  }
  if (b.role !== undefined) {
    if (!['admin', 'employee'].includes(b.role)) throw bad('Invalid role');
    updates.role = b.role;
  }
  if (b.active !== undefined) updates.active = b.active ? 1 : 0;
  if (target.id === req.user.id && (updates.active === 0 || updates.role === 'employee')) {
    throw bad('You cannot deactivate or demote your own account. Ask another admin.');
  }

  const losingAdmin = target.role === 'admin' && target.active &&
    ((updates.role && updates.role !== 'admin') || updates.active === 0);
  if (losingAdmin && countAdmins() <= 1) throw bad('There must always be at least one active admin');

  const keys = Object.keys(updates);
  if (keys.length) {
    run(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => updates[k]), target.id);
  }
  if (b.password !== undefined && b.password !== '') {
    if (String(b.password).length < 8) throw bad('Password must be at least 8 characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(String(b.password)), target.id);
    if (target.id !== req.user.id) run('DELETE FROM sessions WHERE user_id = ?', target.id);
  }
  if (updates.active === 0) run('DELETE FROM sessions WHERE user_id = ?', target.id);
  res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', target.id)) });
}));

// ---- customers / pipeline

const CUSTOMER_SELECT = `
  SELECT c.*, u.name AS assigned_name,
    (SELECT MIN(j.date || ' ' || j.start_time) FROM jobs j
      WHERE j.customer_id = c.id AND j.status = 'scheduled' AND j.date >= date('now', 'localtime')) AS next_job
  FROM customers c LEFT JOIN users u ON u.id = c.assigned_to`;

app.get('/api/customers', requireUser, wrap((req, res) => {
  const term = str(req.query.q, 100);
  let rows;
  if (term) {
    const like = `%${term}%`;
    rows = all(`${CUSTOMER_SELECT} WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.address LIKE ? OR c.city LIKE ? OR c.project_type LIKE ?
      ORDER BY c.updated_at DESC`, like, like, like, like, like, like);
  } else {
    rows = all(`${CUSTOMER_SELECT} ORDER BY c.updated_at DESC`);
  }
  res.json({ customers: rows, stages: STAGES });
}));

app.get('/api/customers/:id', requireUser, wrap((req, res) => {
  const id = Number(req.params.id);
  const customer = get(`${CUSTOMER_SELECT} WHERE c.id = ?`, id);
  if (!customer) throw new HttpError(404, 'Customer not found');
  const jobs = all(`SELECT j.*, u.name AS assigned_name FROM jobs j LEFT JOIN users u ON u.id = j.assigned_to
    WHERE j.customer_id = ? ORDER BY j.date DESC, j.start_time DESC`, id);
  const notes = all(`SELECT n.*, u.name AS author FROM notes n LEFT JOIN users u ON u.id = n.user_id
    WHERE n.customer_id = ? ORDER BY n.created_at DESC, n.id DESC`, id);
  res.json({ customer, jobs, notes });
}));

app.post('/api/customers', requireUser, wrap((req, res) => {
  const data = pick(req.body, CUSTOMER_FIELDS, { partial: false });
  data.created_by = req.user.id;
  const keys = Object.keys(data);
  const r = run(`INSERT INTO customers (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => data[k]));
  res.status(201).json({ customer: get(`${CUSTOMER_SELECT} WHERE c.id = ?`, r.lastInsertRowid) });
}));

app.patch('/api/customers/:id', requireUser, wrap((req, res) => {
  const id = Number(req.params.id);
  const before = get('SELECT * FROM customers WHERE id = ?', id);
  if (!before) throw new HttpError(404, 'Customer not found');
  const data = pick(req.body, CUSTOMER_FIELDS, { partial: true });
  const keys = Object.keys(data);
  if (keys.length) {
    run(`UPDATE customers SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`,
      ...keys.map((k) => data[k]), id);
  }
  if (data.stage && data.stage !== before.stage) {
    run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', id, req.user.id,
      `Moved from ${labelStage(before.stage)} to ${labelStage(data.stage)}`);
  }
  res.json({ customer: get(`${CUSTOMER_SELECT} WHERE c.id = ?`, id) });
}));

app.delete('/api/customers/:id', requireAdmin, wrap((req, res) => {
  const r = run('DELETE FROM customers WHERE id = ?', Number(req.params.id));
  if (!r.changes) throw new HttpError(404, 'Customer not found');
  res.json({ ok: true });
}));

app.post('/api/customers/:id/notes', requireUser, wrap((req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM customers WHERE id = ?', id)) throw new HttpError(404, 'Customer not found');
  const body = str(req.body.body, 4000);
  if (!body) throw bad('Note cannot be empty');
  run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', id, req.user.id, body);
  run("UPDATE customers SET updated_at = datetime('now') WHERE id = ?", id);
  res.status(201).json({ ok: true });
}));

function labelStage(s) {
  return ({ lead: 'New Lead', contacted: 'Contacted', estimate: 'Estimate Sent', scheduled: 'Scheduled',
    in_progress: 'In Progress', completed: 'Completed', lost: 'Lost' })[s] || s;
}

// ---- schedule (jobs)

const JOB_SELECT = `
  SELECT j.*, u.name AS assigned_name, c.name AS customer_name, c.phone AS customer_phone,
         c.email AS customer_email, c.address AS customer_address, c.city AS customer_city,
         c.zip AS customer_zip, c.gate_code AS customer_gate_code, c.project_type, c.description AS project_description,
         c.stage AS customer_stage
  FROM jobs j JOIN customers c ON c.id = j.customer_id LEFT JOIN users u ON u.id = j.assigned_to`;

app.get('/api/jobs', requireUser, wrap((req, res) => {
  const from = isDate(req.query.from) ? req.query.from : '0000-01-01';
  const to = isDate(req.query.to) ? req.query.to : '9999-12-31';
  const params = [from, to];
  let extra = '';
  if (req.query.mine === '1') { extra = ' AND j.assigned_to = ?'; params.push(req.user.id); }
  res.json({ jobs: all(`${JOB_SELECT} WHERE j.date BETWEEN ? AND ?${extra} ORDER BY j.date, j.start_time`, ...params) });
}));

const EARLY_STAGES = ['lead', 'contacted', 'estimate'];

app.get('/api/jobs/:id', requireUser, wrap((req, res) => {
  const job = get(`${JOB_SELECT} WHERE j.id = ?`, Number(req.params.id));
  if (!job) throw new HttpError(404, 'Job not found');
  res.json({ job });
}));

app.post('/api/jobs', requireUser, wrap((req, res) => {
  const data = pick(req.body, JOB_FIELDS, { partial: false });
  data.start_time = data.start_time || '08:00';
  data.created_by = req.user.id;
  const keys = Object.keys(data);
  const r = run(`INSERT INTO jobs (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => data[k]));
  // Scheduling work moves the customer forward in the pipeline.
  const c = get('SELECT stage FROM customers WHERE id = ?', data.customer_id);
  if (EARLY_STAGES.includes(c.stage)) {
    run("UPDATE customers SET stage = 'scheduled', updated_at = datetime('now') WHERE id = ?", data.customer_id);
    run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', data.customer_id, req.user.id,
      `Moved from ${labelStage(c.stage)} to Scheduled`);
  }
  run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', data.customer_id, req.user.id,
    `Scheduled "${data.title}" for ${data.date} at ${data.start_time}`);
  res.status(201).json({ job: get(`${JOB_SELECT} WHERE j.id = ?`, r.lastInsertRowid) });
}));

app.patch('/api/jobs/:id', requireUser, wrap((req, res) => {
  const id = Number(req.params.id);
  if (!get('SELECT id FROM jobs WHERE id = ?', id)) throw new HttpError(404, 'Job not found');
  const data = pick(req.body, JOB_FIELDS, { partial: true });
  delete data.customer_id;
  const keys = Object.keys(data);
  if (keys.length) run(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => data[k]), id);
  res.json({ job: get(`${JOB_SELECT} WHERE j.id = ?`, id) });
}));

app.delete('/api/jobs/:id', requireUser, wrap((req, res) => {
  const r = run('DELETE FROM jobs WHERE id = ?', Number(req.params.id));
  if (!r.changes) throw new HttpError(404, 'Job not found');
  res.json({ ok: true });
}));

// ---- company settings

const SETTING_KEYS = ['company_name', 'company_phone', 'company_email', 'company_address', 'payment_instructions', 'default_tax_rate', 'invoice_terms_days'];
const SETTING_DEFAULTS = {
  company_name: 'Yard Bros Landscaping', company_phone: '', company_email: '', company_address: '',
  payment_instructions: 'Payment accepted by cash, check, or card. Please make checks payable to Yard Bros.',
  default_tax_rate: '0', invoice_terms_days: '14',
};

function getSettings() {
  const out = { ...SETTING_DEFAULTS };
  for (const r of all('SELECT key, value FROM settings')) if (SETTING_KEYS.includes(r.key)) out[r.key] = r.value;
  return out;
}

app.get('/api/settings', requireUser, wrap((req, res) => res.json({ settings: getSettings(), emailConfigured: !!mailer() })));

app.put('/api/settings', requireAdmin, wrap((req, res) => {
  for (const k of SETTING_KEYS) {
    if (req.body[k] !== undefined) {
      run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, str(req.body[k], 2000));
    }
  }
  res.json({ settings: getSettings() });
}));

// ---- invoices

const INVOICE_STATUSES = ['draft', 'sent', 'paid', 'void'];
const round2 = (n) => Math.round(n * 100) / 100;

function invoiceTotals(items, taxRate) {
  const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unit_price, 0));
  const tax = round2(subtotal * (taxRate / 100));
  return { subtotal, tax, total: round2(subtotal + tax) };
}

const INVOICE_SELECT = `
  SELECT i.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
         c.address AS customer_address, c.city AS customer_city, c.zip AS customer_zip,
         j.title AS job_title, j.date AS job_date
  FROM invoices i JOIN customers c ON c.id = i.customer_id LEFT JOIN jobs j ON j.id = i.job_id`;

function loadInvoice(where, ...args) {
  const inv = get(`${INVOICE_SELECT} WHERE ${where}`, ...args);
  if (!inv) return null;
  inv.items = all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort, id', inv.id);
  Object.assign(inv, invoiceTotals(inv.items, inv.tax_rate));
  inv.overdue = inv.status === 'sent' && inv.due_date < localToday();
  return inv;
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nextInvoiceNumber() {
  const row = get("SELECT MAX(CAST(SUBSTR(number, 4) AS INTEGER)) AS n FROM invoices WHERE number LIKE 'YB-%'");
  return `YB-${String((row.n || 1000) + 1)}`;
}

function parseItems(items) {
  if (!Array.isArray(items)) throw bad('Line items are required');
  const out = items
    .map((it) => ({
      description: str(it.description, 300),
      quantity: Number(it.quantity),
      unit_price: Number(it.unit_price),
    }))
    .filter((it) => it.description);
  if (!out.length) throw bad('Add at least one line item');
  if (out.length > 100) throw bad('Too many line items');
  for (const it of out) {
    if (!Number.isFinite(it.quantity) || it.quantity <= 0) throw bad(`Quantity for "${it.description}" must be more than 0`);
    if (!Number.isFinite(it.unit_price) || it.unit_price < 0) throw bad(`Price for "${it.description}" must be 0 or more`);
    it.unit_price = round2(it.unit_price);
  }
  return out;
}

function invoiceFields(b, partial) {
  const out = {};
  if (!partial || b.customer_id !== undefined) out.customer_id = JOB_FIELDS.customer_id(b.customer_id);
  if (b.job_id !== undefined) {
    out.job_id = b.job_id === '' || b.job_id == null ? null : Number(b.job_id);
    if (out.job_id && !get('SELECT id FROM jobs WHERE id = ?', out.job_id)) throw bad('Job not found');
  }
  if (!partial || b.issue_date !== undefined) { if (!isDate(b.issue_date)) throw bad('A valid invoice date is required'); out.issue_date = b.issue_date; }
  if (!partial || b.due_date !== undefined) { if (!isDate(b.due_date)) throw bad('A valid due date is required'); out.due_date = b.due_date; }
  if (b.tax_rate !== undefined) {
    const t = Number(b.tax_rate);
    if (!Number.isFinite(t) || t < 0 || t > 100) throw bad('Tax rate must be between 0 and 100');
    out.tax_rate = t;
  }
  if (b.notes !== undefined) out.notes = str(b.notes, 4000);
  if (b.status !== undefined) {
    if (!INVOICE_STATUSES.includes(b.status)) throw bad('Invalid invoice status');
    out.status = b.status;
  }
  return out;
}

function saveItems(invoiceId, items) {
  run('DELETE FROM invoice_items WHERE invoice_id = ?', invoiceId);
  items.forEach((it, i) => run('INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, sort) VALUES (?, ?, ?, ?, ?)',
    invoiceId, it.description, it.quantity, it.unit_price, i));
}

app.get('/api/invoices', requireUser, wrap((req, res) => {
  const params = [];
  let where = '1=1';
  if (INVOICE_STATUSES.includes(req.query.status)) { where += ' AND i.status = ?'; params.push(req.query.status); }
  if (req.query.customer_id) { where += ' AND i.customer_id = ?'; params.push(Number(req.query.customer_id)); }
  const rows = all(`${INVOICE_SELECT} WHERE ${where} ORDER BY i.issue_date DESC, i.id DESC`, ...params);
  const today = localToday();
  for (const r of rows) {
    const items = all('SELECT quantity, unit_price FROM invoice_items WHERE invoice_id = ?', r.id);
    Object.assign(r, invoiceTotals(items, r.tax_rate));
    r.overdue = r.status === 'sent' && r.due_date < today;
    delete r.public_token;
  }
  res.json({ invoices: rows });
}));

app.get('/api/invoices/:id', requireUser, wrap((req, res) => {
  const inv = loadInvoice('i.id = ?', Number(req.params.id));
  if (!inv) throw new HttpError(404, 'Invoice not found');
  inv.public_url = `${baseUrl(req)}/i/${inv.public_token}`;
  res.json({ invoice: inv });
}));

app.post('/api/invoices', requireUser, wrap((req, res) => {
  const data = invoiceFields(req.body, false);
  const items = parseItems(req.body.items);
  if (data.tax_rate === undefined) data.tax_rate = Number(getSettings().default_tax_rate) || 0;
  data.status = data.status && data.status !== 'paid' ? data.status : 'draft';
  data.number = nextInvoiceNumber();
  data.public_token = crypto.randomBytes(24).toString('base64url');
  data.created_by = req.user.id;
  const keys = Object.keys(data);
  db.exec('BEGIN');
  try {
    const r = run(`INSERT INTO invoices (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => data[k]));
    saveItems(Number(r.lastInsertRowid), items);
    run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', data.customer_id, req.user.id, `Created invoice ${data.number}`);
    db.exec('COMMIT');
    res.status(201).json({ invoice: loadInvoice('i.id = ?', r.lastInsertRowid) });
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}));

app.patch('/api/invoices/:id', requireUser, wrap((req, res) => {
  const id = Number(req.params.id);
  const before = get('SELECT * FROM invoices WHERE id = ?', id);
  if (!before) throw new HttpError(404, 'Invoice not found');
  const data = invoiceFields(req.body, true);
  const items = req.body.items !== undefined ? parseItems(req.body.items) : null;
  if (data.status === 'paid' && before.status !== 'paid') data.paid_at = new Date().toISOString();
  if (data.status && data.status !== 'paid') data.paid_at = null;
  const keys = Object.keys(data);
  db.exec('BEGIN');
  try {
    if (keys.length) run(`UPDATE invoices SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => data[k]), id);
    if (items) saveItems(id, items);
    if (data.status && data.status !== before.status) {
      run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', before.customer_id, req.user.id,
        `Invoice ${before.number} marked ${data.status}`);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ invoice: loadInvoice('i.id = ?', id) });
}));

app.delete('/api/invoices/:id', requireAdmin, wrap((req, res) => {
  const r = run('DELETE FROM invoices WHERE id = ?', Number(req.params.id));
  if (!r.changes) throw new HttpError(404, 'Invoice not found');
  res.json({ ok: true });
}));

// Email delivery (optional). Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM.
let transport;
function mailer() {
  if (!process.env.SMTP_HOST) return null;
  if (!transport) {
    const nodemailer = require('nodemailer');
    const port = Number(process.env.SMTP_PORT) || 587;
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

function baseUrl(req) {
  return (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

app.post('/api/invoices/:id/send', requireUser, wrap(async (req, res, next) => {
  try {
    const inv = loadInvoice('i.id = ?', Number(req.params.id));
    if (!inv) throw new HttpError(404, 'Invoice not found');
    if (inv.status === 'void') throw bad('This invoice is void');
    const byText = req.body.channel === 'text';
    const to = byText ? (inv.customer_phone || 'text message') : (str(req.body.to, 160) || inv.customer_email);
    if (!byText && !validEmail(to)) throw bad('Add a valid email address for the customer');
    const settings = getSettings();
    const link = `${baseUrl(req)}/i/${inv.public_token}`;
    const message = str(req.body.message, 4000) ||
      `Hi ${inv.customer_name},\n\nThank you for choosing ${settings.company_name}! Your invoice ${inv.number} for ${money(inv.total)} is due ${fmtDate(inv.due_date)}.\n\nView your invoice online: ${link}\n\nThanks,\n${settings.company_name}`;
    const subject = `Invoice ${inv.number} from ${settings.company_name}`;

    const t = byText ? null : mailer();
    let emailed = false;
    if (t) {
      await t.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        replyTo: settings.company_email || undefined,
        to, subject,
        text: message,
        html: `<div style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(message)}</div><hr>${renderInvoiceHtml(inv, settings, { email: true, link })}`,
      });
      emailed = true;
    }
    // Without SMTP the browser opens the user's mail app with this message; either way it counts as sent.
    if (inv.status === 'draft') run("UPDATE invoices SET status = 'sent' WHERE id = ?", inv.id);
    run("UPDATE invoices SET sent_at = datetime('now') WHERE id = ?", inv.id);
    run('INSERT INTO notes (customer_id, user_id, body) VALUES (?, ?, ?)', inv.customer_id, req.user.id,
      `Invoice ${inv.number} ${emailed ? 'emailed' : byText ? 'texted' : 'sent'} to ${to}`);
    res.json({ emailed, to, subject, message, link, invoice: loadInvoice('i.id = ?', inv.id) });
  } catch (e) { next(e); }
}));

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function money(n) { return `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function fmtDate(d) {
  const [y, m, day] = String(d).split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderInvoiceHtml(inv, s, { email = false, link = '' } = {}) {
  const rows = inv.items.map((it) => `
    <tr>
      <td style="padding:10px 8px;border-bottom:1px solid #e3e8df">${esc(it.description)}</td>
      <td style="padding:10px 8px;border-bottom:1px solid #e3e8df;text-align:right">${it.quantity}</td>
      <td style="padding:10px 8px;border-bottom:1px solid #e3e8df;text-align:right">${money(it.unit_price)}</td>
      <td style="padding:10px 8px;border-bottom:1px solid #e3e8df;text-align:right">${money(it.quantity * it.unit_price)}</td>
    </tr>`).join('');
  const status = inv.status === 'paid' ? '<span style="background:#e3f2d6;color:#2f6b12;padding:4px 10px;border-radius:99px;font-weight:700">PAID</span>'
    : inv.status === 'void' ? '<span style="background:#eee;color:#666;padding:4px 10px;border-radius:99px;font-weight:700">VOID</span>'
    : inv.overdue ? '<span style="background:#fde4e1;color:#a5281b;padding:4px 10px;border-radius:99px;font-weight:700">OVERDUE</span>' : '';
  return `
  <div style="max-width:760px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#1c2a1c">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="vertical-align:top">
        ${email ? '' : '<img src="/logo-file" alt="" style="width:110px;height:110px;object-fit:contain" onerror="this.onerror=null;this.src=\'/logo.svg\'">'}
        <div style="font-size:20px;font-weight:800;color:#1d4a1f;margin-top:6px">${esc(s.company_name)}</div>
        <div style="color:#5b6b5b;font-size:14px;line-height:1.5;white-space:pre-line">${esc([s.company_address, s.company_phone, s.company_email].filter(Boolean).join('\n'))}</div>
      </td>
      <td style="vertical-align:top;text-align:right">
        <div style="font-size:30px;font-weight:800;color:#1d4a1f;letter-spacing:1px">INVOICE</div>
        <div style="font-size:15px;margin-top:4px">${esc(inv.number)}</div>
        <div style="margin-top:8px">${status}</div>
      </td>
    </tr></table>
    <table style="width:100%;border-collapse:collapse;margin-top:24px;font-size:14px"><tr>
      <td style="vertical-align:top">
        <div style="color:#5b6b5b;text-transform:uppercase;font-size:12px;letter-spacing:.06em">Bill to</div>
        <div style="font-weight:700;font-size:16px;margin-top:4px">${esc(inv.customer_name)}</div>
        <div style="color:#3d4d3d;line-height:1.5">${esc(inv.customer_address)}${inv.customer_city ? `<br>${esc(inv.customer_city)} ${esc(inv.customer_zip)}` : ''}
        ${inv.customer_phone ? `<br>${esc(inv.customer_phone)}` : ''}${inv.customer_email ? `<br>${esc(inv.customer_email)}` : ''}</div>
      </td>
      <td style="vertical-align:top;text-align:right;line-height:1.7">
        <div><span style="color:#5b6b5b">Invoice date:</span> ${fmtDate(inv.issue_date)}</div>
        <div><span style="color:#5b6b5b">Due date:</span> <b>${fmtDate(inv.due_date)}</b></div>
        ${inv.job_title ? `<div><span style="color:#5b6b5b">Job:</span> ${esc(inv.job_title)}${inv.job_date ? ` (${fmtDate(inv.job_date)})` : ''}</div>` : ''}
      </td>
    </tr></table>
    <table style="width:100%;border-collapse:collapse;margin-top:24px;font-size:14px">
      <thead><tr style="background:#1d4a1f;color:#fff">
        <th style="padding:10px 8px;text-align:left">Description</th>
        <th style="padding:10px 8px;text-align:right">Qty</th>
        <th style="padding:10px 8px;text-align:right">Rate</th>
        <th style="padding:10px 8px;text-align:right">Amount</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <table style="margin-left:auto;margin-top:12px;font-size:15px;border-collapse:collapse">
      <tr><td style="padding:4px 16px;color:#5b6b5b">Subtotal</td><td style="padding:4px 8px;text-align:right">${money(inv.subtotal)}</td></tr>
      ${inv.tax_rate ? `<tr><td style="padding:4px 16px;color:#5b6b5b">Tax (${inv.tax_rate}%)</td><td style="padding:4px 8px;text-align:right">${money(inv.tax)}</td></tr>` : ''}
      <tr><td style="padding:8px 16px;font-weight:800;border-top:2px solid #1d4a1f">Total due</td><td style="padding:8px 8px;text-align:right;font-weight:800;font-size:20px;border-top:2px solid #1d4a1f;color:#1d4a1f">${inv.status === 'paid' ? money(0) : money(inv.total)}</td></tr>
    </table>
    ${inv.notes ? `<div style="margin-top:24px;font-size:14px"><div style="color:#5b6b5b;text-transform:uppercase;font-size:12px;letter-spacing:.06em">Notes</div><div style="white-space:pre-wrap;margin-top:4px">${esc(inv.notes)}</div></div>` : ''}
    ${s.payment_instructions ? `<div style="margin-top:18px;font-size:14px;background:#f2f7ee;border-radius:8px;padding:12px 14px"><b>How to pay</b><div style="white-space:pre-wrap;margin-top:4px">${esc(s.payment_instructions)}</div></div>` : ''}
    ${email && link ? `<p style="margin-top:20px"><a href="${esc(link)}" style="background:#5fa82e;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:700">View invoice online</a></p>` : ''}
    <p style="text-align:center;color:#5b6b5b;font-size:13px;margin-top:28px">Thank you for your business!</p>
  </div>`;
}

// Public, unguessable link the customer can open to view/print their invoice.
app.get('/i/:token', wrap((req, res) => {
  const inv = loadInvoice('i.public_token = ?', String(req.params.token));
  if (!inv) return res.status(404).send('Invoice not found');
  const s = getSettings();
  res.set('Cache-Control', 'no-store');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex"><title>Invoice ${esc(inv.number)} · ${esc(s.company_name)}</title>
  <style>body{margin:0;background:#f4f6f1;padding:24px 16px}.sheet{background:#fff;border-radius:12px;padding:32px 24px;max-width:820px;margin:0 auto;box-shadow:0 2px 12px rgba(0,0,0,.06)}
  .bar{max-width:820px;margin:0 auto 12px;text-align:right}.bar button{font:600 14px Arial;background:#1d4a1f;color:#fff;border:0;border-radius:6px;padding:9px 16px;cursor:pointer}
  @media print{body{background:#fff;padding:0}.sheet{box-shadow:none;padding:0}.bar{display:none}}</style></head>
  <body><div class="bar"><button onclick="print()">Print / Save PDF</button></div><div class="sheet">${renderInvoiceHtml(inv, s)}</div></body></html>`);
}));

// Serves the uploaded PNG logo if present, otherwise the SVG.
app.get('/logo-file', (req, res) => {
  const png = path.join(__dirname, 'public', 'logo.png');
  res.sendFile(fs.existsSync(png) ? png : path.join(__dirname, 'public', 'logo.svg'));
});

// ---- dashboard

app.get('/api/dashboard', requireUser, wrap((req, res) => {
  const today = isDate(req.query.today) ? req.query.today : new Date().toISOString().slice(0, 10);
  const counts = Object.fromEntries(STAGES.map((s) => [s, 0]));
  const values = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const r of all('SELECT stage, COUNT(*) AS n, COALESCE(SUM(estimated_value),0) AS v FROM customers GROUP BY stage')) {
    counts[r.stage] = r.n; values[r.stage] = r.v;
  }
  let outstanding = 0; let overdue = 0; let paidThisMonth = 0;
  const month = today.slice(0, 7);
  for (const inv of all("SELECT id, status, due_date, tax_rate, paid_at FROM invoices WHERE status IN ('sent','paid')")) {
    const t = invoiceTotals(all('SELECT quantity, unit_price FROM invoice_items WHERE invoice_id = ?', inv.id), inv.tax_rate).total;
    if (inv.status === 'sent') { outstanding += t; if (inv.due_date < today) overdue += t; }
    else if (String(inv.paid_at).slice(0, 7) === month) paidThisMonth += t;
  }
  res.json({
    invoices: { outstanding: round2(outstanding), overdue: round2(overdue), paidThisMonth: round2(paidThisMonth) },
    counts, values,
    today: all(`${JOB_SELECT} WHERE j.date = ? AND j.status != 'canceled' ORDER BY j.start_time`, today),
    upcoming: all(`${JOB_SELECT} WHERE j.date > ? AND j.status = 'scheduled' ORDER BY j.date, j.start_time LIMIT 8`, today),
    recentLeads: all(`${CUSTOMER_SELECT} WHERE c.stage = 'lead' ORDER BY c.created_at DESC LIMIT 6`),
  });
}));

// ---------------------------------------------------------------- static + errors

app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

// Clean up expired sessions hourly.
setInterval(() => run('DELETE FROM sessions WHERE expires_at < ?', Date.now()), 3600e3).unref();

if (require.main === module) {
  app.listen(PORT, () => console.log(`Yard Bros CRM running at http://localhost:${PORT}`));
}

module.exports = { app, db };
