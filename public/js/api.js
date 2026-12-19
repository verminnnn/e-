import { currentSession, supabase } from './supabase-client.js';

export async function api(path, options = {}) {
  const session = await currentSession();
  if (!session?.access_token) throw new Error('Please sign in again.');
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, ...(options.headers || {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body;
}

export async function requireSession() {
  const client = await supabase();
  const { data: { session } } = await client.auth.getSession();
  if (!session) { location.replace('/login.html'); return null; }
  return session;
}

export async function signOut() {
  const client = await supabase();
  await client.auth.signOut();
  location.replace('/login.html');
}

export function wireCommon() {
  document.querySelectorAll('#logout-button').forEach((button) => button.addEventListener('click', signOut));
  document.querySelectorAll('#theme-toggle').forEach((button) => button.addEventListener('click', () => {
    document.body.classList.toggle('light');
    localStorage.setItem('ebot-theme', document.body.classList.contains('light') ? 'light' : 'dark');
  }));
  if (localStorage.getItem('ebot-theme') === 'light') document.body.classList.add('light');
  const menu = document.querySelector('#menu-toggle');
  if (menu) menu.addEventListener('click', () => document.querySelector('#sidebar')?.classList.toggle('open'));
}

export function showToast(message) {
  const item = document.createElement('div');
  item.className = 'toast'; item.textContent = message;
  document.body.append(item); setTimeout(() => item.remove(), 2600);
}
