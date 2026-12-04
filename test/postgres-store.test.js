const { test } = require('node:test');
const assert = require('node:assert/strict');
const { newDb, DataType } = require('pg-mem');
const postgresStore = require('../db/postgres-store');

test('PostgreSQL adapter creates a customer and applies stamp and redemption limits', async () => {
  const db = newDb();
  db.public.registerFunction({ name: 'array_append', args: [db.public.getType('text').asArray(), DataType.text], returns: db.public.getType('text').asArray(), implementation: (a, item) => [...a, item] });
  db.public.none(`CREATE TABLE reward_customers (id text primary key, stamps integer not null default 0, history text[] not null default ARRAY[]::text[])`);
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  const store = postgresStore(pool, 8);
  try {
    const id = 'test-customer';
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
