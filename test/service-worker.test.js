const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('service worker serves an offline message only for failed page navigation, never caches API data', async () => {
  const script = fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8');
  const handlers = {};
  const cached = [];
  const offline = { content: 'offline message' };
  const self = {
    location: { origin: 'https://example.test' },
    clients: { claim: async () => {} },
    addEventListener: (name, handler) => { handlers[name] = handler; }
  };
  const caches = {
    open: async () => ({ add: async url => cached.push(url) }),
    keys: async () => ['fima-offline-old', 'unrelated-cache'],
    delete: async key => cached.push(`deleted:${key}`),
    match: async url => url === '/offline.html' ? offline : undefined
  };
  vm.runInNewContext(script, { self, caches, URL, Promise, fetch: async () => { throw new Error('offline'); } });
  let pending;
  handlers.install({ waitUntil: p => { pending = p; } });
  await pending;
  assert.deepEqual(cached, ['/offline.html']);
  handlers.activate({ waitUntil: p => { pending = p; } });
  await pending;
  assert.ok(cached.includes('deleted:fima-offline-old'));
  assert.ok(!cached.includes('deleted:unrelated-cache'));
  let response;
  const event = (url, mode = 'navigate', method = 'GET') => ({ request: { url, mode, method }, respondWith: p => { response = p; } });
  handlers.fetch(event('https://example.test/'));
  assert.equal(await response, offline);
  for (const request of [event('https://example.test/api/customer/id'), event('https://example.test/api/stamp', 'cors', 'POST'), event('https://example.test/icons/icon-192.png', 'no-cors'), event('https://other.test/')]) {
    response = undefined;
    handlers.fetch(request);
    assert.equal(response, undefined);
  }
});
