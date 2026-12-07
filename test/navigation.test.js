const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Staff opens sign-in from either customer tab without changing the selected tab', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const nav = html.match(/<nav\b[\s\S]*?<\/nav>/)[0];
  assert.ok(nav.indexOf('data-tab="card"') < nav.indexOf('data-tab="rewards"'));
  assert.ok(nav.indexOf('data-tab="rewards"') < nav.indexOf('id="staffbtn"'));
  const element = () => ({ style: { setProperty() {} }, dataset: {}, setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; }, addEventListener() {}, querySelector() { return null; }, showModal() { this.open = true; }, close() { this.open = false; } });
  const elements = {};
  const get = id => elements[id] || (elements[id] = element());
  const card = element(); card.dataset.tab = 'card';
  const rewards = element(); rewards.dataset.tab = 'rewards';
  const context = {
    document: { getElementById: get, documentElement: { style: { setProperty() {} } }, querySelectorAll: () => [card, rewards] },
    localStorage: { getItem: () => 'test-id' },
    window: { location: { hash: '' } }, URLSearchParams, navigator: {}, fetch: () => new Promise(() => {}), setInterval() {}, setTimeout() {}, console
  };
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script, context);
  assert.equal(card['aria-current'], 'page');
  get('staffbtn').onclick();
  assert.equal(get('stafflogin').open, true);
  assert.equal(card['aria-current'], 'page');
  get('stafflogincancel').onclick();
  rewards.onclick();
  assert.equal(rewards['aria-current'], 'page');
  get('staffbtn').onclick();
  assert.equal(get('stafflogin').open, true);
  assert.equal(rewards['aria-current'], 'page');
});
