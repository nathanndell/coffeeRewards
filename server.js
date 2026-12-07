// Fima Coffee House rewards - backend API
// Option 2: the shop's staff scans the customer's QR code to add a stamp / redeem.
// Uses PostgreSQL when DATABASE_URL is set, otherwise a local prototype JSON store.

const express = require('express');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { Pool } = require('pg');
const postgresStore = require('./db/postgres-store');
const { createClient } = require('@supabase/supabase-js');
const { createHash } = require('crypto');
const net = require('net');
const { postgresStaffLimit, memoryStaffLimit } = require('./db/staff-limit');

const PORT = process.env.PORT || 3000;
const requireHostedConfig = process.env.VERCEL === '1' || !!process.env.VERCEL_ENV || process.env.NODE_ENV === 'production';
const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

const DEFAULTS = { goal: 8, staffPasscode: '1234', customers: {} };

function loadStore() {
  try {
    if (!fs.existsSync(STORE_FILE)) return { ...DEFAULTS };
    const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    return { ...DEFAULTS, ...data, customers: data.customers || {} };
  } catch (e) {
    console.error('Could not read store, starting fresh:', e.message);
    return { ...DEFAULTS };
  }
}

// Vercel Functions do not have durable writable local storage. Fail closed
// rather than silently keeping rewards only in an individual function instance.
if (requireHostedConfig) {
  const required = ['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'STAFF_PASSCODE'];
  const missing = required.filter(name => !process.env[name] || !process.env[name].trim());
  if (missing.length) throw new Error(`Hosted deployment requires: ${missing.join(', ')}`);
  if (process.env.STAFF_PASSCODE.length < 8 || process.env.STAFF_PASSCODE === '1234') {
    throw new Error('Hosted deployment requires a non-default staff passcode of at least 8 characters');
  }
}
let store = requireHostedConfig ? { ...DEFAULTS, customers: {} } : loadStore();
// A database URL is server-side only. Never fall back to local storage on connection errors.
const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, max: 5 }) : null;
const database = pool ? postgresStore(pool, store.goal) : null;
const staffLimit = pool ? postgresStaffLimit(pool) : memoryStaffLimit();
const staffPasscode = process.env.STAFF_PASSCODE || store.staffPasscode;
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';
// Never accidentally expose an administrator/service-role key through public config.
function isSecretSupabaseKey(key) {
  if (key.startsWith('sb_secret_')) return true;
  try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'service_role'; }
  catch { return false; }
}
if (isSecretSupabaseKey(supabaseAnonKey)) throw new Error('SUPABASE_ANON_KEY must be a public anon or publishable key, not a secret/service-role key');
const authClient = supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const CONSENT_VERSION = 'fima-marketing-v1';


function saveStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2));
  } catch (e) {
    console.error('Could not save store:', e.message);
  }
}

const app = express();
app.use(express.json());
// Always check for a fresh worker and never let HTTP caches store private API data.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
  }
}));

