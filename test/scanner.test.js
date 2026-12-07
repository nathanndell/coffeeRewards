const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const QRCode = require('qrcode');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');

function setupScanner({ getUserMedia, frame }) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const events = {};
  const elements = {};
  const element = id => ({
    style: { setProperty() {} }, dataset: {}, textContent: '', value: '',
    setAttribute() {}, removeAttribute() {}, querySelector() { return null; }, appendChild() {},
    addEventListener(name, fn) { events[id + ':' + name] = fn; },
    showModal() { this.open = true; }, close() { this.open = false; if (events[id + ':close']) events[id + ':close'](); }
  });
  const get = id => elements[id] || (elements[id] = element(id));
  const video = { ...element('video'), videoWidth: frame.width, videoHeight: frame.height, readyState: 2, play: async () => {} };
  const canvas = { getContext: () => ({ drawImage() {}, getImageData: () => frame }) };
  const requested = [];
  const context = {
    document: {
      getElementById: get, documentElement: { style: { setProperty() {} } },
      querySelectorAll: () => [], createElement: name => name === 'video' ? video : canvas
    },
    window: { jsQR, location: { hash: '' } }, URLSearchParams, navigator: { mediaDevices: { getUserMedia } },
    localStorage: { getItem: () => 'local-customer' },
    fetch: async url => { requested.push(url); return { ok: true, json: async () => ({ stamps: 0, goal: 8, history: [] }) }; },
    setInterval() {}, setTimeout, clearTimeout, console
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  return { get, requested };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('scanner decodes a real QR frame without BarcodeDetector and stops the camera', async () => {
  const id = '8d965ac1-133c-4381-a6bc-cb6ef37d5ec0';
  const image = PNG.sync.read(await QRCode.toBuffer(id, { width: 440 }));
  const frame = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  let stopped = 0;
  const app = setupScanner({ frame, getUserMedia: async () => ({ getTracks: () => [{ stop() { stopped++; } }] }) });
  app.get('staffcam').onclick();
  await flush();
  assert.equal(app.get('staffcode').value, id);
  assert.ok(app.requested.includes('/api/staff/customer'));
  assert.equal(stopped, 1);
  assert.equal(app.get('staffcam').textContent, 'Start camera scan');
});

test('closing staff while permission is pending stops a late-arriving stream', async () => {
  let allow;
  let stopped = 0;
  const app = setupScanner({ frame: { width: 1, height: 1, data: new Uint8ClampedArray(4) }, getUserMedia: () => new Promise(resolve => { allow = resolve; }) });
  app.get('staffcam').onclick();
  app.get('staff').close();
  allow({ getTracks: () => [{ stop() { stopped++; } }] });
  await flush();
  assert.equal(stopped, 1);
  assert.equal(app.get('staffcam').textContent, 'Start camera scan');
});
