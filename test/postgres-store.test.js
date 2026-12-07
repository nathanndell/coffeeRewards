const { test } = require('node:test');
const assert = require('node:assert/strict');
const { newDb, DataType } = require('pg-mem');
const postgresStore = require('../db/postgres-store');

test('PostgreSQL adapter creates a customer and applies stamp and redemption limits', async () => {
  const db = newDb();
  db.public.registerFunction({ name: 'array_append', args: [db.public.getType('text').asArray(), DataType.text], returns: db.public.getType('text').asArray(), implementation: (a, item) => [...a, item] });
  db.public.none(`CREATE TABLE reward_customers (id text primary key, stamps integer not null default 0, history text[] not null default ARRAY[]::text[], marketing_opt_in boolean not null default false, marketing_updated_at timestamptz, marketing_consent_version text)`);
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  const store = postgresStore(pool, 8);
  try {
    const newId = 'new-account';
    const first = await store.register(newId, true, 'fima-marketing-v1');
    assert.equal(first.marketing_opt_in, true);
    assert.equal(first.created, true);
    const returning = await store.register(newId, false, 'fima-marketing-v1');
    assert.equal(returning.marketing_opt_in, true);
    assert.equal(returning.created, false);
    assert.equal((await store.setMarketing(newId, false, 'fima-marketing-v1')).marketing_opt_in, false);
    assert.equal((await store.register(newId, true, 'fima-marketing-v1')).marketing_opt_in, false);
    assert.equal(await store.setMarketing('unknown', true, 'fima-marketing-v1'), null);
    const id = 'test-customer';
    assert.equal(await store.getCustomer(id), null);
    assert.equal(await store.stamp(id), null);
    assert.equal(await store.redeem(id, 'test date'), null);
    assert.equal(await store.getCustomer(id), null);
    assert.equal((await store.register(id, true, 'fima-marketing-v1')).marketing_opt_in, true);
    assert.equal((await store.getCustomer(id)).stamps, 0);
    assert.equal(await store.redeem(id, 'test date'), null);
    for (let i = 1; i <= 8; i++) assert.equal((await store.stamp(id)).stamps, i);
    assert.equal(await store.stamp(id), null);
    const redeemed = await store.redeem(id, 'test date');
    assert.equal(redeemed.stamps, 0);
    assert.deepEqual(redeemed.history, ['test date']);
    assert.equal(await store.redeem(id, 'test date'), null);
  } finally { await pool.end(); }
});
