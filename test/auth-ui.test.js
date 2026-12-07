const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(initialSession = null, initialPreference = undefined, hash = '') {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const elements = {};
  function element(id) {
    return elements[id] || (elements[id] = {
      style: { setProperty() {} }, dataset: {}, hidden: false, checked: false, value: '', textContent: '',
      addEventListener() {}, setAttribute() {}, removeAttribute() {}, querySelector() { return null; },
      showModal() { this.open = true; }, close() { this.open = false; }, focus() {}
    });
  }
  const storage = new Map();
  const localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  const customer = { id: 'auth-user-id', email: 'user@example.test' };
  let session = initialSession;
  let preference = initialPreference;
  const requests = [];
  const client = { auth: {
    onAuthStateChange() {},
    getSession: async () => ({ data: { session } }),
    signInWithOtp: async params => { requests.push({ otp: params }); return { error: null }; },
    verifyOtp: async params => {
      requests.push({ verify: params });
      if (params.token_hash !== 'a'.repeat(64)) return { error: new Error('Invalid code') };
      session = { access_token: 'verified-token', user: customer };
      return { data: { session }, error: null };
    },
    signOut: async () => { session = null; return { error: null }; }
  } };
  async function fetch(url, options = {}) {
    if (url === '/api/config') return { ok: true, json: async () => ({ supabaseUrl: 'https://example.test', supabaseAnonKey: 'anon-key' }) };
    requests.push({ url, options });
    assert.equal(options.headers.Authorization, 'Bearer verified-token');
    let body = options.body ? JSON.parse(options.body) : {};
    if (url === '/api/me/register') { const created = preference === undefined; if (created) preference = body.marketingConsent; return { ok: true, json: async () => ({ marketingConsent: preference, created }) }; }
    if (url === '/api/me/marketing') { preference = body.marketingConsent; return { ok: true, json: async () => ({ marketingConsent: preference }) }; }
    if (url === '/api/me') return { ok: true, json: async () => ({ id: customer.id, stamps: 3, goal: 8, history: [], marketingConsent: preference }) };
    throw new Error('Unexpected request');
  }
  const context = {
    document: { getElementById: element, documentElement: { style: { setProperty() {} } }, querySelectorAll: () => [] },
    window: { supabase: { createClient: () => client }, location: { origin: 'https://app.example.test', hash, pathname: '/', search: '' }, history: { replaceState() {} } }, navigator: {}, localStorage, fetch, setTimeout, clearTimeout, setInterval() {}, URL, URLSearchParams, console
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  return { context, element, requests, preference: () => preference };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const event = { preventDefault() {} };

test('email-link verification saves consent, restores the card and permits withdrawal', async () => {
  const app = setup();
  await flush();
  assert.equal(app.element('authscreen').hidden, false);
  assert.equal(app.element('marketingoptin').checked, false);
  app.element('emailinput').value = 'user@example.test';
  app.element('marketingoptin').checked = true;
  await app.element('emailform').onsubmit(event);
  assert.equal(app.element('codeform').hidden, false);
  assert.equal(app.requests.find(r => r.otp).otp.options.emailRedirectTo, 'https://app.example.test/');
  app.element('otpinput').value = 'https://wrong.example/auth/v1/verify?token=' + 'a'.repeat(64) + '&type=magiclink';
  await app.element('codeform').onsubmit(event);
  assert.equal(app.element('authscreen').hidden, false, 'invalid OTP must not unlock the card');
  assert.equal(app.requests.filter(r => r.verify).length, 0, 'do not send tokens from untrusted hosts');
  app.element('otpinput').value = 'https://example.test/auth/v1/verify?token=' + 'a'.repeat(64) + '&type=magiclink';
  await app.element('codeform').onsubmit(event);
  assert.equal(app.element('authscreen').hidden, true);
  assert.equal(app.element('app').hidden, false);
  assert.equal(app.context.CID, 'auth-user-id');
  assert.equal(app.preference(), true);
  app.context.openPreferences();
  assert.equal(app.element('prefmarketing').checked, true);
  app.element('prefmarketing').checked = false;
  await app.element('savepreferences').onclick();
  assert.equal(app.preference(), false);
  await app.context.signOut();
  assert.equal(app.element('authscreen').hidden, false);
  assert.equal(app.context.CID, null);
});

test('a remembered session opens the account without asking for an email again', async () => {
  const session = { access_token: 'verified-token', user: { id: 'auth-user-id', email: 'user@example.test' } };
  const app = setup(session, false);
  await flush(); await flush();
  assert.equal(app.element('authscreen').hidden, true);
  assert.equal(app.context.CID, 'auth-user-id');
  assert.equal(app.preference(), false, 'no pending signup consent means opt-out');
});


test('a link opened in a separate browser asks a new customer to choose marketing preferences again', async () => {
  const session = { access_token: 'verified-token', user: { id: 'auth-user-id', email: 'user@example.test' } };
  const app = setup(session);
  await flush(); await flush();
  assert.equal(app.element('authscreen').hidden, true);
  assert.equal(app.preference(), false);
  assert.equal(app.element('preferences').open, true);
  assert.equal(app.element('prefmarketing').checked, false);
});

test('an expired link shows a useful sign-in error', async () => {
  const app = setup(null, undefined, '#error=access_denied&error_code=otp_expired');
  await flush();
  assert.match(app.element('authmessage').textContent, /expired or was already used/);
});
