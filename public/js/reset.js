import { supabase } from './supabase-client.js';
const client=await supabase();
const requestForm=document.querySelector('#recovery-form');
const updateForm=document.querySelector('#new-password-form');
const requestMessage=document.querySelector('#recovery-message');
const updateMessage=document.querySelector('#password-message');
const {data:{session}}=await client.auth.getSession();
if(session || location.hash.includes('access_token=')) { requestForm.classList.add('hidden'); updateForm.classList.remove('hidden'); }
requestForm.addEventListener('submit',async(e)=>{e.preventDefault();const button=requestForm.querySelector('button');button.disabled=true;try{const email=new FormData(requestForm).get('email');const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:`${location.origin}/reset.html`});if(error)throw error;requestMessage.style.color='#82dba0';requestMessage.textContent='If an account exists for that email, a reset link has been sent.';}catch(error){requestMessage.textContent=error.message;}finally{button.disabled=false;}});
updateForm.addEventListener('submit',async(e)=>{e.preventDefault();const button=updateForm.querySelector('button');button.disabled=true;try{const password=new FormData(updateForm).get('password');const {error}=await client.auth.updateUser({password});if(error)throw error;updateMessage.style.color='#82dba0';updateMessage.textContent='Password updated. You can sign in with your new password.';await client.auth.signOut();}catch(error){updateMessage.textContent=error.message;}finally{button.disabled=false;}});
