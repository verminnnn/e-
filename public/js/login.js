import { supabase } from './supabase-client.js';
const form = document.querySelector('#login-form');
const message = document.querySelector('#auth-message');
form.addEventListener('submit', async (event) => {
  event.preventDefault(); const button = form.querySelector('button'); button.disabled = true; message.textContent = 'Signing in…'; message.style.color = '';
  try {
    const client = await supabase(); const values = new FormData(form);
    const { data, error } = await client.auth.signInWithPassword({ email: values.get('email'), password: values.get('password') });
    if (error) throw error;
    await client.from('user_profiles').upsert({ id: data.user.id, display_name: data.user.user_metadata?.display_name || '' });
    location.replace('/dashboard.html');
  } catch (error) { message.textContent = error.message; message.style.color = '#ff9999'; button.disabled = false; }
});
