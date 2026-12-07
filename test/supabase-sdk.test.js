const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const http = require('node:http');

test('Supabase SDK sends an extracted magic-link token hash for verification', async t => {
  let payload;
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/auth/v1/verify') { res.writeHead(404).end(); return; }
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      payload = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'access-token', refresh_token: 'refresh-token', token_type: 'bearer', expires_in: 3600, user: { id: 'user-1', email: 'user@example.test' } }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const client = createClient(`http://127.0.0.1:${server.address().port}`, 'anon-key', { auth: { persistSession: false, autoRefreshToken: false } });
  const response = await client.auth.verifyOtp({ token_hash: 'a'.repeat(64), type: 'magiclink' });
  assert.equal(response.error, null);
  assert.equal(response.data.session.user.id, 'user-1');
  assert.equal(payload.token_hash, 'a'.repeat(64));
  assert.equal(payload.type, 'magiclink');
});
