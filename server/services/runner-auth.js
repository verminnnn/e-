const { createHash } = require('node:crypto');
const { publicConfig } = require('./supabase');

async function authenticateRunnerToken(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 200) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const url = new URL('/rest/v1/runner_devices', publicConfig.supabaseUrl);
  url.searchParams.set('select', 'id,user_id,device_id,device_name');
  url.searchParams.set('token_hash', `eq.${tokenHash}`);
  url.searchParams.set('revoked_at', 'is.null');

  const response = await fetch(url, {
    headers: {
      apikey: publicConfig.supabaseKey,
      'x-ebot-runner-token': token,
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    const details = await response.text().catch(() => '');
    throw new Error(`Runner authentication lookup failed (${response.status}): ${details.slice(0, 240)}`);
  }
  const rows = await response.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

module.exports = { authenticateRunnerToken };
