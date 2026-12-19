const { createClient } = require('@supabase/supabase-js');

// Supabase publishable keys are intended for client-side use; they are not service-role secrets.
// Database authorization must continue to be enforced by Row Level Security (RLS).
const url = process.env.SUPABASE_URL || 'https://kwplluusppicuhcyeiuc.supabase.co';
const key = process.env.SUPABASE_PUBLISHABLE_KEY
  || process.env.SUPABASE_ANON_KEY
  || 'sb_publishable_TfTYov3oibFfOj_ibtuTsQ_Hv95UwGu';

const publicConfig = Object.freeze({ supabaseUrl: url, supabaseKey: key });
const publicClient = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false }
});

function userClient(accessToken) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
}

module.exports = { publicClient, publicConfig, userClient };
