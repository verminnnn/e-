import { currentSession, supabase } from './supabase-client.js';

export async function api(path, options = {}) {
  const session = await currentSession();
  if (!session?.access_token) throw new Error('Your sign-in session is missing. Please sign in again.');

  let response;
  try {
    response = await fetch('/api' + path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + session.access_token,
        ...(options.headers || {})
      },
      signal: options.signal || AbortSignal.timeout(15000)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('The request to e&Bot timed out. Check the server and try again.');
    }
    throw new Error('Could not reach the e&Bot server. Check your connection and try again.');
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || 'Request to ' + path + ' failed (' + response.status + ').');
  }
  return body;
}

export async function requireSession() {
  const client = await supabase();
  const { data: { session }, error } = await client.auth.getSession();
  if (error) throw new Error('Could not check your sign-in session: ' + error.message);
  if (!session) {
    location.replace('/login.html');
    return null;
  }
  return session;
}

export async function signOut() {
  const client = await supabase();
  await client.auth.signOut();
  location.replace('/login.html');
}

export function wireCommon() {
  document.querySelectorAll('#logout-button').forEach((button) =>
    button.addEventListener('click', signOut)
  );

  document.querySelectorAll('#theme-toggle').forEach((button) =>
    button.addEventListener('click', () => {
      document.body.classList.toggle('light');
      try {
        localStorage.setItem('ebot-theme', document.body.classList.contains('light') ? 'light' : 'dark');
      } catch {}
    })
  );

  try {
    if (localStorage.getItem('ebot-theme') === 'light') document.body.classList.add('light');
  } catch {}

  const menu = document.querySelector('#menu-toggle');
  if (menu) menu.addEventListener('click', () => document.querySelector('#sidebar')?.classList.toggle('open'));
}

export function showToast(message) {
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = message;
  document.body.append(item);
  setTimeout(() => item.remove(), 2600);
}
