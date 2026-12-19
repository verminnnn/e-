import { api, requireSession, wireCommon, showToast } from './api.js';
await requireSession();wireCommon();
try{const me=await api('/me');document.querySelector('#account-email').textContent=me.user.email||'—';document.querySelector('[name="display_name"]').value=me.profile?.display_name||me.user.metadata?.display_name||'';}catch(e){showToast(e.message);}
document.querySelector('#profile-form').addEventListener('submit',async(e)=>{e.preventDefault();const message=document.querySelector('#profile-message');try{await api('/me/profile',{method:'PUT',body:JSON.stringify({display_name:new FormData(e.currentTarget).get('display_name')})});message.style.color='#82dba0';message.textContent='Profile saved.';}catch(error){message.textContent=error.message;}});
