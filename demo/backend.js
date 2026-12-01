'use strict';
/* In-browser stand-in for server.js, used only by the web demo build.
   It answers the same /api routes from data kept in this browser. */
(function () {
  const KEY = 'yardbros-demo-v1';
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const stamp = (minsAgo = 0) => new Date(Date.now() - minsAgo * 60e3).toISOString().slice(0, 19).replace('T', ' ');
  const round2 = (n) => Math.round(n * 100) / 100;
  const STAGES = ['lead', 'contacted', 'estimate', 'scheduled', 'in_progress', 'completed', 'lost'];
  const LABEL = { lead: 'New Lead', contacted: 'Contacted', estimate: 'Estimate Sent', scheduled: 'Scheduled', in_progress: 'In Progress', completed: 'Completed', lost: 'Lost' };

  function seed() {
    const d = {
      seq: { users: 3, customers: 0, jobs: 0, notes: 0, invoices: 0 },
      session: 1,
      users: [
        { id: 1, name: 'Owner', email: 'owner@yardbros.demo', password: 'demo1234', phone: '', role: 'admin', active: true, created_at: stamp(90000) },
        { id: 2, name: 'Jake Turner', email: 'jake@yardbros.demo', password: 'demo1234', phone: '555-410-2231', role: 'employee', active: true, created_at: stamp(80000) },
        { id: 3, name: 'Marcus Lee', email: 'marcus@yardbros.demo', password: 'demo1234', phone: '555-410-8890', role: 'employee', active: true, created_at: stamp(70000) },
      ],
      customers: [], jobs: [], notes: [], invoices: [],
      settings: {
        company_name: 'Yard Bros Landscaping', company_phone: '(555) 410-0000', company_email: 'office@yardbros.demo',
        company_address: '120 Main St\nSpringfield', payment_instructions: 'Payment accepted by cash, check, or card. Please make checks payable to Yard Bros.',
        default_tax_rate: '0', invoice_terms_days: '14',
      },
    };
    const C = (o) => { const id = ++d.seq.customers; d.customers.push({ id, phone: '', email: '', address: '', city: 'Springfield', zip: '62704', preferred_contact: 'phone', source: '', project_type: '', description: '', property_size: '', estimated_value: 0, gate_code: '', stage: 'lead', assigned_to: null, created_by: 1, created_at: stamp(o.age || 600), updated_at: stamp(o.age || 600), ...o }); delete d.customers[d.customers.length - 1].age; return id; };
    const J = (o) => { const id = ++d.seq.jobs; d.jobs.push({ id, start_time: '08:00', duration_hours: 2, assigned_to: 2, status: 'scheduled', notes: '', created_by: 1, created_at: stamp(300), ...o }); return id; };
    const N = (customer_id, body, mins, user_id = 1) => d.notes.push({ id: ++d.seq.notes, customer_id, user_id, body, created_at: stamp(mins) });
    const INV = (o, items) => { const id = ++d.seq.invoices; d.invoices.push({ id, number: `YB-${1000 + id}`, job_id: null, tax_rate: 0, notes: '', public_token: `demo${id}`, sent_at: null, paid_at: null, created_by: 1, created_at: stamp(500), items, ...o }); };

    const sarah = C({ name: 'Sarah Miller', phone: '555-201-3344', email: 'sarah.miller@example.com', address: '14 Oak St', project_type: 'Hardscaping / Patio', description: 'Paver patio, about 12 x 16 ft, off the back door. Wants a fire pit ring in the corner.', property_size: '1/4 acre', estimated_value: 4800, source: 'Referral', stage: 'scheduled', assigned_to: 2, age: 9000 });
    const dave = C({ name: 'Dave Robinson', phone: '555-318-7720', email: 'drobinson@example.com', address: '802 Maple Ave', project_type: 'Lawn Mowing / Maintenance', description: 'Weekly mow, edge and blow through the season. Dog in back yard, keep the gate closed.', gate_code: '4417', property_size: '1/3 acre', estimated_value: 1800, source: 'Google', stage: 'in_progress', assigned_to: 3, age: 20000 });
    const linda = C({ name: 'Linda Park', phone: '555-662-1198', email: 'lpark@example.com', address: '33 Birch Ct', project_type: 'Mulch & Bed Cleanup', description: 'Front and side beds. Weed, edge, 6 yards of brown mulch.', estimated_value: 950, source: 'Facebook', stage: 'estimate', assigned_to: 2, age: 4000 });
    const tom = C({ name: 'Tom & Erin Walsh', phone: '555-904-5512', email: 'walshfamily@example.com', address: '5 Ridge Rd', project_type: 'Retaining Wall', description: 'Wall along the driveway slope, roughly 40 ft long and 3 ft high. Wants a quote on block vs. natural stone.', property_size: '1/2 acre', estimated_value: 9500, source: 'Yard sign', stage: 'contacted', assigned_to: 1, age: 2500 });
    const greg = C({ name: 'Greg Alvarez', phone: '555-777-0021', address: '219 Elm St', project_type: 'Sod Installation', description: 'Back yard re-sod after a pool removal, about 1,800 sq ft.', estimated_value: 3200, source: 'Nextdoor', stage: 'lead', age: 180 });
    const amy = C({ name: 'Amy Chen', phone: '555-240-6684', email: 'amy.chen@example.com', address: '71 Lakeview Dr', project_type: 'Spring Cleanup', description: 'Full spring cleanup with leaves, beds and first mow.', estimated_value: 400, source: 'Instagram', stage: 'lead', age: 45 });
    const bob = C({ name: 'Bob Henderson', phone: '555-133-9087', email: 'bob.h@example.com', address: '9 Cedar Ln', project_type: 'Tree & Shrub Trimming', description: 'Trim 12 boxwoods and 2 ornamental maples.', estimated_value: 650, source: 'Repeat customer', stage: 'completed', assigned_to: 3, age: 30000 });
    const kim = C({ name: 'Kim Foster', phone: '555-508-3321', address: '400 Pine St', project_type: 'Irrigation / Sprinklers', description: 'New 4-zone sprinkler system.', estimated_value: 3800, source: 'Google', stage: 'lost', age: 40000 });

    const j1 = J({ customer_id: sarah, title: 'Patio install, day 1', date: plusDays(2), start_time: '08:00', duration_hours: 8, assigned_to: 2, notes: 'Bring plate compactor and 3 pallets of pavers.' });
    J({ customer_id: sarah, title: 'Patio install, day 2', date: plusDays(3), start_time: '08:00', duration_hours: 6, assigned_to: 2 });
    for (let w = 0; w < 3; w++) J({ customer_id: dave, title: 'Weekly mow', date: plusDays(w * 7), start_time: '09:30', duration_hours: 1, assigned_to: 3 });
    const done = J({ customer_id: dave, title: 'Weekly mow', date: plusDays(-7), start_time: '09:30', duration_hours: 1, assigned_to: 3, status: 'completed' });
    J({ customer_id: linda, title: 'Site walk and measure', date: today(), start_time: '13:00', duration_hours: 1, assigned_to: 1 });
    const bobJob = J({ customer_id: bob, title: 'Shrub trimming', date: plusDays(-5), start_time: '10:00', duration_hours: 4, assigned_to: 3, status: 'completed' });
    void j1;

    N(sarah, 'Moved from New Lead to Scheduled', 8000);
    N(sarah, 'Customer picked the "Charcoal blend" pavers. Deposit received.', 7000, 2);
    N(dave, 'Season contract signed: 26 mows.', 19000);
    N(linda, 'Sent estimate for $950 by email.', 3000, 2);
    N(tom, 'Left voicemail. Called back, wants someone out next week.', 2000);
    N(greg, 'Came in through Nextdoor post.', 180);
    N(kim, 'Went with another company on price.', 39000);

    INV({ customer_id: bob, job_id: bobJob, issue_date: plusDays(-5), due_date: plusDays(9), status: 'paid', sent_at: stamp(7000), paid_at: new Date().toISOString(), notes: 'Thanks Bob, see you in the fall!' },
      [{ description: 'Boxwood trimming', quantity: 12, unit_price: 25 }, { description: 'Ornamental maple pruning', quantity: 2, unit_price: 90 }, { description: 'Debris haul-away', quantity: 1, unit_price: 75 }]);
    INV({ customer_id: dave, job_id: done, issue_date: plusDays(-20), due_date: plusDays(-6), status: 'sent', sent_at: stamp(28000) },
      [{ description: 'Weekly mow, edge and blow', quantity: 4, unit_price: 45 }]);
    INV({ customer_id: linda, issue_date: today(), due_date: plusDays(14), status: 'draft' },
      [{ description: 'Bed cleanup & weeding', quantity: 1, unit_price: 220 }, { description: 'Brown mulch installed (per yard)', quantity: 6, unit_price: 85 }, { description: 'Bed edging', quantity: 1, unit_price: 120 }]);
    return d;
  }

  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db) db = seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* demo only */ } };
  window.yardBrosDemoReset = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } location.hash = ''; location.reload(); };

  class E extends Error { constructor(s, m) { super(m); this.status = s; } }
  const bad = (m) => new E(400, m);
  const str = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const pub = (u) => u && { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, active: !!u.active, created_at: u.created_at };
  const user = (id) => db.users.find((u) => u.id === Number(id));
  const me = () => { const u = user(db.session); return u && u.active ? u : null; };
  const cust = (id) => db.customers.find((c) => c.id === Number(id));
  const note = (customer_id, body) => db.notes.push({ id: ++db.seq.notes, customer_id, user_id: me().id, body, created_at: stamp() });
  const userIdOrNull = (v) => { if (v === '' || v == null) return null; if (!user(v)) throw bad('Assigned team member not found'); return Number(v); };

  function custView(c) {
    const next = db.jobs.filter((j) => j.customer_id === c.id && j.status === 'scheduled' && j.date >= today())
      .map((j) => `${j.date} ${j.start_time}`).sort()[0] || null;
    return { ...c, assigned_name: user(c.assigned_to)?.name || null, next_job: next };
  }
  function jobView(j) {
    const c = cust(j.customer_id);
    return { ...j, assigned_name: user(j.assigned_to)?.name || null, customer_name: c.name, customer_phone: c.phone, customer_email: c.email,
      customer_address: c.address, customer_city: c.city, customer_zip: c.zip, customer_gate_code: c.gate_code, project_type: c.project_type,
      project_description: c.description, customer_stage: c.stage };
  }
  function totals(items, rate) {
    const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unit_price, 0));
    const tax = round2(subtotal * (rate / 100));
    return { subtotal, tax, total: round2(subtotal + tax) };
  }
  function invView(i) {
    const c = cust(i.customer_id); const j = db.jobs.find((x) => x.id === i.job_id);
    const v = { ...i, items: i.items.map((x, n) => ({ ...x, id: n + 1 })), customer_name: c.name, customer_email: c.email, customer_phone: c.phone,
      customer_address: c.address, customer_city: c.city, customer_zip: c.zip, job_title: j?.title || null, job_date: j?.date || null };
    Object.assign(v, totals(i.items, i.tax_rate));
    v.overdue = i.status === 'sent' && i.due_date < today();
    return v;
  }

  const CF = {
    name: (v) => { const s = str(v, 120); if (!s) throw bad('Customer name is required'); return s; },
    phone: (v) => str(v, 40), email: (v) => str(v, 160), address: (v) => str(v, 200), city: (v) => str(v, 80), zip: (v) => str(v, 20),
    preferred_contact: (v) => (['phone', 'text', 'email'].includes(v) ? v : 'phone'), source: (v) => str(v, 80), project_type: (v) => str(v, 80),
    description: (v) => str(v, 4000), property_size: (v) => str(v, 80),
    estimated_value: (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? round2(n) : 0; },
    gate_code: (v) => str(v, 60), stage: (v) => { if (!STAGES.includes(v)) throw bad('Invalid pipeline stage'); return v; }, assigned_to: userIdOrNull,
  };
  const JF = {
    customer_id: (v) => { if (!cust(v)) throw bad('Customer not found'); return Number(v); },
    title: (v) => { const s = str(v, 160); if (!s) throw bad('Job title is required'); return s; },
    date: (v) => { if (!isDate(v)) throw bad('A valid date is required'); return v; },
    start_time: (v) => { if (!/^\d{2}:\d{2}$/.test(v || '')) throw bad('A valid start time is required'); return v; },
    duration_hours: (v) => { const n = Number(v); if (!Number.isFinite(n) || n <= 0 || n > 24) throw bad('Duration must be between 0 and 24 hours'); return n; },
    assigned_to: userIdOrNull,
    status: (v) => { if (!['scheduled', 'completed', 'canceled'].includes(v)) throw bad('Invalid job status'); return v; },
    notes: (v) => str(v, 4000),
  };
  function pick(b, F, required) {
    const o = {};
    for (const [k, fn] of Object.entries(F)) {
      if (b[k] === undefined) { if (required.includes(k)) o[k] = fn(undefined); continue; }
      o[k] = fn(b[k]);
    }
    return o;
  }
  function items(list) {
    if (!Array.isArray(list)) throw bad('Line items are required');
    const out = list.map((it) => ({ description: str(it.description, 300), quantity: Number(it.quantity), unit_price: Number(it.unit_price) })).filter((it) => it.description);
    if (!out.length) throw bad('Add at least one line item');
    for (const it of out) {
      if (!Number.isFinite(it.quantity) || it.quantity <= 0) throw bad(`Quantity for "${it.description}" must be more than 0`);
      if (!Number.isFinite(it.unit_price) || it.unit_price < 0) throw bad(`Price for "${it.description}" must be 0 or more`);
      it.unit_price = round2(it.unit_price);
    }
    return out;
  }

  /* ---- invoice page the customer sees (same layout as the server's /i/ page) ---- */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  function invoiceDoc(inv) {
    const s = db.settings;
    const td = 'padding:10px 8px;border-bottom:1px solid #e3e8df';
    const rows = inv.items.map((it) => `<tr><td style="${td}">${esc(it.description)}</td><td style="${td};text-align:right">${it.quantity}</td><td style="${td};text-align:right">${money(it.unit_price)}</td><td style="${td};text-align:right">${money(it.quantity * it.unit_price)}</td></tr>`).join('');
    const pill = (bg, fg, t) => `<span style="background:${bg};color:${fg};padding:4px 10px;border-radius:99px;font-weight:700">${t}</span>`;
    const status = inv.status === 'paid' ? pill('#e3f2d6', '#2f6b12', 'PAID') : inv.status === 'void' ? pill('#eee', '#666', 'VOID') : inv.overdue ? pill('#fde4e1', '#a5281b', 'OVERDUE') : '';
    const k = 'color:#5b6b5b';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invoice ${esc(inv.number)}</title>
<style>body{margin:0;background:#f4f6f1;padding:20px 14px;font-family:Arial,Helvetica,sans-serif;color:#1c2a1c}.sheet{background:#fff;border-radius:12px;padding:28px 22px;max-width:820px;margin:0 auto;box-shadow:0 2px 12px rgba(0,0,0,.06)}table{width:100%;border-collapse:collapse}</style></head><body><div class="sheet">
<table><tr><td style="vertical-align:top"><img src="${window.YB_LOGO}" alt="" style="width:110px;height:110px;object-fit:contain">
<div style="font-size:20px;font-weight:800;color:#1d4a1f;margin-top:6px">${esc(s.company_name)}</div>
<div style="${k};font-size:14px;line-height:1.5;white-space:pre-line">${esc([s.company_address, s.company_phone, s.company_email].filter(Boolean).join('\n'))}</div></td>
<td style="vertical-align:top;text-align:right"><div style="font-size:30px;font-weight:800;color:#1d4a1f;letter-spacing:1px">INVOICE</div><div style="font-size:15px;margin-top:4px">${esc(inv.number)}</div><div style="margin-top:8px">${status}</div></td></tr></table>
<table style="margin-top:24px;font-size:14px"><tr><td style="vertical-align:top"><div style="${k};text-transform:uppercase;font-size:12px;letter-spacing:.06em">Bill to</div>
<div style="font-weight:700;font-size:16px;margin-top:4px">${esc(inv.customer_name)}</div><div style="color:#3d4d3d;line-height:1.5">${esc(inv.customer_address)}${inv.customer_city ? `<br>${esc(inv.customer_city)} ${esc(inv.customer_zip)}` : ''}${inv.customer_phone ? `<br>${esc(inv.customer_phone)}` : ''}${inv.customer_email ? `<br>${esc(inv.customer_email)}` : ''}</div></td>
<td style="vertical-align:top;text-align:right;line-height:1.7"><div><span style="${k}">Invoice date:</span> ${fmtDate(inv.issue_date)}</div><div><span style="${k}">Due date:</span> <b>${fmtDate(inv.due_date)}</b></div>${inv.job_title ? `<div><span style="${k}">Job:</span> ${esc(inv.job_title)}</div>` : ''}</td></tr></table>
<table style="margin-top:24px;font-size:14px"><thead><tr style="background:#1d4a1f;color:#fff"><th style="padding:10px 8px;text-align:left">Description</th><th style="padding:10px 8px;text-align:right">Qty</th><th style="padding:10px 8px;text-align:right">Rate</th><th style="padding:10px 8px;text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table style="width:auto;margin-left:auto;margin-top:12px;font-size:15px"><tr><td style="padding:4px 16px;${k}">Subtotal</td><td style="padding:4px 8px;text-align:right">${money(inv.subtotal)}</td></tr>
${inv.tax_rate ? `<tr><td style="padding:4px 16px;${k}">Tax (${inv.tax_rate}%)</td><td style="padding:4px 8px;text-align:right">${money(inv.tax)}</td></tr>` : ''}
<tr><td style="padding:8px 16px;font-weight:800;border-top:2px solid #1d4a1f">Total due</td><td style="padding:8px;text-align:right;font-weight:800;font-size:20px;border-top:2px solid #1d4a1f;color:#1d4a1f">${inv.status === 'paid' ? money(0) : money(inv.total)}</td></tr></table>
${inv.notes ? `<div style="margin-top:24px;font-size:14px"><div style="${k};text-transform:uppercase;font-size:12px;letter-spacing:.06em">Notes</div><div style="white-space:pre-wrap;margin-top:4px">${esc(inv.notes)}</div></div>` : ''}
${s.payment_instructions ? `<div style="margin-top:18px;font-size:14px;background:#f2f7ee;border-radius:8px;padding:12px 14px"><b>How to pay</b><div style="white-space:pre-wrap;margin-top:4px">${esc(s.payment_instructions)}</div></div>` : ''}
<p style="text-align:center;${k};font-size:13px;margin-top:28px">Thank you for your business!</p></div></body></html>`;
  }

  /* ---- routes ---- */
  function handle(method, path, query, b) {
    const seg = path.split('/').filter(Boolean).slice(1); // drop "api"
    const [r, id, sub] = seg;
    const M = (m, rr, hasId) => method === m && r === rr && (hasId === undefined || !!id === hasId);

    if (M('GET', 'setup-status')) return { needsSetup: false };
    if (M('POST', 'login')) {
      const u = db.users.find((x) => x.email.toLowerCase() === str(b.email).toLowerCase());
      if (!u || u.password !== String(b.password || '')) throw new E(401, 'Wrong email or password');
      if (!u.active) throw new E(403, 'This account has been deactivated. Ask an admin.');
      db.session = u.id; return { user: pub(u) };
    }
    if (M('POST', 'logout')) { db.session = null; return { ok: true }; }
    const u = me();
    if (!u) throw new E(401, 'Please sign in');
    const admin = () => { if (u.role !== 'admin') throw new E(403, 'Admins only'); };

    if (r === 'me') {
      if (method === 'GET') return { user: pub(u) };
      if (String(b.current || '') !== u.password) throw bad('Current password is incorrect');
      if (String(b.password || '').length < 8) throw bad('New password must be at least 8 characters');
      u.password = String(b.password); return { ok: true };
    }

    if (M('GET', 'users')) return { users: [...db.users].sort((a, c) => (c.active - a.active) || a.name.localeCompare(c.name)).map(pub) };
    if (M('POST', 'users')) {
      admin();
      const email = str(b.email, 160).toLowerCase();
      if (!str(b.name)) throw bad('Name is required');
      if (!validEmail(email)) throw bad('A valid email is required');
      if (String(b.password || '').length < 8) throw bad('Temporary password must be at least 8 characters');
      if (db.users.some((x) => x.email === email)) throw bad('Someone already uses that email');
      const nu = { id: ++db.seq.users, name: str(b.name, 120), email, phone: str(b.phone, 40), password: String(b.password), role: b.role === 'admin' ? 'admin' : 'employee', active: true, created_at: stamp() };
      db.users.push(nu); return { user: pub(nu) };
    }
    if (M('PATCH', 'users', true)) {
      admin();
      const t = user(id); if (!t) throw new E(404, 'Team member not found');
      const up = {};
      if (b.name !== undefined) { up.name = str(b.name, 120); if (!up.name) throw bad('Name is required'); }
      if (b.phone !== undefined) up.phone = str(b.phone, 40);
      if (b.email !== undefined) { up.email = str(b.email, 160).toLowerCase(); if (!validEmail(up.email)) throw bad('A valid email is required'); if (db.users.some((x) => x.email === up.email && x.id !== t.id)) throw bad('Someone already uses that email'); }
      if (b.role !== undefined) { if (!['admin', 'employee'].includes(b.role)) throw bad('Invalid role'); up.role = b.role; }
      if (b.active !== undefined) up.active = !!b.active;
      if (t.id === u.id && (up.active === false || up.role === 'employee')) throw bad('You cannot deactivate or demote your own account. Ask another admin.');
      const admins = db.users.filter((x) => x.role === 'admin' && x.active).length;
      if (t.role === 'admin' && t.active && ((up.role && up.role !== 'admin') || up.active === false) && admins <= 1) throw bad('There must always be at least one active admin');
      if (b.password) { if (String(b.password).length < 8) throw bad('Password must be at least 8 characters'); up.password = String(b.password); }
      Object.assign(t, up); return { user: pub(t) };
    }

    if (r === 'customers') {
      if (method === 'GET' && !id) {
        const q = str(query.get('q'), 100).toLowerCase();
        const list = db.customers.filter((c) => !q || ['name', 'phone', 'email', 'address', 'city', 'project_type'].some((k) => String(c[k]).toLowerCase().includes(q)));
        return { customers: list.sort((a, c) => c.updated_at.localeCompare(a.updated_at)).map(custView), stages: STAGES };
      }
      if (method === 'POST' && !id) {
        const o = pick(b, CF, ['name']);
        const now = stamp();
        const c = { id: ++db.seq.customers, ...Object.fromEntries(Object.keys(CF).map((k) => [k, ''])), estimated_value: 0, stage: 'lead', assigned_to: null, preferred_contact: 'phone', ...o, created_by: u.id, created_at: now, updated_at: now };
        db.customers.push(c); return { customer: custView(c) };
      }
      const c = cust(id); if (!c) throw new E(404, 'Customer not found');
      if (sub === 'notes') { const body = str(b.body, 4000); if (!body) throw bad('Note cannot be empty'); note(c.id, body); c.updated_at = stamp(); return { ok: true }; }
      if (method === 'GET') {
        return {
          customer: custView(c),
          jobs: db.jobs.filter((j) => j.customer_id === c.id).sort((a, x) => `${x.date}${x.start_time}`.localeCompare(`${a.date}${a.start_time}`)).map((j) => ({ ...j, assigned_name: user(j.assigned_to)?.name || null })),
          notes: db.notes.filter((n) => n.customer_id === c.id).sort((a, x) => x.created_at.localeCompare(a.created_at) || x.id - a.id).map((n) => ({ ...n, author: user(n.user_id)?.name })),
        };
      }
      if (method === 'PATCH') {
        const o = pick(b, CF, []); const before = c.stage;
        Object.assign(c, o, { updated_at: stamp() });
        if (o.stage && o.stage !== before) note(c.id, `Moved from ${LABEL[before]} to ${LABEL[o.stage]}`);
        return { customer: custView(c) };
      }
      if (method === 'DELETE') {
        admin();
        const jobIds = db.jobs.filter((j) => j.customer_id === c.id).map((j) => j.id);
        db.customers = db.customers.filter((x) => x.id !== c.id);
        db.jobs = db.jobs.filter((j) => j.customer_id !== c.id);
        db.notes = db.notes.filter((n) => n.customer_id !== c.id);
        db.invoices = db.invoices.filter((i) => i.customer_id !== c.id);
        db.invoices.forEach((i) => { if (jobIds.includes(i.job_id)) i.job_id = null; });
        return { ok: true };
      }
    }

    if (r === 'jobs') {
      if (method === 'GET' && !id) {
        const from = isDate(query.get('from')) ? query.get('from') : '0000-01-01';
        const to = isDate(query.get('to')) ? query.get('to') : '9999-12-31';
        const mine = query.get('mine') === '1';
        return { jobs: db.jobs.filter((j) => j.date >= from && j.date <= to && (!mine || j.assigned_to === u.id)).sort((a, x) => `${a.date}${a.start_time}`.localeCompare(`${x.date}${x.start_time}`)).map(jobView) };
      }
      if (method === 'POST') {
        const o = pick(b, JF, ['customer_id', 'title', 'date']);
        const j = { id: ++db.seq.jobs, start_time: '08:00', duration_hours: 2, assigned_to: null, status: 'scheduled', notes: '', ...o, created_by: u.id, created_at: stamp() };
        db.jobs.push(j);
        const c = cust(j.customer_id);
        if (['lead', 'contacted', 'estimate'].includes(c.stage)) { note(c.id, `Moved from ${LABEL[c.stage]} to Scheduled`); c.stage = 'scheduled'; c.updated_at = stamp(); }
        note(c.id, `Scheduled "${j.title}" for ${j.date} at ${j.start_time}`);
        return { job: jobView(j) };
      }
      const j = db.jobs.find((x) => x.id === Number(id)); if (!j) throw new E(404, 'Job not found');
      if (method === 'GET') return { job: jobView(j) };
      if (method === 'PATCH') { const o = pick(b, JF, []); delete o.customer_id; Object.assign(j, o); return { job: jobView(j) }; }
      if (method === 'DELETE') { db.jobs = db.jobs.filter((x) => x.id !== j.id); db.invoices.forEach((i) => { if (i.job_id === j.id) i.job_id = null; }); return { ok: true }; }
    }

    if (r === 'settings') {
      if (method === 'PUT') { admin(); for (const k of Object.keys(db.settings)) if (b[k] !== undefined) db.settings[k] = str(b[k], 2000); }
      return { settings: { ...db.settings }, emailConfigured: false };
    }

    if (r === 'invoices') {
      if (method === 'GET' && !id) {
        const st = query.get('status'); const cid = query.get('customer_id');
        return { invoices: db.invoices.filter((i) => (!st || i.status === st) && (!cid || i.customer_id === Number(cid))).sort((a, x) => x.issue_date.localeCompare(a.issue_date) || x.id - a.id).map(invView) };
      }
      const fields = (partial) => {
        const o = {};
        if (!partial || b.customer_id !== undefined) o.customer_id = JF.customer_id(b.customer_id);
        if (b.job_id !== undefined) o.job_id = b.job_id === '' || b.job_id == null ? null : Number(b.job_id);
        if (!partial || b.issue_date !== undefined) { if (!isDate(b.issue_date)) throw bad('A valid invoice date is required'); o.issue_date = b.issue_date; }
        if (!partial || b.due_date !== undefined) { if (!isDate(b.due_date)) throw bad('A valid due date is required'); o.due_date = b.due_date; }
        if (b.tax_rate !== undefined) { const t = Number(b.tax_rate); if (!Number.isFinite(t) || t < 0 || t > 100) throw bad('Tax rate must be between 0 and 100'); o.tax_rate = t; }
        if (b.notes !== undefined) o.notes = str(b.notes, 4000);
        if (b.status !== undefined) { if (!['draft', 'sent', 'paid', 'void'].includes(b.status)) throw bad('Invalid invoice status'); o.status = b.status; }
        return o;
      };
      if (method === 'POST' && !id) {
        const o = fields(false); const its = items(b.items);
        const inv = { id: ++db.seq.invoices, job_id: null, tax_rate: Number(db.settings.default_tax_rate) || 0, notes: '', ...o, status: o.status && o.status !== 'paid' ? o.status : 'draft', sent_at: null, paid_at: null, created_by: u.id, created_at: stamp(), items: its };
        inv.number = `YB-${1000 + inv.id}`; inv.public_token = `demo${inv.id}`;
        db.invoices.push(inv); note(inv.customer_id, `Created invoice ${inv.number}`);
        return { invoice: invView(inv) };
      }
      const inv = db.invoices.find((x) => x.id === Number(id)); if (!inv) throw new E(404, 'Invoice not found');
      if (method === 'GET') { const v = invView(inv); v.public_url = '[link to invoice]'; v.public_html = invoiceDoc(v); return { invoice: v }; }
      if (method === 'PATCH') {
        const o = fields(true); const before = inv.status;
        if (b.items !== undefined) o.items = items(b.items);
        if (o.status === 'paid' && before !== 'paid') o.paid_at = new Date().toISOString();
        if (o.status && o.status !== 'paid') o.paid_at = null;
        Object.assign(inv, o);
        if (o.status && o.status !== before) note(inv.customer_id, `Invoice ${inv.number} marked ${o.status}`);
        return { invoice: invView(inv) };
      }
      if (method === 'DELETE') { admin(); db.invoices = db.invoices.filter((x) => x.id !== inv.id); return { ok: true }; }
      if (method === 'POST' && sub === 'send') {
        if (inv.status === 'void') throw bad('This invoice is void');
        const v = invView(inv);
        const byText = b.channel === 'text';
        const to = byText ? (v.customer_phone || 'text message') : (str(b.to, 160) || v.customer_email);
        if (!byText && !validEmail(to)) throw bad('Add a valid email address for the customer');
        if (inv.status === 'draft') inv.status = 'sent';
        inv.sent_at = stamp();
        note(inv.customer_id, `Invoice ${inv.number} ${byText ? 'texted' : 'sent'} to ${to}`);
        return { emailed: false, to, subject: `Invoice ${inv.number} from ${db.settings.company_name}`, message: str(b.message, 4000), link: '', invoice: invView(inv) };
      }
    }

    if (M('GET', 'dashboard')) {
      const t = isDate(query.get('today')) ? query.get('today') : today();
      const counts = Object.fromEntries(STAGES.map((s) => [s, 0])); const values = Object.fromEntries(STAGES.map((s) => [s, 0]));
      db.customers.forEach((c) => { counts[c.stage] += 1; values[c.stage] += c.estimated_value || 0; });
      let outstanding = 0; let overdue = 0; let paid = 0;
      db.invoices.forEach((i) => {
        const tot = totals(i.items, i.tax_rate).total;
        if (i.status === 'sent') { outstanding += tot; if (i.due_date < t) overdue += tot; } else if (i.status === 'paid' && String(i.paid_at).slice(0, 7) === t.slice(0, 7)) paid += tot;
      });
      const byTime = (a, x) => `${a.date}${a.start_time}`.localeCompare(`${x.date}${x.start_time}`);
      return {
        invoices: { outstanding: round2(outstanding), overdue: round2(overdue), paidThisMonth: round2(paid) }, counts, values,
        today: db.jobs.filter((j) => j.date === t && j.status !== 'canceled').sort(byTime).map(jobView),
        upcoming: db.jobs.filter((j) => j.date > t && j.status === 'scheduled').sort(byTime).slice(0, 8).map(jobView),
        recentLeads: db.customers.filter((c) => c.stage === 'lead').sort((a, c) => c.created_at.localeCompare(a.created_at)).slice(0, 6).map(custView),
      };
    }
    throw new E(404, 'Not found');
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { body = {}; }
    let status = 200; let payload;
    try { payload = handle(method, url.pathname, url.searchParams, body); if (method === 'POST' && !url.pathname.endsWith('/send')) status = 201; save(); }
    catch (e) { status = e.status || 500; payload = { error: e.status ? e.message : 'Something went wrong' }; if (!e.status) console.error(e); }
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
  };
})();
