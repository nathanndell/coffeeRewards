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
  async function register(id, optIn, version) {
    const inserted = await pool.query(
      'INSERT INTO public.reward_customers (id, marketing_opt_in, marketing_updated_at, marketing_consent_version) VALUES ($1, $2, now(), $3) ON CONFLICT DO NOTHING RETURNING id',
      [id, optIn, version]
    );
    return { ...await getPreferences(id), created: inserted.rows.length > 0 };
  }
  async function getPreferences(id) {
    const result = await pool.query('SELECT marketing_opt_in FROM public.reward_customers WHERE id = $1', [id]);
    return result.rows[0] || null;
  }
  async function setMarketing(id, optIn, version) {
    const result = await pool.query(
      'UPDATE public.reward_customers SET marketing_opt_in = $2, marketing_updated_at = now(), marketing_consent_version = $3 WHERE id = $1 RETURNING marketing_opt_in',
      [id, optIn, version]
    );
    return result.rows[0] || null;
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
  return { getCustomer, register, getPreferences, setMarketing, stamp, redeem };
}
module.exports = postgresStore;
