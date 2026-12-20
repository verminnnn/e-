import { api, requireSession, wireCommon, showToast } from './api.js';
await requireSession(); wireCommon();
const projectId = new URLSearchParams(location.search).get('id');
const $ = (selector) => document.querySelector(selector);
let project, files = [], activePath = null, editor = null, dirty = false, envVariables = [];
const output = $('#console-output');
function esc(value='') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function logLine(text, stream='system') { const line = document.createElement('div'); line.className = `console-line ${stream === 'stderr' ? 'stderr' : stream === 'system' ? 'system' : ''}`; line.textContent = text; output.append(line); output.scrollTop = output.scrollHeight; }
function chatLine(role, text) { const messages = $('#chat-messages'); const item = document.createElement('div'); item.className = `chat-message ${role}`; const sender = document.createElement('span'); sender.textContent = role === 'user' ? 'You' : role === 'bot' ? (project?.name || 'Bot') : 'e&Bot'; const body = document.createElement('p'); body.textContent = String(text); item.append(sender, body); messages.append(item); messages.scrollTop = messages.scrollHeight; }
function setDirty(value) { dirty = value; $('#dirty-dot').classList.toggle('visible', dirty); $('#save-indicator').textContent = dirty ? 'Unsaved changes' : 'All changes saved'; $('#save-indicator').classList.toggle('dirty', dirty); }
function languageFor(path) { const ext = path.split('.').pop().toLowerCase(); return ({py:'python',js:'javascript',mjs:'javascript',cjs:'javascript',json:'json',html:'html',css:'css',md:'markdown',txt:'plaintext',yml:'yaml',yaml:'yaml'})[ext] || 'plaintext'; }
function value() { return editor ? editor.getValue() : $('#fallback-code').value; }
function setValue(content) { if (editor) editor.setValue(content); else $('#fallback-code').value = content; }
function renderFiles() { const el = $('#file-list'); el.innerHTML=''; for (const file of files) { const row=document.createElement('div'); row.className=`file-item ${file.path===activePath?'active':''}`; row.innerHTML=`<iconify-icon icon="${file.path.endsWith('.py')?'simple-icons:python':file.path.endsWith('.json')?'lucide:braces':'lucide:file-code'}"></iconify-icon><span>${esc(file.path)}</span><button class="file-delete" title="Delete file"><iconify-icon icon="lucide:trash-2"></iconify-icon></button>`; row.addEventListener('click',(e)=>{ if(e.target.closest('.file-delete')) return deleteFile(file.path); openFile(file.path); }); el.append(row); } }
async function loadEditor() {
  try {
    if (window.require) {
      window.require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs' } });
      await new Promise((resolve, reject) => window.require(['vs/editor/editor.main'], resolve, reject));
      editor = monaco.editor.create($('#monaco-editor'), { value: '', language: 'javascript', theme: document.body.classList.contains('light') ? 'vs' : 'vs-dark', automaticLayout: true, minimap: { enabled: false }, fontSize: 13, fontFamily: 'DM Mono, monospace', lineNumbers: 'on', scrollBeyondLastLine: false, tabSize: 2, padding: { top: 14 } });
      editor.onDidChangeModelContent(() => setDirty(true));
    } else throw new Error('Monaco did not load');
  } catch { $('#monaco-editor').classList.add('hidden'); $('#editor-fallback').classList.remove('hidden'); $('#fallback-code').addEventListener('input', () => setDirty(true)); }
}
function openFile(path) { const file=files.find(f=>f.path===path); if(!file) return; if(dirty && !confirm('Discard unsaved changes and switch files?')) return; activePath=path; $('#active-file-name').textContent=path; $('#language-label').textContent=languageFor(path).toUpperCase(); if(editor) monaco.editor.setModelLanguage(editor.getModel(),languageFor(path)); setValue(file.content); setDirty(false); renderFiles(); }
async function saveCurrent() { if(!activePath) return; const content=value(); await api(`/projects/${encodeURIComponent(projectId)}/file`,{method:'PUT',body:JSON.stringify({path:activePath,content})}); const file=files.find(f=>f.path===activePath); file.content=content; setDirty(false); showToast('File saved'); }
async function deleteFile(path) { if(path===project.startup_file) return showToast('Change the startup file before deleting it'); if(!confirm(`Delete ${path}?`)) return; try { await api(`/projects/${encodeURIComponent(projectId)}/file`,{method:'DELETE',body:JSON.stringify({path})}); files=files.filter(f=>f.path!==path); if(activePath===path) openFile(files[0].path); renderFiles(); showToast('File deleted'); } catch(e){showToast(e.message);} }
async function loadProject() { if(!projectId){location.replace('/dashboard.html');return;} const result=await api(`/projects/${encodeURIComponent(projectId)}`); project=result.project; files=result.files; $('#studio-project-name').textContent=project.name; $('#tree-project-name').textContent=project.name.toUpperCase(); $('#runtime-value').textContent=project.runtime==='python'?'Python':'Node.js'; $('#startup-file').value=project.startup_file; await loadEditor(); if(files.length) openFile(project.startup_file && files.some(f=>f.path===project.startup_file)?project.startup_file:files[0].path); await loadEnv(); connectSocket(); await refreshStatus(); }
async function loadEnv() { const result=await api(`/projects/${projectId}/env`); envVariables=result.keys.map(key=>({key,value:null})); renderEnv(); }
function renderEnv(){const el=$('#env-list');el.innerHTML='';if(!envVariables.length){el.innerHTML='<div class="helper-text">No variables added yet.</div>';return;}for(const item of envVariables){const row=document.createElement('div');row.className='env-row';row.innerHTML=`<span>${esc(item.key)}</span><button title="Remove variable"><iconify-icon icon="lucide:x"></iconify-icon></button>`;row.querySelector('button').addEventListener('click',()=>{envVariables=envVariables.filter(x=>x.key!==item.key);renderEnv();});el.append(row);}}
function connectSocket(){currentSocket?.close();currentSocket=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws`);currentSocket.addEventListener('open',async()=>{const {currentSession}=await import('./supabase-client.js');const session=await currentSession();currentSocket.send(JSON.stringify({type:'auth',token:session.access_token}));});currentSocket.addEventListener('message',(event)=>{const data=JSON.parse(event.data);if(data.type==='ready')currentSocket.send(JSON.stringify({type:'subscribe',projectId}));if(data.type==='runner_connection'){chatLine('system',data.connected?'PC runner connected.':'PC runner disconnected.');return;}if(data.projectId!==projectId)return;if(data.type==='env_keys'){envVariables=data.keys.map(key=>({key,value:null}));renderEnv();return;}if(data.type==='log'){logLine(data.text,data.stream);if(data.text?.trim())chatLine(data.stream==='stderr'?'system':'bot',data.text.trim());}if(data.type==='status')setProcessStatus(data.status);});currentSocket.addEventListener('close',()=>{});}
let currentSocket=null;
function setProcessStatus(status){const active=['running','starting','stopping'].includes(status);$('#process-status').textContent=status==='running'?'Running':status==='starting'?'Starting…':status==='stopping'?'Stopping…':'Stopped';$('#process-status').className=`status-label ${status==='running'?'success':'neutral'}`;$('#run-project').disabled=active;$('#stop-project').disabled=status!=='running';}
async function refreshStatus(){const result=await api('/runtime');const record=result.processes.find(p=>p.projectId===projectId);setProcessStatus(result.mode==='hosted'&&!result.runner?.connected?'stopped':record?.status||'stopped');}
$('#save-file').addEventListener('click',()=>saveCurrent().catch(e=>showToast(e.message)));
$('#add-file').addEventListener('click',()=>$('#file-modal').showModal());
$('#new-file-form').addEventListener('submit',async(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);try{const path=data.get('path').trim();const result=await api(`/projects/${projectId}/files`,{method:'POST',body:JSON.stringify({path,content:''})});files.push(result.file);$('#file-modal').close();event.currentTarget.reset();openFile(path);showToast('File created');}catch(e){$('#file-error').textContent=e.message;}});
async function saveStartupIfChanged(){if(dirty)await saveCurrent();const startup=$('#startup-file').value.trim();if(!startup)throw new Error('Choose a startup file.');if(startup!==project.startup_file){await api(`/projects/${projectId}`,{method:'PATCH',body:JSON.stringify({startup_file:startup})});project.startup_file=startup;}}
async function runProject(){try{await saveStartupIfChanged();output.innerHTML='';logLine('Sending run request to your PC…');const result=await api(`/projects/${projectId}/run`,{method:'POST',body:'{}'});setProcessStatus(result.process?.status||'starting');logLine(result.delegatedTo==='pc'?'Run command sent to the connected PC.':`Started process (PID ${result.process.pid}).`);chatLine('system','Run command sent.');}catch(e){logLine(e.message,'stderr');chatLine('system',e.message);showToast(e.message);}}
async function stopProject(){try{await api(`/projects/${projectId}/stop`,{method:'POST',body:'{}'});logLine('Stop requested on the PC.');setProcessStatus('stopping');}catch(e){chatLine('system',e.message);showToast(e.message);}}
async function restartProject(){try{await saveStartupIfChanged();await api(`/projects/${projectId}/restart`,{method:'POST',body:'{}'});setProcessStatus('starting');logLine('Restart command sent to the PC.');chatLine('system','Restart command sent.');}catch(e){chatLine('system',e.message);showToast(e.message);}}
$('#run-project').addEventListener('click',runProject);
$('#stop-project').addEventListener('click',stopProject);
$('#refresh-files').addEventListener('click',async()=>{try{const result=await api(`/projects/${projectId}`);files=result.files;renderFiles();showToast('File list refreshed');}catch(e){showToast(e.message);}});
$('#clear-console').addEventListener('click',()=>output.innerHTML='');
document.querySelectorAll('[data-console-tab]').forEach((button)=>button.addEventListener('click',()=>{
  const showChat=button.dataset.consoleTab==='chat';
  document.querySelectorAll('[data-console-tab]').forEach((tab)=>tab.classList.toggle('active',tab===button));
  $('#console-output').classList.toggle('hidden',showChat);
  $('#chat-panel').classList.toggle('hidden',!showChat);
  if(showChat)$('#chat-input').focus();
}));
async function sendChatMessage(raw){
  const text=String(raw||'').trim();if(!text)return;
  const command=text.toLowerCase();
  if(command==='/help'){chatLine('system','Commands: /run, /stop, /restart, /status, /clear, /help. Any other message is sent to the running bot on your PC.');return;}
  if(command==='/run'){chatLine('user',text);await runProject();return;}
  if(command==='/stop'){chatLine('user',text);await stopProject();return;}
  if(command==='/restart'){chatLine('user',text);await restartProject();return;}
  if(command==='/status'){chatLine('user',text);await refreshStatus();chatLine('system',`Project status: ${$('#process-status').textContent}.`);return;}
  if(command==='/clear'){$('#chat-messages').innerHTML='';chatLine('system','Chat cleared.');return;}
  chatLine('user',text);
  try{await api(`/projects/${projectId}/input`,{method:'POST',body:JSON.stringify({text})});}
  catch(error){chatLine('system',error.message);}
}
$('#chat-form').addEventListener('submit',async(event)=>{event.preventDefault();const input=$('#chat-input');const text=input.value;input.value='';await sendChatMessage(text);});
document.querySelectorAll('[data-chat-command]').forEach((button)=>button.addEventListener('click',()=>sendChatMessage(button.dataset.chatCommand)));

$('#add-env').addEventListener('click',()=>$('#env-modal').showModal());
$('#new-env-form').addEventListener('submit',(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);const key=data.get('key');if(envVariables.some(v=>v.key===key)){showToast('That variable already exists');return;}envVariables.push({key,value:data.get('value')});renderEnv();event.currentTarget.reset();$('#env-modal').close();});
$('#save-env').addEventListener('click',async()=>{try{const result=await api(`/projects/${projectId}/env`,{method:'PUT',body:JSON.stringify({variables:envVariables})});envVariables=result.keys.map(key=>({key,value:null}));renderEnv();showToast('Local environment variables saved');}catch(e){showToast(e.message);}});
document.querySelectorAll('[data-close-modal]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
window.addEventListener('beforeunload',(e)=>{if(dirty){e.preventDefault();e.returnValue='';}});
try{await loadProject();}catch(e){logLine(e.message,'stderr');$('#studio-project-name').textContent='Project unavailable';showToast(e.message);}
