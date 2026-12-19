import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm';

let clientPromise;
export async function supabase() {
  if (!clientPromise) clientPromise = (async () => {
    const response = await fetch('/api/config');
    if (!response.ok) throw new Error('Could not load app configuration.');
    const config = await response.json();
    return createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  })();
  return clientPromise;
}

export async function currentSession() {
  const client = await supabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session;
}
