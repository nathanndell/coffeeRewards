const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { PNG } = require('pngjs');
const jsQR = require('jsqr');

// Run a separate server and data store so tests never touch real rewards.
test('QR decodes to the customer ID and staff can stamp and redeem', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fima-test-'));
  fs.copyFileSync(path.join(__dirname, '../server.js'), path.join(tmp, 'server.js'));
  fs.copyFileSync(path.join(__dirname, '../index.html'), path.join(tmp, 'index.html'));
  fs.cpSync(path.join(__dirname, '../db'), path.join(tmp, 'db'), { recursive: true });
  fs.cpSync(path.join(__dirname, '../public'), path.join(tmp, 'public'), { recursive: true });
  const port = await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)); });
  });
  // Local fake Supabase Auth validates the server's token handling without external credentials.
  const authServer = http.createServer((req, res) => {
    const users = { 'Bearer user-one': '8d965ac1-133c-4381-a6bc-cb6ef37d5ec0', 'Bearer user-two': 'other-user', 'Bearer user-three': 'unknown-test-card' };
    const user = users[req.headers.authorization];
    res.setHeader('Content-Type', 'application/json');
    if (req.url !== '/auth/v1/user' || !user) { res.statusCode = 401; return res.end(JSON.stringify({ message: 'Invalid token' })); }
    res.end(JSON.stringify({ id: user, email: 'customer@example.test', email_confirmed_at: '2025-01-01T00:00:00Z' }));
  });
  await new Promise(resolve => authServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => authServer.close(resolve)));
  const child = spawn(process.execPath, [path.join(tmp, 'server.js')], {
    env: { ...process.env, VERCEL: '', VERCEL_ENV: '', NODE_ENV: '', DATABASE_URL: '', STAFF_PASSCODE: '', SUPABASE_URL: `http://127.0.0.1:${authServer.address().port}`, SUPABASE_ANON_KEY: 'public-test-key', PORT: String(port), NODE_PATH: path.join(__dirname, '../node_modules') },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill();
      await new Promise(resolve => child.once('exit', resolve));
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 5000);
    child.stdout.once('data', () => { clearTimeout(timer); resolve(); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited: ${code}`)); });
  });
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(base + '/');
  const html = await page.text();
  assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/);
  assert.match(page.headers.get('cache-control'), /no-cache/);
  const iconData = html.match(/rel="apple-touch-icon" sizes="180x180" href="data:image\/png;base64,([^"]+)"/);
  assert.ok(iconData, 'the iOS icon must be embedded in the page');
  const iconFile = fs.readFileSync(path.join(tmp, 'public/icons/apple-touch-icon.png'));
  assert.deepEqual(Buffer.from(iconData[1], 'base64'), iconFile);
  const manifestResponse = await fetch(base + '/manifest.webmanifest');
  assert.equal(manifestResponse.status, 200);
  assert.match(manifestResponse.headers.get('content-type'), /manifest\+json|application\/json/);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const response = await fetch(base + icon.src);
    assert.equal(response.status, 200);
    const image = PNG.sync.read(Buffer.from(await response.arrayBuffer()));
    assert.equal(`${image.width}x${image.height}`, icon.sizes);
  }
  const sdk = await fetch(base + '/assets/supabase.js');
  assert.equal(sdk.status, 200);
  assert.match(await sdk.text(), /supabase/);
  const decoder = await fetch(base + '/assets/jsqr.js');
  assert.equal(decoder.status, 200);
  assert.match(await decoder.text(), /jsQR/);
  const worker = await fetch(base + '/sw.js');
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('cache-control'), /no-cache/);
  assert.equal((await fetch(base + '/offline.html')).status, 200);
  const id = '8d965ac1-133c-4381-a6bc-cb6ef37d5ec0';
  assert.match((await fetch(`${base}/api/me`)).headers.get('cache-control'), /no-store/);
  const authPost = (endpoint, token, body) => fetch(base + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body)
  });
  const authGet = (endpoint, token) => fetch(base + endpoint, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await fetch(base + '/api/me')).status, 401);
  assert.equal((await authGet('/api/me', 'invalid')).status, 401);
  assert.equal((await fetch(`${base}/api/customer/${id}`)).status, 404);
  assert.equal((await authGet('/api/me', 'user-one')).status, 404);
  let registration = await authPost('/api/me/register', 'user-one', { marketingConsent: true });
  let registered = await registration.json();
  assert.equal(registered.marketingConsent, true);
  assert.equal(registered.created, true);
  registration = await authPost('/api/me/register', 'user-one', { marketingConsent: false });
  registered = await registration.json();
  assert.equal(registered.marketingConsent, true, 'returning sign-in must not change consent');
  assert.equal(registered.created, false);
  assert.equal((await authPost('/api/me/marketing', 'user-one', { marketingConsent: false })).status, 200);
  assert.equal((await authGet('/api/me', 'user-one')).status, 200);
  assert.equal((await (await authGet('/api/me', 'user-one')).json()).marketingConsent, false);
  assert.equal((await authGet('/api/me', 'user-two')).status, 404);
  assert.equal((await authPost('/api/me/register', 'user-two', { marketingConsent: false })).status, 200);
  assert.equal((await (await authGet('/api/me', 'user-two')).json()).id, 'other-user');
  assert.equal((await (await authGet('/api/me', 'user-two')).json()).stamps, 0);
  assert.equal((await authPost('/api/me/marketing', 'user-two', { marketingConsent: 'true' })).status, 400);
  const qr = await fetch(`${base}/api/qr/${id}`);
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type'), /^image\/png/);
  const png = PNG.sync.read(Buffer.from(await qr.arrayBuffer()));
  assert.equal(jsQR(new Uint8ClampedArray(png.data), png.width, png.height).data, id);
  const post = (endpoint, body) => fetch(base + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const unknown = 'unknown-test-card';
  for (const route of ['/api/staff/customer', '/api/stamp', '/api/redeem']) {
    assert.equal((await post(route, { customerId: unknown, passcode: '1234' })).status, 404, route);
  }
  const disk = JSON.parse(fs.readFileSync(path.join(tmp, 'data/store.json'), 'utf8'));
  assert.equal(Object.hasOwn(disk.customers, unknown), false, 'unknown staff codes must not create cards');
  const firstRegistration = await (await authPost('/api/me/register', 'user-three', { marketingConsent: true })).json();
  assert.equal(firstRegistration.created, true);
  assert.equal(firstRegistration.marketingConsent, true, 'lookup must not interfere with future consent');
  assert.equal((await post('/api/staff/customer', { customerId: id, passcode: 'wrong' })).status, 401);
  assert.equal((await post('/api/staff/customer', { customerId: id, passcode: '1234' })).status, 200);
  assert.equal((await post('/api/staff/verify', { passcode: 'wrong' })).status, 401);
  assert.equal((await post('/api/staff/verify', { passcode: '1234' })).status, 200);
  assert.equal((await post('/api/stamp', { customerId: id, passcode: 'wrong' })).status, 401);
  assert.equal((await post('/api/redeem', { customerId: id, passcode: '1234' })).status, 400);
  for (let i = 1; i <= 8; i++) {
    const response = await post('/api/stamp', { customerId: id, passcode: '1234' });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).stamps, i);
  }
  assert.equal((await post('/api/stamp', { customerId: id, passcode: '1234' })).status, 409);
  const redeemed = await post('/api/redeem', { customerId: id, passcode: '1234' });
  assert.equal(redeemed.status, 200);
  const customer = await redeemed.json();
  assert.equal(customer.stamps, 0);
  assert.equal(customer.history.length, 1);
  // Wrong passcodes on any staff endpoint contribute to the same limit.
  for (let i = 1; i <= 14; i++) {
    const route = ['/api/staff/verify', '/api/staff/customer', '/api/stamp', '/api/redeem'][i % 4];
    assert.equal((await post(route, { customerId: id, passcode: 'wrong' })).status, 401);
  }
  const limited = await post('/api/staff/verify', { passcode: 'wrong' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  for (const route of ['/api/staff/verify', '/api/staff/customer', '/api/stamp', '/api/redeem']) {
    assert.equal((await post(route, { customerId: id, passcode: '1234' })).status, 429, route);
  }
});
