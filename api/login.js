import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createLoginHandler, trustedClientIp } from '../lib/login.js';

export default async function handler(req, res) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_SERVICE_ROLE_KEY: secret, LOGIN_RATE_LIMIT_SECRET: salt } = process.env;
  if (!url || !key || !secret || !salt) {
    console.error('Missing server authentication configuration.');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'Die Anmeldung ist noch nicht konfiguriert.' });
  }
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  return createLoginHandler({
    admin: createClient(url, secret, options),
    createAuthClient: () => createClient(url, key, options),
    hashKey: value => createHmac('sha256', salt).update(value).digest('hex'),
    clientIp: trustedClientIp,
  })(req, res);
}