function todayLabel() {
  return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getCustomer(id) {
  if (!Object.prototype.hasOwnProperty.call(store.customers, id)) {
    Object.defineProperty(store.customers, id, { value: { id, stamps: 0, history: [], createdAt: new Date().toISOString() }, writable: true, enumerable: true, configurable: true });
    saveStore();
  }
  return store.customers[id];
}

function publicView(c) {
  return { id: c.id, stamps: c.stamps, history: c.history, goal: store.goal };
}

// Serve the installed browser decoder locally; no external CDN is needed.
app.get('/assets/jsqr.js', (req, res) => res.sendFile(require.resolve('jsqr')));
app.get('/assets/supabase.js', (req, res) => res.sendFile(path.join(path.dirname(require.resolve('@supabase/supabase-js/package.json')), 'dist/umd/supabase.js')));

// Embed the iOS icon in the page so the Add to Home Screen icon loader does
// not need a separate request (which may lack a private preview's cookies).
// public/icons/apple-touch-icon.png remains the single source of truth.
const appleIcon = fs.readFileSync(path.join(__dirname, 'public/icons/apple-touch-icon.png')).toString('base64');
const indexTemplate = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const indexPage = indexTemplate.replace('href="/icons/apple-touch-icon.png"', `href="data:image/png;base64,${appleIcon}"`);
app.get('/', (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(indexPage));

app.get('/api/health', (req, res) => res.json({ ok: true, goal: store.goal }));

// Public config (no secrets).
app.get('/api/config', (req, res) => res.json({ goal: store.goal, supabaseUrl, supabaseAnonKey }));

// Only trust Vercel's forwarded client address on Vercel. Other hosts use the
// direct socket address, not user-supplied proxy headers.
function staffClientKey(req) {
  const forwarded = process.env.VERCEL === '1' ? (req.get('x-forwarded-for') || '').split(',')[0].trim() : '';
  const address = net.isIP(forwarded) ? forwarded : (process.env.VERCEL === '1' ? 'unknown-vercel-client' : req.socket.remoteAddress || 'unknown-client');
  return createHash('sha256').update(address).digest('hex');
}
async function staffAuthorized(req, res, next) {
  const valid = typeof req.body?.passcode === 'string' && req.body.passcode === staffPasscode;
  try {
    const lockedUntil = await staffLimit.check(staffClientKey(req), valid);
    // Clean up old counters occasionally; no passcodes or plaintext IPs are stored.
    if (Math.random() < 0.01) staffLimit.cleanup().catch(err => console.error('Staff limiter cleanup failed:', err.message));
    if (lockedUntil && lockedUntil > Date.now()) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000))));
      return res.status(429).json({ error: 'Too many incorrect attempts. Try again in 15 minutes.' });
    }
    if (!valid) return res.status(401).json({ error: 'Invalid staff passcode' });
    next();
  } catch (err) { next(err); }
}

app.post('/api/staff/verify', staffAuthorized, (req, res) => res.json({ ok: true }));

// Generate a QR locally instead of relying on a third-party browser script.
app.get('/api/qr/:id', async (req, res) => {
  const id = req.params.id;
  if (!id || id.length > 128) return res.status(400).json({ error: 'Invalid customer code' });
  try {
    const image = await QRCode.toBuffer(id, { type: 'png', width: 440, margin: 4 });
    res.type('png').set('Cache-Control', 'no-store').send(image);
  } catch (err) {
    console.error('Could not generate QR code:', err.message);
    res.status(500).json({ error: 'Could not generate QR code' });
  }
});

function validCustomerId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

// Only a verified Supabase session can identify the owner of a customer card.
async function customerAuthorized(req, res, next) {
  if (!authClient) return res.status(503).json({ error: 'Customer sign-in is not configured' });
  const match = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') || '');
  if (!match) return res.status(401).json({ error: 'Sign in required' });
  try {
    const { data, error } = await authClient.auth.getUser(match[1]);
    if (error) {
      if (error.status === 400 || error.status === 401 || error.status === 403) return res.status(401).json({ error: 'Invalid or expired session' });
      return res.status(503).json({ error: 'Authentication service unavailable' });
    }
    if (!data.user || !validCustomerId(data.user.id) || !data.user.email_confirmed_at) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    req.customerId = data.user.id;
    next();
  } catch (err) { next(err); }
}

function localRegister(id, optIn) {
  const created = !Object.prototype.hasOwnProperty.call(store.customers, id);
  if (created) {
    const c = getCustomer(id);
    c.marketing_opt_in = optIn;
    c.marketing_updated_at = new Date().toISOString();
    c.marketing_consent_version = CONSENT_VERSION;
    saveStore();
  }
  return { marketing_opt_in: !!store.customers[id].marketing_opt_in, created };
}

