import { isIP } from 'node:net';
import { normalizeUsername, normalizeWorkEmail } from './policy.js';

export function trustedClientIp(req, onVercel = process.env.VERCEL === '1') {
  const value = onVercel ? req.headers['x-vercel-forwarded-for'] : req.socket?.remoteAddress;
  if (typeof value !== 'string' || !isIP(value)) throw new Error('Client IP unavailable');
  return value;
}

export function createLoginHandler({ admin, createAuthClient, hashKey, clientIp }) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Nur POST ist erlaubt.' });
    }
    let username, password;
    try {
      username = normalizeUsername(req.body?.username);
      password = req.body?.password;
      if (typeof password !== 'string' || password.length < 1 || password.length > 128) {
        throw new TypeError('Ungueltiges Passwort.');
      }
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return res.status(400).json({ error: error.message });
    }
    const denied = () => res.status(401).json({ error: 'Anmeldung nicht moeglich. Zugangsdaten und E-Mail-Bestaetigung pruefen.' });
    try {
      for (const [key, limit] of [[`ip:${clientIp(req)}`, 100], [`username:${username}`, 10]]) {
        const result = await admin.rpc('consume_login_attempt', { p_key: hashKey(key), p_limit: limit });
        if (result.error) throw new Error('Throttle service unavailable');
        if (!result.data) {
          res.setHeader('Retry-After', '900');
          return res.status(429).json({ error: 'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.' });
        }
      }
      const lookup = await admin.rpc('resolve_login_email', { p_username: username });
      if (lookup.error) throw new Error('Account lookup unavailable');
      if (!lookup.data) return denied();
      try { normalizeWorkEmail(lookup.data); } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        return denied();
      }
      const { data, error } = await createAuthClient().auth.signInWithPassword({ email: lookup.data, password });
      if (error) {
        if (error.status === 429) return res.status(429).json({ error: 'Zu viele Anmeldeversuche. Bitte spaeter erneut versuchen.' });
        if (error.status >= 500 || !error.status) throw new Error('Auth service unavailable');
        return denied();
      }
      if (!data.user?.email_confirmed_at || !data.session) return denied();
      normalizeWorkEmail(data.user.email);
      return res.status(200).json({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
    } catch {
      console.error('Login service failed; no credentials logged.');
      return res.status(503).json({ error: 'Anmeldung derzeit nicht erreichbar. Bitte erneut versuchen.' });
    }
  };
}
