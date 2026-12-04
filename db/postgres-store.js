// Queries use a trusted server-side database connection. Never expose it in the app.
function postgresStore(pool, goal) {
  async function ensureCustomer(id) {
    await pool.query('INSERT INTO public.reward_customers (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [id]);
  }
  async function getCustomer(id) {
    await ensureCustomer(id);
    const result = await pool.query('SELECT id, stamps, history FROM public.reward_customers WHERE id = $1', [id]);
    return result.rows[0];
  }
  async function stamp(id) {
    await ensureCustomer(id);
    const result = await pool.query(
      'UPDATE public.reward_customers SET stamps = stamps + 1 WHERE id = $1 AND stamps < $2 RETURNING id, stamps, history',
      [id, goal]
    );
    return result.rows[0] || null;
  }
  async function redeem(id, label) {
    await ensureCustomer(id);
    const result = await pool.query(
      'UPDATE public.reward_customers SET stamps = stamps - $2, history = array_append(history, $3) WHERE id = $1 AND stamps >= $2 RETURNING id, stamps, history',
      [id, goal, label]
    );
    return result.rows[0] || null;
  }
  return { getCustomer, stamp, redeem };
}
module.exports = postgresStore;
