const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { memoryStaffLimit, postgresStaffLimit, WINDOW_MS } = require('../db/staff-limit');

test('15 failed attempts cause a temporary per-address lock; success resets failures', async () => {
  let time = 1_000_000;
  const limiter = memoryStaffLimit(() => time);
  for (let i = 0; i < 14; i++) assert.equal(await limiter.check('one', false), 0);
  assert.equal(await limiter.check('two', true), 0);
  assert.equal(await limiter.check('one', false), time + WINDOW_MS);
  assert.equal(await limiter.check('one', true), time + WINDOW_MS);
  assert.equal(await limiter.check('two', true), 0);
  time += WINDOW_MS;
  assert.equal(await limiter.check('one', true), 0);
  for (let i = 0; i < 14; i++) assert.equal(await limiter.check('one', false), 0);
  assert.equal(await limiter.check('one', true), 0);
  assert.equal(await limiter.check('one', false), 0);
  time += WINDOW_MS;
  for (let i = 0; i < 14; i++) assert.equal(await limiter.check('one', false), 0);
  assert.equal(await limiter.check('one', false), time + WINDOW_MS);
});

test('database limiter shares state across instances and fails closed when database fails', async () => {
  const pool = new PGlite();
  await pool.exec(`CREATE TABLE public.staff_passcode_attempts (client_key text primary key, failures integer not null, window_started timestamptz not null, locked_until timestamptz, updated_at timestamptz not null)`);
  const a = postgresStaffLimit(pool), b = postgresStaffLimit(pool);
  for (let i = 0; i < 14; i++) assert.equal(await (i % 2 ? a : b).check('client', false), 0);
  const until = await b.check('client', false);
  assert.ok(until > Date.now());
  assert.equal(await a.check('client', true), until);
  assert.equal(await b.check('other', true), 0);
  const concurrent = await Promise.all(Array.from({ length: 20 }, () => a.check('concurrent', false)));
  assert.equal(concurrent.filter(value => value === 0).length, 14);
  assert.equal(concurrent.filter(value => value > Date.now()).length, 6);
  await pool.query("UPDATE public.staff_passcode_attempts SET window_started = now() - interval '31 minutes', locked_until = now() - interval '1 second' WHERE client_key = 'client'");
  assert.equal(await b.check('client', true), 0);
  for (let i = 0; i < 14; i++) assert.equal(await a.check('client', false), 0);
  assert.equal(await b.check('client', true), 0);
  assert.equal(await a.check('client', false), 0);
  await pool.close();
  const broken = postgresStaffLimit({ query: async () => { throw new Error('database unavailable'); } });
  await assert.rejects(broken.check('client', true), /database unavailable/);
});
