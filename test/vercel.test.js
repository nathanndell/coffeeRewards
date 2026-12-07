const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname, '..');
const entry = path.join(root, 'server.js');

function loadServer(extra) {
  const env = { ...process.env, VERCEL: '1', VERCEL_ENV: '', NODE_ENV: '', DATABASE_URL: '', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', STAFF_PASSCODE: '', ...extra };
  return spawnSync(process.execPath, ['-e', `const app = require(${JSON.stringify(entry)}); if (typeof app !== 'function') process.exit(2);`], { cwd: root, env, encoding: 'utf8', timeout: 5000 });
}

test('Vercel refuses to use local JSON or a default staff passcode', () => {
  const missing = loadServer({});
  assert.notEqual(loadServer({ VERCEL: '', NODE_ENV: 'production' }).status, 0);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /DATABASE_URL.*SUPABASE_URL.*SUPABASE_ANON_KEY.*STAFF_PASSCODE/);
  const config = { DATABASE_URL: 'postgres://example.invalid/test', SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'public-key' };
  assert.notEqual(loadServer({ ...config, STAFF_PASSCODE: '1234' }).status, 0);
  assert.notEqual(loadServer({ ...config, STAFF_PASSCODE: 'short' }).status, 0);
  assert.notEqual(loadServer({ ...config, STAFF_PASSCODE: 'a-random-passcode', SUPABASE_ANON_KEY: 'sb_secret_notpublic' }).status, 0);
  const valid = loadServer({ ...config, STAFF_PASSCODE: 'test-staff-passphrase' });
  assert.equal(valid.status, 0, valid.stderr);
});

test('Vercel bundles runtime assets and revalidates worker and manifest', () => {
  const config = require('../vercel.json');
  assert.equal(config.framework, 'express');
  for (const file of ['index.html', 'public/icons/apple-touch-icon.png', 'node_modules/jsqr/dist/jsQR.js', 'node_modules/@supabase/supabase-js/dist/umd/supabase.js']) {
    assert.ok(config.functions['server.js'].includeFiles.includes(file), file);
    assert.ok(require('node:fs').existsSync(path.join(root, file)), file);
  }
  for (const url of ['/sw.js', '/manifest.webmanifest']) {
    assert.ok(config.headers.some(header => header.source === url && header.headers.some(h => h.key === 'Cache-Control' && h.value === 'no-cache')));
  }
});
