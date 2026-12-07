// Shared database-backed limits are required for serverless deployments.
// One atomic upsert serialises attempts from the same address across instances.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 15;

function postgresStaffLimit(pool) {
  return {
    async check(key, valid) {
      const result = await pool.query(`
        INSERT INTO public.staff_passcode_attempts (client_key, failures, window_started, locked_until, updated_at)
        VALUES ($1, CASE WHEN $2::boolean THEN 0 ELSE 1 END, now(), NULL, now())
        ON CONFLICT (client_key) DO UPDATE SET
          failures = CASE
            WHEN staff_passcode_attempts.locked_until > now() THEN staff_passcode_attempts.failures
            WHEN $2::boolean THEN 0
            WHEN staff_passcode_attempts.window_started <= now() - interval '15 minutes' THEN 1
            ELSE staff_passcode_attempts.failures + 1 END,
          window_started = CASE
            WHEN staff_passcode_attempts.locked_until > now() THEN staff_passcode_attempts.window_started
            WHEN $2::boolean OR staff_passcode_attempts.window_started <= now() - interval '15 minutes' THEN now()
            ELSE staff_passcode_attempts.window_started END,
          locked_until = CASE
            WHEN staff_passcode_attempts.locked_until > now() THEN staff_passcode_attempts.locked_until
            WHEN $2::boolean THEN NULL
            WHEN staff_passcode_attempts.window_started > now() - interval '15 minutes'
              AND staff_passcode_attempts.failures + 1 >= 15 THEN now() + interval '15 minutes'
            ELSE NULL END,
          updated_at = now()
        RETURNING locked_until`, [key, valid]);
      const until = result.rows[0].locked_until;
      // The database is the authority for the expiry; both clocks normally use UTC.
      return until ? new Date(until).getTime() : 0;
    },
    async cleanup() {
      await pool.query("DELETE FROM public.staff_passcode_attempts WHERE updated_at < now() - interval '1 day'");
    }
  };
}

function memoryStaffLimit(now = Date.now) {
  const entries = new Map();
  return {
    async check(key, valid) {
      const time = now();
      let state = entries.get(key);
      if (state && state.lockedUntil > time) return state.lockedUntil;
      if (!state || state.start <= time - WINDOW_MS) state = { start: time, failures: 0, lockedUntil: 0 };
      if (valid) { state = { start: time, failures: 0, lockedUntil: 0 }; }
      else if (++state.failures >= MAX_FAILURES) state.lockedUntil = time + WINDOW_MS;
      entries.set(key, state);
      return state.lockedUntil;
    },
    async cleanup() {
      const cutoff = now() - 2 * WINDOW_MS;
      for (const [key, state] of entries) if (state.start < cutoff && state.lockedUntil < now()) entries.delete(key);
    }
  };
}
module.exports = { postgresStaffLimit, memoryStaffLimit, WINDOW_MS, MAX_FAILURES };
