// Fima Coffee House rewards - backend API
// Option 2: the shop's staff scans the customer's QR code to add a stamp / redeem.
// MVP data store is a JSON file (swap for a real DB later; the API stays the same).

const express = require('express');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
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

let store = loadStore();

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

function todayLabel() {
  return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getCustomer(id) {
  if (!store.customers[id]) {
    store.customers[id] = { id, stamps: 0, history: [], createdAt: new Date().toISOString() };
    saveStore();
  }
  return store.customers[id];
}

function publicView(c) {
  return { id: c.id, stamps: c.stamps, history: c.history, goal: store.goal };
}

// Serve the single-page frontend.
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.get('/api/health', (req, res) => res.json({ ok: true, goal: store.goal }));

// Public config (no secrets).
app.get('/api/config', (req, res) => res.json({ goal: store.goal }));

// Verify a staff passcode (used by the staff sign-in screen).
app.post('/api/staff/verify', (req, res) => {
  const passcode = req.body && req.body.passcode;
  if (passcode !== store.staffPasscode) {
    return res.status(401).json({ error: 'Invalid staff passcode' });
  }
  res.json({ ok: true });
});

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

// Fetch a customer (auto-created on first scan).
app.get('/api/customer/:id', (req, res) => {
  const c = getCustomer(String(req.params.id));
  res.json(publicView(c));
});

// Staff authorisation: passcode must accompany mutating requests.
function staffAuthorized(req, res) {
  const passcode = req.body && req.body.passcode;
  if (passcode !== store.staffPasscode) {
    res.status(401).json({ error: 'Invalid staff passcode' });
    return false;
  }
  return true;
}

// Add a stamp for a customer.
app.post('/api/stamp', (req, res) => {
  if (!staffAuthorized(req, res)) return;
  const id = req.body && req.body.customerId;
  if (!id) return res.status(400).json({ error: 'Missing customerId' });
  const c = getCustomer(id);
  if (c.stamps >= store.goal) {
    return res.status(409).json({ error: 'ALREADY_FULL', ...publicView(c) });
  }
  c.stamps += 1;
  saveStore();
  res.json(publicView(c));
});

// Redeem a free coffee for a customer.
app.post('/api/redeem', (req, res) => {
  if (!staffAuthorized(req, res)) return;
  const id = req.body && req.body.customerId;
  if (!id) return res.status(400).json({ error: 'Missing customerId' });
  const c = getCustomer(id);
  if (c.stamps < store.goal) {
    return res.status(400).json({ error: 'NOT_READY', ...publicView(c) });
  }
  c.stamps -= store.goal;
  c.history.push(todayLabel());
  saveStore();
  res.json(publicView(c));
});

app.listen(PORT, () => console.log(`Fima rewards server listening on http://localhost:${PORT}`));
