import { supabase } from './supabase-client.js';
const form = document.querySelector('#register-form');
const message = document.querySelector('#auth-message');
form.addEventListener('submit', async (event) => {
  event.preventDefault(); const button = form.querySelector('button'); button.disabled = true; message.textContent = 'Creating account…';
  try {
    const client = await supabase(); const values = new FormData(form);
    const { data, error } = await client.auth.signUp({ email: values.get('email'), password: values.get('password'), options: { data: { display_name: values.get('name') || '' } } });
    if (error) throw error;
    if (!data.session) { message.textContent = 'Account created. Check your email to confirm the account, then sign in. Disable email confirmation in Supabase Auth settings to skip this step.'; message.style.color = '#e8bf70'; button.disabled = false; return; }
    await client.from('user_profiles').upsert({ id: data.user.id, display_name: values.get('name') || '' });
    location.replace('/dashboard.html');
  } catch (error) { message.textContent = error.message; message.style.color = '#ff9999'; button.disabled = false; }
});
