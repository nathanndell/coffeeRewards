const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { PNG } = require('pngjs');
const jsQR = require('jsqr');

// Run a separate server and data store so tests never touch real rewards.
test('QR decodes to the customer ID and staff can stamp and redeem', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fima-test-'));
  fs.copyFileSync(path.join(__dirname, '../server.js'), path.join(tmp, 'server.js'));
  fs.copyFileSync(path.join(__dirname, '../index.html'), path.join(tmp, 'index.html'));
  fs.cpSync(path.join(__dirname, '../db'), path.join(tmp, 'db'), { recursive: true });
  const port = await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)); });
  });
  const child = spawn(process.execPath, [path.join(tmp, 'server.js')], {
    env: { ...process.env, DATABASE_URL: '', STAFF_PASSCODE: '', PORT: String(port), NODE_PATH: path.join(__dirname, '../node_modules') },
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
  const id = '8d965ac1-133c-4381-a6bc-cb6ef37d5ec0';
  const qr = await fetch(`${base}/api/qr/${id}`);
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type'), /^image\/png/);
  const png = PNG.sync.read(Buffer.from(await qr.arrayBuffer()));
  assert.equal(jsQR(new Uint8ClampedArray(png.data), png.width, png.height).data, id);
  const post = (endpoint, body) => fetch(base + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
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
});