// First registration records the opt-in once. Signing in again never resets it.
app.post('/api/me/register', customerAuthorized, async (req, res, next) => {
  if (!req.body || typeof req.body.marketingConsent !== 'boolean') return res.status(400).json({ error: 'Invalid preference' });
  try {
    const preference = database ? await database.register(req.customerId, req.body.marketingConsent, CONSENT_VERSION) : localRegister(req.customerId, req.body.marketingConsent);
    res.json({ marketingConsent: preference.marketing_opt_in, created: preference.created });
  } catch (err) { next(err); }
});
app.get('/api/me', customerAuthorized, async (req, res, next) => {
  try {
    const preference = database ? await database.getPreferences(req.customerId) : (Object.prototype.hasOwnProperty.call(store.customers, req.customerId) ? { marketing_opt_in: !!store.customers[req.customerId].marketing_opt_in } : null);
    if (!preference) return res.status(404).json({ error: 'Account not registered' });
    const c = database ? await database.getCustomer(req.customerId) : getCustomer(req.customerId);
    res.json({ ...publicView(c), marketingConsent: preference.marketing_opt_in });
  } catch (err) { next(err); }
});
app.post('/api/me/marketing', customerAuthorized, async (req, res, next) => {
  if (!req.body || typeof req.body.marketingConsent !== 'boolean') return res.status(400).json({ error: 'Invalid preference' });
  try {
    let preference;
    if (database) preference = await database.setMarketing(req.customerId, req.body.marketingConsent, CONSENT_VERSION);
    else if (Object.prototype.hasOwnProperty.call(store.customers, req.customerId)) {
      const c = store.customers[req.customerId];
      c.marketing_opt_in = req.body.marketingConsent;
      c.marketing_updated_at = new Date().toISOString();
      c.marketing_consent_version = CONSENT_VERSION;
      saveStore();
      preference = { marketing_opt_in: c.marketing_opt_in };
    }
    if (!preference) return res.status(404).json({ error: 'Account not registered' });
    res.json({ marketingConsent: preference.marketing_opt_in });
  } catch (err) { next(err); }
});

// Staff lookups require the staff passcode; customer details are not public.
app.post('/api/staff/customer', staffAuthorized, async (req, res, next) => {
  const id = req.body && req.body.customerId;
  if (!validCustomerId(id)) return res.status(400).json({ error: 'Invalid customerId' });
  try {
    const c = database ? await database.getCustomer(id) : (Object.prototype.hasOwnProperty.call(store.customers, id) ? store.customers[id] : null);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    res.json(publicView(c));
  } catch (err) { next(err); }
});

// Conditional database updates make competing stamps and redemptions atomic.
app.post('/api/stamp', staffAuthorized, async (req, res, next) => {
  const id = req.body && req.body.customerId;
  if (!validCustomerId(id)) return res.status(400).json({ error: 'Invalid customerId' });
  try {
    if (database) {
      const c = await database.stamp(id);
      if (!c) {
        const existing = await database.getCustomer(id);
        return existing ? res.status(409).json({ error: 'ALREADY_FULL', ...publicView(existing) }) : res.status(404).json({ error: 'Customer not found' });
      }
      return res.json(publicView(c));
    }
    const c = Object.prototype.hasOwnProperty.call(store.customers, id) ? store.customers[id] : null;
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    if (c.stamps >= store.goal) return res.status(409).json({ error: 'ALREADY_FULL', ...publicView(c) });
    c.stamps += 1;
    saveStore();
    res.json(publicView(c));
  } catch (err) { next(err); }
});

app.post('/api/redeem', staffAuthorized, async (req, res, next) => {
  const id = req.body && req.body.customerId;
  if (!validCustomerId(id)) return res.status(400).json({ error: 'Invalid customerId' });
  try {
    if (database) {
      const c = await database.redeem(id, todayLabel());
      if (!c) {
        const existing = await database.getCustomer(id);
        return existing ? res.status(400).json({ error: 'NOT_READY', ...publicView(existing) }) : res.status(404).json({ error: 'Customer not found' });
      }
      return res.json(publicView(c));
    }
    const c = Object.prototype.hasOwnProperty.call(store.customers, id) ? store.customers[id] : null;
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    if (c.stamps < store.goal) return res.status(400).json({ error: 'NOT_READY', ...publicView(c) });
    c.stamps -= store.goal;
    c.history.push(todayLabel());
    saveStore();
    res.json(publicView(c));
  } catch (err) { next(err); }
});

app.use((err, req, res, next) => {
  console.error('Request failed:', err.message);
  res.status(500).json({ error: 'Service unavailable' });
});

// Export the handler for Vercel; only open a port when run directly.
module.exports = app;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Fima rewards server listening on port ${PORT} (${database ? 'PostgreSQL' : 'local JSON'})`));
}
