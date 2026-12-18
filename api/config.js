export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Nur GET ist erlaubt.' });
  }
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabasePublishableKey) {
    console.error('Missing public Supabase configuration.');
    return res.status(503).json({ error: 'Die Anmeldung ist noch nicht konfiguriert.' });
  }
  return res.status(200).json({ supabaseUrl, supabasePublishableKey });
}
