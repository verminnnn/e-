const { createClient } = require('@supabase/supabase-js');

// Publishable keys are intended for clients; RLS protects all exposed data.
// A Supabase secret/service-role key is never used by this application.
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

function apiTokenClient(token) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-ebot-api-token': token } }
  });
}

module.exports = { publicClient, publicConfig, userClient, apiTokenClient };
