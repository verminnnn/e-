import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm';

let clientPromise;

export async function supabase() {
  if (!clientPromise) {
    clientPromise = (async () => {
      let response;
      try {
        response = await fetch('/api/config', { signal: AbortSignal.timeout(12000) });
      } catch (error) {
        if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
          throw new Error('Loading e&Bot configuration timed out. Try refreshing the page.');
        }
        throw new Error('Could not reach e&Bot to load its configuration.');
      }
      if (!response.ok) throw new Error('Could not load app configuration (' + response.status + ').');
      const config = await response.json();
      if (!config.supabaseUrl || !config.supabaseKey) {
        throw new Error('The e&Bot server returned incomplete Supabase configuration.');
      }
      return createClient(config.supabaseUrl, config.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
    })().catch((error) => {
      // Permit a later call to retry after a temporary connection failure.
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

export async function currentSession() {
  const client = await supabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session;
}
