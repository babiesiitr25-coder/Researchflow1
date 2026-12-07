import { labLabels, labText, splitLabNotes } from './lab-report.js';
const state = {
  user: null,
  workspace: null,
  workspaces: [],
  csrf: null,
  aiEnabled: false,
  authMode: 'login', // 'login' | 'register'
  data: { tasks: [], notes: [], files: [], activities: [], members: [], maxSeats: 10 },
  page: 'projects',
  filter: 'All',
  phaseFilter: 'All',
  search: '',
  // Literature library state
  libSearch: '',
  libStatusFilter: 'All',
  libPhaseFilter: 'All',
  libView: 'list',
  selectedFiles: [],
  activeReviewFileId: null,
  comparisonPapers: null,
  messages: [],
  pendingActions: [],
  busy: false
};

const $ = id => document.getElementById(id);
const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, x => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[x]));
function setEyeTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'paper';
  $('eye-theme').setAttribute('aria-pressed', String(dark));
}
let darkPreference = false;
try { darkPreference = localStorage.getItem('rf-eye-theme') === 'dark'; } catch {}
setEyeTheme(darkPreference);
$('eye-theme').onclick = () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  setEyeTheme(dark);
  try { localStorage.setItem('rf-eye-theme', dark ? 'dark' : 'paper'); } catch {}
};

const shortDate = d =>
  d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const timeDate = d =>
  d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
const initials = name =>
  String(name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0])
    .join('')
    .toUpperCase();

const statuses = ['To do', 'In progress', 'Blocked', 'Done'];
const phases = ['Planning', 'Literature review', 'Close reading', 'Archival research', 'Fieldwork', 'Analysis', 'Analytical', 'Numerical', 'Validation', 'Writing', 'Revision', 'Other'];
const readingStatuses = ['To Read', 'Skimming', 'Deep Read', 'Cited', 'Key Reference'];

const toast = (message, error = false) => {
  const e = $('toast');
  e.textContent = message;
  e.className = 'toast show' + (error ? ' error' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.className = 'toast'), 4300);
};

async function api(path, { method = 'GET', body, form = false } = {}) {
  if(method==='POST'&&projectSpace.project){
    if(path==='/notes'||path==='/agent/apply'||path==='/agent/interpret')body={...body,...projectSpace,...(path==='/notes'&&explorer.folder?{folderId:explorer.folder}:{})};
    if(path==='/agent/interpret')Object.assign(body,{materialIds:state.data.files.filter(projectMaterials).map(f=>f.id),noteIds:state.data.notes.filter(projectNote).map(n=>n.id)});
    if(path==='/files'&&form&&!body.has('taskId')){
      if(explorer.folder)body.set('folderId',String(explorer.folder));
      body.set('project',projectSpace.project);body.set('collection',projectSpace.collection);
    }
  }
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET' && state.csrf) opts.headers['X-CSRF-Token'] = state.csrf;
  if (body !== undefined) {
    if (form) {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  if (method !== 'GET' && state.workspace?.id) opts.headers['X-Workspace-Id'] = String(state.workspace.id);
  const response = await fetch('/api' + path, opts);
  let result = {};
  try {
    result = await response.json();
  } catch {
    if (response.ok) throw Error('Unexpected server response');
  }
  if (!response.ok) {
    if (response.status === 401) {
      state.user = null;
      authView();
    }
    throw Error(result.error || 'Request failed');
  }
  return result;
}

async function reload({ quiet = false } = {}) {
  try {
    const data = await api('/dashboard');
    state.data = data;
    if (data.workspace) state.workspace = data.workspace;
    const validIds = new Set(data.files.map(f => f.id));
    state.selectedFiles = state.selectedFiles.filter(id => validIds.has(id));
    if (state.activeReviewFileId && !validIds.has(state.activeReviewFileId)) {
      state.activeReviewFileId = null;
    }
    const firstNavigation=navigationScope!==personalKey('navigation');
    const initialScroll=firstNavigation?history.state?.researchflow?.scroll||0:0;
    const dialogs = initializeNavigation();
    if(projectSpace.project&&!data.libraryProjects.includes(projectSpace.project)){chooseSpace();state.page='projects';}
    if(projectSpace.collection&&!projectCollections(projectSpace.project).includes(projectSpace.collection))chooseSpace(projectSpace.project,'');
    renderWorkspaceHeader();
    renderSidebar();
    render();
    restoreDialogs(dialogs);
    if(initialScroll)requestAnimationFrame(()=>window.scrollTo(0,initialScroll));
    connectLive();
    $('content').removeAttribute('aria-busy');
    $('sync-status').innerHTML = '<span class="online-dot"></span> Synced';
  } catch (e) {
    if (!quiet) toast(e.message, true);
    $('sync-status').textContent = 'Sync unavailable';
  }
}

function authView() {
  closeLive();
  $('workspace').classList.add('hidden');
  $('auth').classList.remove('hidden');
  const params = new URLSearchParams(window.location.search);
  const invite = params.get('token');
  const el = $('auth-form-container');

  if (invite) {
    el.innerHTML = `
      <div class="eyebrow">YOU'RE INVITED</div>
      <h2>Join your research workspace</h2>
      <p>Your teammate has invited you to collaborate. Create your account (or sign in with your invited email) to join.</p>
      <form id="accept-invite-form">
        <label>Your full name<input name="name" class="field" placeholder="Full name" required maxlength="90" /></label>
        <label>Create password<input name="password" class="field" type="password" minlength="12" autocomplete="new-password" placeholder="Minimum 12 characters" required /></label>
        <button class="button solid" type="submit">Accept invitation →</button>
      </form>
      <div class="mini-help">Invitation links expire after seven days and can only be used once.</div>`;
    return;
  }

  if (state.authMode === 'register') {
    el.innerHTML = `
      <div class="eyebrow">OPEN RESEARCH OPERATING SYSTEM</div>
      <h2>Create your workspace.</h2>
      <p>Set up a private workspace for your lab, thesis, or research team in seconds.</p>
      <form id="register-form">
        <label>Your full name<input name="name" class="field" placeholder="Dr. Jane Doe" required maxlength="90" /></label>
        <label>Workspace name<input name="workspaceName" class="field" placeholder="e.g. Research and Writing Group" required maxlength="100" /></label>
        <label>Email address<input name="email" type="email" class="field" autocomplete="username" placeholder="researcher@institution.edu" required /></label>
        <label>Password<input name="password" type="password" class="field" minlength="12" autocomplete="new-password" placeholder="Minimum 12 characters" required /></label>
        <button class="button solid" type="submit">Create workspace →</button>
      </form>
      <div class="mini-help" style="margin-top:14px">
        Already have an account? <button type="button" class="text-link" data-auth-mode="login">Sign in here →</button>
      </div>`;
    return;
  }

  el.innerHTML = `
    <div class="eyebrow">RESEARCH COLLABORATION PLATFORM</div>
    <h2>Welcome back.</h2>
    <p>Sign in to access your research workspaces, literature reviews, and team tasks.</p>
    <form id="login-form">
      <label>Email address<input name="email" type="email" class="field" autocomplete="username" placeholder="researcher@institution.edu" required /></label>
      <label>Password<input name="password" type="password" class="field" autocomplete="current-password" placeholder="Enter your password" required /></label>
      <button class="button solid" type="submit">Sign in to workspace →</button>
    </form>
    <div class="mini-help" style="margin-top:14px">
      New to ResearchFlow? <button type="button" class="text-link" data-auth-mode="register">Create a free workspace →</button>
    </div>`;
}

function renderWorkspaceHeader() {
  const ws = state.workspace || { name: 'Research Workspace', role: 'owner' };
  const pill = document.querySelector('.workspace-pill,.workspace-switch');
  if (!pill) return;
  pill.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;width:100%">
      <span class="workspace-badge">${esc(initials(ws.name).slice(0, 1))}</span>
      <div style="flex:1;min-width:0">
        <select id="workspace-switcher" aria-label="Switch workspace" style="width:100%;background:transparent;border:none;font-weight:600;font-size:13px;color:inherit;cursor:pointer;padding:0">
          ${state.workspaces
            .map(w => `<option value="${w.id}" ${w.id === ws.id ? 'selected' : ''}>${esc(w.name)}</option>`)
            .join('')}
          <option value="__new__">＋ Create new workspace…</option>
        </select>
        <small style="display:block;opacity:0.75;font-size:11px">${ws.role === 'owner' ? 'Workspace owner' : 'Shared workspace'}</small>
      </div>
    </div>`;
}

function showApp() {
  $('auth').classList.add('hidden');
  $('workspace').classList.remove('hidden');
  if(!state.data.tasks.length&&!state.data.files.length&&state.page==='overview')$('content').setAttribute('aria-busy','true');
  const activeRole = state.workspace?.role || state.user.role || 'owner';
  $('my-name').textContent = state.user.name;
  $('my-role').textContent = activeRole === 'owner' ? 'Workspace owner' : 'Research collaborator';
  $('my-avatar').textContent = initials(state.user.name);
  $('top-avatar').textContent = initials(state.user.name);
  renderWorkspaceHeader();
  renderSidebar();
  if (navigationScope === personalKey('navigation')) render();
}

const explorer={folder:null,selection:new Set(),expanded:new Set(),clipboard:null,drag:null,busy:false,scope:''};
const itemKey=(kind,id)=>kind+':'+id;
const decodeItem=key=>{const [kind,id]=key.split(':');return {kind,id:Number(id)};};
const explorerScope=()=>JSON.stringify([state.workspace.id,projectSpace.project]);
const projectFolders=()=>state.data.folders.filter(f=>f.project===projectSpace.project);
const itemRow=({kind,id})=>({file:state.data.files,note:state.data.notes,folder:projectFolders()})[kind].find(r=>r.id===id);
const itemTitle=(kind,r)=>kind==='file'?r.original_name:kind==='note'?notebookMetaTitle(r):r.name;
const destAttrs=(c,id)=>`data-dest="${esc(c)}" data-fid="${id||''}"`;
const destination=el=>({collection:el.dataset.dest,folderId:Number(el.dataset.fid)||null});
const currentDest=()=>({collection:projectSpace.collection,folderId:explorer.folder});
const opButton=(action,label)=>`<button class="tiny-btn" type="button" data-op="${action}">${label}</button>`;
function folderPath(id){
  const result=[],seen=new Set(),folders=projectFolders();
  for(let f=folders.find(r=>r.id===id);f&&!seen.has(f.id);f=folders.find(r=>r.id===f.parent)){result.unshift(f);seen.add(f.id);}
  return result;
}
function navigateFolder(c,id){
  chooseSpace(projectSpace.project,c);explorer.folder=id;
  explorer.selection.clear();explorer.expanded.add('c:'+c);
  for(const f of folderPath(id))explorer.expanded.add('f:'+f.id);
  render();
}
function explorerTree(){
  const folders=projectFolders();
  function branch(c,id,name){
    const key=id?'f:'+id:'c:'+c,children=folders.filter(f=>f.collection===c&&f.parent===id);
    const open=explorer.expanded.has(key),active=c===projectSpace.collection&&id===explorer.folder;
    return `<li><div class="rf-node ${active?'selected':''}" ${destAttrs(c,id)} ${id?'data-item="folder:'+id+'" draggable="'+libWritable()+'"':''}>
      ${children.length?`<button class="rf-toggle" data-branch="${esc(key)}" aria-label="${open?'Collapse':'Expand'} ${esc(name)}" aria-expanded="${open}">${open?'▾':'▸'}</button>`:'<span class="rf-spacer"></span>'}
      <button class="rf-open" data-open-node>${esc(name)}</button></div>${open&&children.length?'<ul>'+children.map(f=>branch(c,f.id,f.name)).join('')+'</ul>':''}</li>`;
  }
  return '<aside class="rf-tree" aria-label="Collections and folders"><h2>Collections</h2><ul>'+branch('',null,'Project root')+projectCollections(projectSpace.project).map(c=>branch(c,null,collectionLabel(c))).join('')+'</ul>'+(libWritable()?spaceButton('collection','Add collection'):'')+'</aside>';
}
function explorerRows(){
  const {collection}=projectSpace,folder=explorer.folder,folders=projectFolders();
  const byId=new Map(folders.map(f=>[f.id,f])),index=new Map();
  for(const link of state.data.folderItems){
    if(!byId.has(link.folder_id))continue;
    const key=link.file_id?itemKey('file',link.file_id):itemKey('note',link.note_id);
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(link);
  }
  const linked=(kind,id)=>index.get(itemKey(kind,id))||[];
  const matches=(kind,r,filter)=>{
    const links=linked(kind,r.id);
    if(folder)return links.some(l=>l.folder_id===folder);
    if(!collection)return filter(r)||links.length;
    return filter(r)&&!links.some(l=>byId.get(l.folder_id)?.collection===collection);
  };
  const items=folders.filter(f=>f.parent===folder&&(!collection||f.collection===collection)).map(r=>['folder',r]);
  const [kind,rows,filter]=state.page==='files'?['file',state.data.files,projectMaterials]:['note',state.data.notes,projectNote];
  items.push(...rows.filter(r=>matches(kind,r,filter)).map(r=>[kind,r]));
  const visible=new Set(items.map(([k,r])=>itemKey(k,r.id)));
  explorer.selection=new Set([...explorer.selection].filter(key=>visible.has(key)));
  return items.map(([k,r])=>{
    const key=itemKey(k,r.id),name=itemTitle(k,r),date=r.modified_at||r.created_at;
    const title=k==='folder'?`<button data-open-node class="rf-title">${esc(name)}</button>`:recordLink(k,r.id);
    return `<div class="rf-row" data-item="${key}" draggable="${libWritable()}" ${k==='folder'?destAttrs(r.collection,r.id):''}>
      <input type="checkbox" data-select="${key}" aria-label="Select ${esc(name)}" ${explorer.selection.has(key)?'checked':''}>
      ${title}<span class="rf-type">${k==='file'?(esc(r.original_name.split('.').pop().toUpperCase())):k==='folder'?'Folder':'Note'}</span>
      <time>${date?esc(new Date(date).toLocaleDateString()):'—'}</time><button class="tiny-btn" data-item-menu aria-label="Actions for ${esc(name)}">•••</button></div>`;
  }).join('')||'<p class="rf-empty">This location is empty.</p>';
}
function explorerPage(){
  const scope=explorerScope();
  if(explorer.scope!==scope){explorer.scope=scope;explorer.selection.clear();explorer.expanded.clear();}
  if(explorer.folder&&!projectFolders().some(f=>f.id===explorer.folder&&f.collection===projectSpace.collection))explorer.folder=null;
  const notes=state.page==='notes',c=projectSpace.collection;
  if(notes)initializeNotebook();
  const pathButton=(label,c,id)=>`<button class="text-link" data-open-node ${destAttrs(c,id)}>${esc(label)}</button>`;
  const path=[pathButton('Project root','',null),...(c?[pathButton(collectionLabel(c),c,null)]:[]),...folderPath(explorer.folder).map(f=>pathButton(f.name,c,f.id))].join(' / ');
  const tools=libWritable()?opButton('new','New folder')+(notes?'<button id="nb-toggle" class="tiny-btn">'+(notebookView.open?'Close editor':'New note')+'</button><button id="nb-new-report" class="tiny-btn">New lab report</button>':'<button class="tiny-btn" id="browse-files">Upload files</button><input hidden multiple type="file" id="file-input">'+libButton('add-project-files','','Add from library')):'';
  return `<div class="rf-explorer">${explorerTree()}<section class="rf-pane"><div class="rf-toolbar"><nav aria-label="Folder path">${path}</nav>${tools}${c&&libWritable()?'<details class="rf-menu"><summary aria-label="Collection actions">•••</summary><div>'+collectionDeleteButton(c)+'</div></details>':''}</div>
    ${notes&&notebookView.open?noteComposer(draftPage):''}<div id="upload-feedback"></div><div class="rf-list">${explorerRows()}</div>
    ${explorer.folder?state.data.folderItems.filter(l=>l.folder_id===explorer.folder&&l.task_id).map(l=>recordLink('task',l.task_id)).join(' '):''}
    </section></div><div class="rf-bulk" aria-label="Selected item actions" ${explorer.selection.size?'':'hidden'}><strong>${explorer.selection.size} selected</strong>${libWritable()?opButton('move','Move to…')+opButton('copy','Copy to…'):''}${opButton('download','Download')}${libWritable()?opButton('delete','Delete'):''}${opButton('clear','Clear')}</div>`;
}
function showExplorerNote(note){
  if(!note)return;
  initializeNotebook();notebookView.expanded.add(note.id);
  const dlg=libDialog(notebookMetaTitle(note),noteCard(note));decorateNotes();
  dlg.querySelectorAll('[data-nb-expand]').forEach(b=>b.replaceWith(b.textContent));
  dlg.querySelector('[data-edit-note]')?.addEventListener('click',()=>dlg.close());
}
function validDestination(items,dest){
  const ancestors=folderPath(dest.folderId);
  return !items.some(i=>i.kind==='folder'&&ancestors.some(f=>f.id===i.id));
}
function picker(action,items){
  const dlg=$('item-picker'),form=dlg.querySelector('form'),select=form.elements.location;
  const destinations=[];
  for(const collection of ['',...projectCollections(projectSpace.project)]){
    destinations.push({collection,folderId:null});
    for(const f of projectFolders().filter(f=>f.collection===collection))destinations.push({collection,folderId:f.id});
  }
  select.replaceChildren(...destinations.filter(d=>validDestination(items,d)).map(d=>new Option([collectionLabel(d.collection)||'Project root',...folderPath(d.folderId).map(f=>f.name)].join(' / '),JSON.stringify(d))));
  $('picker-title').textContent=action==='copy'?'Copy to…':'Move to…';
  const scope=explorerScope();
  form.onsubmit=e=>{e.preventDefault();dlg.close();if(scope===explorerScope())runExplorer(()=>transferItems(action,items,JSON.parse(select.value)));};
  form.querySelector('[data-picker-cancel]').onclick=()=>dlg.close();
  dlg.showModal();
}
async function transferItems(action,items,dest){
  const body={workspaceId:state.workspace.id,project:projectSpace.project,items,destination:dest};
  const result=await api('/items/'+action,{method:action==='move'?'PATCH':'POST',body});
  explorer.selection.clear();await reload();
  toast((action==='move'?'Moved':'Copied')+' to '+(folderPath(dest.folderId).at(-1)?.name||collectionLabel(dest.collection)||body.project));
  if(result.undo){
    const btn=document.createElement('button');btn.className='tiny-btn';btn.textContent='Undo';
    clearTimeout(toast.t);toast.t=setTimeout(()=>$('toast').classList.remove('show'),15000);
    btn.onclick=()=>runExplorer(async()=>{await api('/items/undo',{method:'POST',body:{...body,token:result.undo}});await reload();toast('Move undone');});
    $('toast').append(' ',btn);
  }
}
async function runExplorer(fn){
  if(explorer.busy)return;
  explorer.busy=true;
  try{await fn();}catch(e){toast(e.message,true);}finally{explorer.busy=false;}
}
async function downloadItems(items){
  const zip=new JSZip();
  async function add({kind,id},dir){
    const row=itemRow({kind,id});if(!row)return;
    let name=itemTitle(kind,row).replace(/[\\/\x00-\x1f]/g,'_').replace(/^\.+$/,'_')||kind;
    if(kind==='note')name+='.md';
    let out=dir+name,n=1;
    while(zip.files[out]||zip.files[out+'/'])out=dir+(n++)+'-'+name;
    if(kind==='folder'){
      zip.folder(out);
      for(const f of projectFolders().filter(f=>f.parent===id))await add({kind:'folder',id:f.id},out+'/');
      for(const r of state.data.folderItems.filter(r=>r.folder_id===id)){
        if(r.task_id)zip.file(out+'/task-'+r.task_id+'.json',JSON.stringify(taskById(r.task_id),null,2));
        else await add({kind:r.file_id?'file':'note',id:r.file_id||r.note_id},out+'/');
      }
    }else if(kind==='file'){
      const response=await fetch('/api/files/'+id+'/download');
      if(!response.ok)throw Error('Download failed for '+name);
      zip.file(out,await response.arrayBuffer());
    }else zip.file(out,unpackNote(row.body).body);
  }
  for(const i of items)await add(i,'');
  const url=URL.createObjectURL(await zip.generateAsync({type:'blob'}));
  const a=document.createElement('a');a.href=url;a.download='ResearchFlow selection.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function explorerAction(action,items){
  if(action==='clear'){explorer.selection.clear();render();return;}
  if(action==='download')return downloadItems(items);
  if(!libWritable())return;
  if(action==='new'){
    const name=prompt('Folder name')?.trim();if(!name)return;
    await api('/folders',{method:'POST',body:{action:'create',...projectSpace,parent:explorer.folder,name}});await reload();return;
  }
  if(!items.length)return;
  if(['move','copy'].includes(action)){picker(action,items);return;}
  const first=items[0],r=itemRow(first);
  if(action==='duplicate'){
    const link=state.data.folderItems.find(l=>l[first.kind+'_id']===r.id&&projectFolders().some(f=>f.id===l.folder_id));
    const parent=projectFolders().find(f=>f.id===link?.folder_id);
    const d=first.kind==='folder'?{collection:r.collection,folderId:r.parent}:
      !projectSpace.collection&&!explorer.folder?{collection:parent?.collection||r.collection||(first.kind==='file'?projectFileCollections(r,projectSpace.project)[0]:'')||'',folderId:parent?.id||null}:currentDest();
    return transferItems('copy',items,d);
  }
  if(action==='rename'){
    if(first.kind==='file')return renameRecord('file',String(r.id));
    const name=prompt('New name',itemTitle(first.kind,r))?.trim();if(!name)return;
    if(first.kind==='folder')await api('/folders',{method:'POST',body:{action:'rename',id:r.id,project:r.project,collection:r.collection,name}});
    else{
      const m=unpackNote(r.body);
      const body='<!-- ResearchFlow notebook '+JSON.stringify({...Object.fromEntries(Object.entries(m).filter(([k])=>k!=='body')),title:name}).replaceAll('<','\\u003c').replaceAll('>','\\u003e')+' -->\n'+m.body;
      await api('/notes/'+r.id,{method:'PATCH',body:{revision:r.revision,body,taskId:r.task_id,sourceId:r.source_id}});
    }
    await reload();
  }
  if(action==='delete'&&confirm('Delete '+items.length+' selected item(s)? Selected files and notes are deleted from the workspace. Deleting a folder keeps its linked files, notes and tasks.')){
    await api('/items/delete',{method:'POST',body:{project:projectSpace.project,workspaceId:state.workspace.id,items}});
    explorer.selection.clear();await reload();toast('Selection deleted');
  }
}
function contextMenu(row,x,y){
  $('rf-context')?.remove();
  const menu=document.createElement('div');menu.id='rf-context';menu.className='rf-context';menu.dataset.for=row.dataset.item;
  menu.innerHTML=(libWritable()?opButton('move','Move to…')+opButton('copy','Copy to…')+opButton('duplicate','Duplicate')+opButton('rename','Rename')+opButton('delete','Delete'):'')+opButton('download','Download');
  document.body.append(menu);
  menu.style.left=Math.max(0,Math.min(x,innerWidth-menu.offsetWidth))+'px';
  menu.style.top=Math.max(0,Math.min(y,innerHeight-menu.offsetHeight))+'px';
  menu.querySelector('button').focus();
}
const selectionItems=()=>Array.from(explorer.selection,decodeItem);
document.addEventListener('change',e=>{
  if(!e.target.matches('[data-select]'))return;
  const key=e.target.dataset.select;
  if(e.target.checked)explorer.selection.add(key);else explorer.selection.delete(key);
  const bar=document.querySelector('.rf-bulk');bar.hidden=!explorer.selection.size;bar.querySelector('strong').textContent=explorer.selection.size+' selected';
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button'),menu=$('rf-context');
  if(menu&&!menu.contains(e.target))menu.remove();
  for(const d of document.querySelectorAll('.rf-menu[open]'))if(!d.contains(e.target)||b)d.open=false;
  if(!b)return;
  if(b.hasAttribute('data-open-node')){const d=destination(b.closest('[data-dest]'));navigateFolder(d.collection,d.folderId);}
  if(b.hasAttribute('data-branch')){const k=b.dataset.branch;if(explorer.expanded.has(k))explorer.expanded.delete(k);else explorer.expanded.add(k);render();}
  if(b.hasAttribute('data-item-menu')){const rect=b.getBoundingClientRect();contextMenu(b.closest('[data-item]'),rect.left,rect.bottom);}
  if(b.dataset.op){
    const keys=b.closest('#rf-context')?[decodeItem(menu.dataset.for)]:selectionItems();menu?.remove();
    runExplorer(()=>explorerAction(b.dataset.op,keys));
  }
});
document.addEventListener('contextmenu',e=>{const r=e.target.closest('[data-item]');if(r){e.preventDefault();contextMenu(r,e.clientX,e.clientY);}});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){$('rf-context')?.remove();return;}
  if(!document.querySelector('.rf-explorer')||document.querySelector('dialog[open]')||e.target.closest('textarea,input:not([type=checkbox]),select,[contenteditable=true]')||!(e.ctrlKey||e.metaKey)||window.getSelection()?.toString())return;
  const key=e.key.toLowerCase(),scope=explorerScope();
  if(!libWritable())return;
  if(['x','c'].includes(key)&&explorer.selection.size){
    e.preventDefault();explorer.clipboard={scope,items:selectionItems(),action:key==='x'?'move':'copy'};toast('Selection ready to paste');
  }else if(key==='v'&&explorer.clipboard?.scope===scope){
    e.preventDefault();const clip=explorer.clipboard;runExplorer(async()=>{await transferItems(clip.action,clip.items,currentDest());if(clip.action==='move')explorer.clipboard=null;});
  }
});
document.addEventListener('dragstart',e=>{
  const row=e.target.closest('[data-item]');if(!row||!libWritable())return;
  explorer.drag=explorer.selection.has(row.dataset.item)?selectionItems():[decodeItem(row.dataset.item)];
  e.dataTransfer.setData('text/plain',row.dataset.item);e.dataTransfer.effectAllowed='copyMove';
});
function clearHighlight(){document.querySelectorAll('.rf-over').forEach(el=>el.classList.remove('rf-over'));}
document.addEventListener('dragover',e=>{
  if(!explorer.drag)return;
  const el=e.target.closest('[data-dest]');clearHighlight();
  if(!el||!validDestination(explorer.drag,destination(el)))return;
  e.preventDefault();e.dataTransfer.dropEffect=e.altKey?'copy':'move';el.classList.add('rf-over');
});
document.addEventListener('dragleave',e=>{if(!e.target.contains(e.relatedTarget))e.target.closest('.rf-over')?.classList.remove('rf-over');});
document.addEventListener('dragend',()=>{explorer.drag=null;clearHighlight();});
document.addEventListener('drop',e=>{
  const el=e.target.closest('[data-dest]'),items=explorer.drag;
  if(!items||!el)return;
  e.preventDefault();clearHighlight();explorer.drag=null;
  const dest=destination(el);if(validDestination(items,dest))runExplorer(()=>transferItems(e.altKey?'copy':'move',items,dest));
});

const projectSpace={project:'',collection:''};
const projectTools=['Writing','Qualitative analysis','Data analysis'];
const starters={'Start blank':[],'By theme':['Sources','Themes','Writing'],'By chapter':['Chapter 1','Chapter 2','Chapter 3'],'By study or experiment':['Study design','Modelling','Validation','Results'],'By work phase':['Literature Review','Investigation','Analysis','Manuscript']};
const collectionLabel=name=>projectInfo().labels?.[name]||name;
const taskCollection=t=>String(t.task_group||'').split(' / ')[0];
const projectInfo=()=>state.data.projectDetails?.find(p=>p.name===projectSpace.project)||{};
function projectCollections(project){
  const settings=state.data.projectDetails?.find(p=>p.name===project);
  return [...new Set([...(settings?.collections||[]),...(state.data.folders||[]).filter(f=>f.project===project).map(f=>f.collection),...state.data.notes.filter(n=>n.project===project).map(n=>n.collection),...(state.data.libraryCollections||[]).filter(c=>c.project===project).map(c=>c.name),
    ...state.data.tasks.filter(t=>t.project===project).map(taskCollection),
    ...state.data.files.filter(f=>fileOrganization(f).projects?.includes(project)).flatMap(f=>projectFileCollections(f,project))].filter(Boolean))];
}
function projectMaterials(f){
  const {project,collection}=projectSpace;
  if(!project)return true;
  if(Object.hasOwn(fileOrganization(f).excludedCollections||{},project)&&projectFiles(f,project))return !collection||projectFileCollections(f,project).includes(collection);
  if(projectFiles(f,project)&&(!collection||projectFileCollections(f,project).includes(collection)))return true;
  return state.data.tasks.some(t=>t.project===project&&(!collection||taskCollection(t)===collection)&&t.attachment_ids?.includes(f.id));
}
function projectNote(n){
  const {project,collection}=projectSpace;
  if(!project)return true;
  if(n.project)return n.project===project&&(!collection||n.collection===collection);
  return state.data.tasks.some(t=>t.project===project&&(!collection||taskCollection(t)===collection)&&(n.task_id===t.id||n.task_ids?.includes(t.id)))||
    state.data.files.some(f=>noteSources(n).includes(f.id)&&projectMaterials(f));
}
function spaceButton(action,label,value='',style='tiny-btn'){
  return '<button type="button" class="'+style+'" data-space="'+action+'" data-value="'+esc(value)+'">'+esc(label)+'</button>';
}
function chooseSpace(project='',collection=''){
  if(project!==projectSpace.project||collection!==projectSpace.collection){
    explorer.folder=null;explorer.selection.clear();
    Object.assign(projectSpace,{project,collection});resetBoardFilters();selectedTasks.clear();state.selectedFiles=[];
    state.activeReviewFileId=null;state.libSearch='';state.libStatusFilter=state.libPhaseFilter='All';
    state.messages=[];state.pendingActions=[];state.proposalId=null;
    Object.assign(libraryState(),{project,collection,browseFiles:true,unfiled:false,tag:'',flags:new Set()});
  }
}
function openProject(name,collection=''){
  chooseSpace(name,collection);
  writePersonal('recent-projects',[name,...readPersonal('recent-projects',[]).filter(p=>p!==name)].slice(0,10));
  writePersonal('last-project',{project:name,collection});
  goto('project');
}
const projectStyle=document.createElement('style');
projectStyle.textContent=`
.project-header{border-bottom:1px solid #cddbd7;padding:0 0 1rem;margin-bottom:1.5rem}.project-header h1{margin:.6rem auto .6rem 0}.project-line,.project-tabs{display:flex;align-items:center;gap:.7rem;flex-wrap:wrap}.project-line h2{margin-right:auto}.project-header select{display:inline-block;width:auto;max-width:100%}.project-tabs{margin-top:1rem}.project-tabs .chosen{background:#124941;color:white}.project-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,225px),1fr));gap:.85rem}.project-card{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1.2rem;border:1px solid #d3dfda;border-radius:.7rem;background:white;text-align:left}.project-card small{display:block;color:#536963;margin-top:.45rem}.project-title{font:inherit;font-weight:650;color:#164e45;cursor:pointer}.project-card .project-title{background:none;border:0;padding:0;text-align:left}.project-form,.project-form fieldset{display:grid;gap:.8rem}.project-form .field{display:block;width:100%}.project-filters{margin:0 0 1rem}.project-filters summary,.tb-toolbar summary{cursor:pointer;font-weight:600}.tb-group h3{padding:.7rem 1rem;margin:0}.sidebar-phases .nav-link{white-space:normal;text-align:left}.sidebar-foot .nav-link{width:100%}
`;document.head.append(projectStyle);
function projectCards(names){
  const pins=readPersonal('pinned-projects',[]);
  return '<div class="project-grid">'+names.map(p=>'<article class="project-card"><div>'+spaceButton('open',p,p,'project-title')+
    '<small>'+projectCollections(p).length+' collections · '+state.data.tasks.filter(t=>t.project===p).length+' tasks</small></div>'+
    spaceButton('pin',pins.includes(p)?'Unpin':'Pin',p)+(libWritable()?renameButton('project',p)+spaceButton('delete-project','Delete project',p,'tiny-btn danger'):'')+'</article>').join('')+'</div>';
}
function projectDirectory(){
  const projects=state.data.libraryProjects||[],home=state.page==='home';
  const last=readPersonal('last-project',{}),recent=readPersonal('recent-projects',[]).filter(p=>projects.includes(p));
  const button=libWritable()?spaceButton('create',projects.length?'Create project':'Create your first project','','button solid'):'';
  return pageHeading(state.workspace.name,home?'Home':'Projects',projects.length?'Open a study to work with its collections.':'Create your first project to bring your tasks, materials and notes together.',button)+
    (home&&projects.includes(last.project)?'<section class="card panel"><h2>Continue working</h2>'+spaceButton('resume',[last.project,last.collection].filter(Boolean).join(' / '))+'</section>':'')+
    (projects.length?'<h2>'+(home?'Recent projects':'All projects')+'</h2>'+projectCards(home?[...new Set([...recent,...projects])].slice(0,6):projects):'')+
    (home?'<nav class="rf-tools">'+spaceButton('workspace','Workspace overview','overview')+spaceButton('workspace','Activity timeline','activity')+spaceButton('workspace','All notes','notes')+spaceButton('workspace','Analysis drafts','analysis')+'</nav>':'');
}
function projectHeader(){
  const {project,collection}=projectSpace,info=projectInfo(),tabs=[['project','Overview'],['tasks','Tasks'],['files','Materials'],['notes','Notes']];
  for(const [page,tool] of [['writing','Writing'],['qualitative','Qualitative analysis'],['analysis','Data analysis']])if(info.tools?.includes(tool))tabs.push([page,tool]);
  const active=tabs.find(([page])=>page===state.page)?.[1]||'Ask AI';
  const actions=spaceButton('tab','Ask AI','agent')+(libWritable()?spaceButton('settings','Project settings')+renameButton('project',project,'Rename project')+spaceButton('delete-project','Delete project',project,'tiny-btn danger'):'');
  return `<header class="project-header"><nav aria-label="Breadcrumb" class="rf-path">${spaceButton('workspace','Projects','projects','text-link')} / <span data-dest="" data-fid="">${spaceButton('overview',project,'','text-link')}</span> / <b>${esc(active)}</b></nav>
    <div class="project-line"><h1>${esc(project)}</h1><details class="rf-menu"><summary>Actions ▾</summary><div>${actions}</div></details></div>
    <div class="rf-tabline"><nav aria-label="Project views" class="project-tabs">${tabs.map(([page,label])=>spaceButton('tab',label,page,'tiny-btn'+(page===state.page?' chosen':''))).join('')}</nav>
    <label>Collection <select class="field" id="shared-collection"><option value="">All collections</option>${projectCollections(project).map(n=>'<option value="'+esc(n)+'" '+(n===collection?'selected':'')+'>'+esc(collectionLabel(n))+'</option>').join('')}</select></label></div></header>`;
}
function projectOverview(){
  const {project,collection}=projectSpace,info=projectInfo();
  const tasks=state.data.tasks.filter(t=>t.project===project&&(!collection||taskCollection(t)===collection));
  const files=state.data.files.filter(projectMaterials),notes=state.data.notes.filter(projectNote);
  const activity=state.data.activities.filter(a=>({task:tasks,file:files,note:notes}[a.record_kind]||[]).some(i=>i.id===a.record_id)).slice(0,6);
  const upcoming=tasks.filter(t=>t.status!=='Done').sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')).slice(0,6);
  return (info.objective?'<p>'+esc(info.objective)+'</p>':'')+
    '<div class="two-col section-spacer"><section class="card panel"><h2>Upcoming work</h2>'+ (upcoming.map(t=>'<p>'+recordLink('task',t.id)+' '+esc(t.due_date||'')+'</p>').join('')||'<p>No upcoming tasks.</p>')+'</section>'+
    '<section class="card panel"><h2>Recent activity</h2>'+(activity.length?activityRows(activity):'<p>No activity in this selection yet.</p>')+'</section></div>';
}
function renameButton(kind,value,label='Rename'){
  return libWritable()?spaceButton('rename-'+kind,label,value):'';
}
async function renameRecord(kind,value){
  const project=projectSpace.project||collectionProject(value);
  const file=kind==='file'?state.data.files.find(f=>f.id===Number(value)):null;
  const oldName=file?.original_name||(kind==='workspace'?state.workspace.name:value);
  const current=kind==='collection'&&project?(state.data.projectDetails.find(p=>p.name===project)?.labels?.[value]||value):oldName;
  const suffix=file?(oldName.match(/(?:\.analysis\.txt|\.[^.]+)$/i)?.[0]||''):'';
  const input=prompt('Rename '+kind+(suffix?' ('+suffix+' is kept)':''),suffix?current.slice(0,-suffix.length):current);
  if(!input?.trim())return;
  const name=input.trim()+suffix;
  if(name===current)return;
  if(kind==='collection'&&project){
    const labels=state.data.projectDetails.find(p=>p.name===project)?.labels||{};
    if(projectCollections(project).some(n=>n!==value&&(labels[n]||n).toLowerCase()===name.toLowerCase()))throw Error('A collection already has that name');
  }
  const ws=state.workspace.id;
  await api('/rename',{method:'POST',body:{kind,id:file?.id,oldName,project,name}});
  if(state.workspace.id!==ws)return;
  if(kind==='project'){
    for(const key of ['pinned-projects','recent-projects'])writePersonal(key,readPersonal(key,[]).map(p=>p===oldName?name:p));
    const last=readPersonal('last-project',{});if(last.project===oldName)writePersonal('last-project',{...last,project:name});
    if(projectSpace.project===oldName)chooseSpace(name,projectSpace.collection);
    if(libraryState().project===oldName)libraryState().project=name;
    for(const key of Object.keys(localStorage).filter(k=>k.startsWith('rf.analysis.draft.'))){
      try{
        const parts=JSON.parse(key.slice('rf.analysis.draft.'.length));
        if(parts[0]!==state.user.id||parts[1]!==ws||parts[2]!==oldName)continue;
        parts[2]=name;const dest='rf.analysis.draft.'+JSON.stringify(parts);
        if(!localStorage.getItem(dest)){localStorage.setItem(dest,localStorage.getItem(key));localStorage.removeItem(key);}
      }catch{}
    }
  }
  if(kind==='workspace'){const item=state.workspaces.find(w=>w.id===ws);if(item)item.name=name;}
  if(kind==='collection'&&!project&&libraryState().collection===oldName)libraryState().collection=name;
  await reload();toast('Renamed '+kind);
  if(file&&$('library-dialog')?.open){
    const updated=state.data.files.find(f=>f.id===file.id);
    if(updated){if($('library-dialog').dataset.visual)openVisual(updated);else libPreview(updated);}
  }
}

function visualPanel(files){
  const visuals=files.filter(f=>imageSource(f)||labSaved(f)||labSource(f));
  const item=f=>'<button type="button" class="project-card" data-visual="'+f.id+'">'+
    (imageSource(f)?'<img loading="lazy" width="72" height="54" style="object-fit:contain" src="/api/files/'+f.id+'/preview" alt="">':'')+
    '<span>'+esc(f.original_name)+'<small>'+esc(imageSource(f)?'Image':labSaved(f)?'Saved chart':'Chart data')+'</small></span></button>';
  return '<details class="explorer-section" '+(libraryState().visualsOpen?'open':'')+' data-visual-panel><summary>Images and charts ('+visuals.length+')</summary><div class="project-grid">'+
    (visuals.map(item).join('')||'<p>No images or chart data in this selection.</p>')+'</div></details>';
}
document.addEventListener('toggle',e=>{if(e.target.hasAttribute?.('data-visual-panel'))libraryState().visualsOpen=e.target.open;},true);
async function openVisual(file){
  const id=file.id,image=imageSource(file),write=libWritable(),workspace=state.workspace.id;
  const dlg=libDialog(file.original_name,'<div class="rf-tools">'+
    (labSource(file)||labSaved(file)?'<button class="button solid" data-lab-file="'+id+'">Edit chart in Data analysis</button>':'')+
    (write?renameButton('file',id)+'<button class="tiny-btn" data-visual-task>Create linked task</button>':'')+
    '<button class="tiny-btn" data-download="'+id+'">Download</button></div>'+
    (image?'<figure style="margin:1rem 0;overflow:auto"><div data-picture style="position:relative;display:table;margin:auto;max-width:100%"><img alt="'+esc(file.original_name)+'" src="/api/files/'+id+'/preview" style="display:block;max-width:100%;height:auto"><div data-markers></div></div></figure><button class="tiny-btn" data-zoom>Zoom image</button>':'<p>Open this file in Data analysis to view the figure, edit the data or chart settings, and save a version.</p>')+
    '<h3>Tags</h3>'+(write?'<form data-tags><label>Tags, separated by commas<input class="field" name="tags" value="'+esc((file.tags||[]).join(', '))+'"></label> <button class="tiny-btn">Save tags</button></form>':esc((file.tags||[]).join(', ')||'No tags'))+
    '<h3>Comments and annotations</h3><div data-comments aria-live="polite">Loading comments…</div>'+
    (write?'<form data-comment><label>Comment<textarea class="field" name="body" maxlength="4000" required></textarea></label>'+
    (image?'<button type="button" class="tiny-btn" data-point>Mark a point on the image</button>':'')+' <button class="button solid">Post comment</button></form>':'')+
    '<p role="status"></p>'+(write?'<button class="tiny-btn danger" data-delete-file="'+id+'">Delete file</button>':''));
  dlg.dataset.visual=id;dlg.style.width='min(880px,95vw)';
  let point=null,placing=false,comments=[];
  const status=dlg.querySelector('[role=status]');
  async function list(){
    comments=await api('/files/'+id+'/comments');
    const controls=c=>write&&(c.author_id===state.user.id||state.workspace.role==='owner')?
      ' <button class="tiny-btn" data-edit-comment="'+c.id+'">Edit</button> <button class="tiny-btn danger" data-remove-comment="'+c.id+'">Delete</button>':'';
    dlg.querySelector('[data-comments]').innerHTML=comments.map((c,i)=>'<p><strong>'+esc(c.name||'Member')+'</strong> '+(c.x!=null?' · Point '+(i+1)+' · ':'')+esc(c.body)+controls(c)+'</p>').join('')||'<p>No comments yet.</p>';
    if(image)dlg.querySelector('[data-markers]').innerHTML=comments.map((c,i)=>c.x==null?'':'<span title="'+esc(c.body)+'" style="position:absolute;transform:translate(-50%,-50%);left:'+Number(c.x)+'%;top:'+Number(c.y)+'%;background:#164e45;color:white;border:2px solid white;border-radius:1rem;padding:0 .35rem">'+(i+1)+'</span>').join('');
  }
  const mutate=async payload=>{
    if(state.workspace.id!==workspace)throw Error('Workspace changed');
    await api('/files/'+id+'/comments',{method:'POST',body:payload});await list();
  };
  dlg.addEventListener('submit',async e=>{
    e.preventDefault();const form=e.target;if(form.inert)return;form.inert=true;
    try{
      if(form.hasAttribute('data-tags')){
        const tags=[...new Set(form.elements.tags.value.split(',').map(t=>t.trim()).filter(Boolean))];
        if(tags.length>25||tags.some(t=>t.length>40))throw Error('Use up to 25 tags of 40 characters each');
        await libPatch(id,{tags});await reload({quiet:true});status.textContent='Tags saved';
      }else{
        await mutate({body:form.elements.body.value,...point});form.reset();point=null;placing=false;status.textContent='Comment saved';
      }
    }catch(error){status.textContent=error.message;}finally{form.inert=false;}
  });
  dlg.addEventListener('click',async e=>{
    const b=e.target.closest('button'),picture=e.target.closest('[data-picture]');
    try{
      if(picture&&placing){
        const r=picture.getBoundingClientRect();point={x:100*(e.clientX-r.left)/r.width,y:100*(e.clientY-r.top)/r.height};
        placing=false;status.textContent='Point selected. Enter a comment and post it.';dlg.querySelector('textarea').focus();return;
      }
      if(!b)return;
      if(b.hasAttribute('data-point')){placing=true;status.textContent='Click the location on the image to annotate.';}
      if(b.hasAttribute('data-zoom')){const box=dlg.querySelector('[data-picture]');box.style.maxWidth=box.style.maxWidth==='100%'?'none':'100%';b.textContent=box.style.maxWidth==='100%'?'Zoom image':'Fit image';}
      if(b.hasAttribute('data-visual-task')){dlg.close();openTask({title:'Review '+file.original_name,source_ids:[id]});}
      if(b.dataset.editComment||b.dataset.removeComment){
        const c=comments.find(row=>row.id===Number(b.dataset.editComment||b.dataset.removeComment));
        if(b.dataset.editComment){const body=prompt('Edit comment',c.body);if(body?.trim())await mutate({action:'edit',id:c.id,previous:c.body,body});}
        else if(confirm('Delete this comment and its marker?'))await mutate({action:'delete',id:c.id,previous:c.body});
      }
    }catch(error){status.textContent=error.message;}
  });
  try{await list();}catch(error){status.textContent=error.message;}
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-visual]');
  if(button?.tagName==='BUTTON'){const file=state.data.files.find(f=>f.id===Number(button.dataset.visual));if(file)openVisual(file);}
});

function collectionDeleteButton(name){
  return renameButton('collection',name)+spaceButton('delete-collection','Delete collection',name,'tiny-btn danger');
}
async function deleteCollection(project,name){
  const workspaceId=state.workspace.id;
  const label=project?state.data.projectDetails?.find(p=>p.name===project)?.labels?.[name]||name:name;
  const where=project?' from “'+project+'”':' everywhere in this workspace, including projects with the same collection name';
  if(!confirm('Delete collection “'+label+'”'+where+'? Tasks, files and notes will be kept. Its subfolders and task group paths will be removed.'))return;
  await api('/library/delete-collection',{method:'POST',body:{workspaceId,project,name}});
  if(state.workspace.id!==workspaceId)return;
  if(projectSpace.collection===name&&(!project||projectSpace.project===project)){
    chooseSpace(projectSpace.project,'');
    writePersonal('last-project',{...projectSpace});
  }
  if(libraryState().collection===name)libraryState().collection='';
  await reload();toast('Collection deleted');
}
function projectForm(action){
  const create=action==='create',add=action==='collection',info=projectInfo();
  const form=libDialog(create?'Create project':add?'Add collection':'Project settings','<form class="project-form">'+
    (create||add?'<label>'+(create?'What is your project called?':'Collection name')+'<input class="field" name="name" required maxlength="80" autofocus></label>':'')+
    (create?'<label>How would you like to organize it?<select class="field" name="starter">'+options(Object.keys(starters))+'</select></label>':
    add?'':'<fieldset><legend>Collection names</legend>'+projectCollections(projectSpace.project).map(n=>'<label>'+esc(n)+'<input class="field" data-label="'+esc(n)+'" value="'+esc(collectionLabel(n))+'" maxlength="80" required></label>').join('')+'</fieldset><label>Research question or objective<textarea class="field" name="objective" maxlength="2000">'+esc(info.objective)+'</textarea></label><fieldset><legend>Project tools</legend>'+projectTools.map(t=>'<label><input type="checkbox" name="tool" value="'+esc(t)+'" '+(info.tools?.includes(t)?'checked':'')+'> '+esc(t)+'</label>').join('')+'</fieldset>')+
    '<p role="status"></p><button class="button solid">'+(create?'Create project':add?'Add collection':'Save settings')+'</button></form>').querySelector('form');
  form.onsubmit=async e=>{
    e.preventDefault();const values=new FormData(form),name=String(values.get('name')||'').trim(),project=create?name:projectSpace.project;
    const body=create?{project,create:true,collections:starters[values.get('starter')]}:add?{project,collection:name}:{project,objective:values.get('objective'),tools:values.getAll('tool'),labels:Object.fromEntries([...form.querySelectorAll('[data-label]')].map(el=>[el.dataset.label,el.value.trim()]))};
    form.inert=true;
    try{await api('/project-settings',{method:'POST',body});form.closest('dialog').close();await reload();if(create||add)openProject(project,add?name:'');}
    catch(error){form.querySelector('[role=status]').textContent=error.message;}finally{form.inert=false;}
  };
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-space]');if(!el)return;
  const {space:action,value}=el.dataset;
  if(action.startsWith('rename-')&&libWritable()){renameRecord(action.slice(7),value).catch(e=>toast(e.message,true));return;}
  if(action==='delete-collection'&&libWritable()){
    deleteCollection(projectSpace.project||collectionProject(value),value).catch(e=>toast(e.message,true));return;
  }
  if(action==='delete-project'&&libWritable()){
    confirmLibraryDeletion('project',[],value).catch(e=>toast(e.message,true));return;
  }
  if(action==='workspace'){
    chooseSpace();
    if(value==='files')Object.assign(libraryState(),{project:'',collection:'',browseFiles:true,unfiled:false});
    goto(value);
  }
  if(action==='open'){el.closest('dialog')?.close();openProject(value);}
  if(action==='select')openProject(projectSpace.project,value);
  if(action==='resume'){const last=readPersonal('last-project',{});openProject(last.project,last.collection);}
  if(action==='overview')openProject(projectSpace.project);
  if(action==='tab')goto(value);
  if(action==='pin'){const pins=readPersonal('pinned-projects',[]);writePersonal('pinned-projects',pins.includes(value)?pins.filter(p=>p!==value):[...pins,value]);renderSidebar();render();}
  if(['create','collection','settings'].includes(action)&&libWritable())projectForm(action);
});
document.addEventListener('change',e=>{
  if(e.target.id==='shared-collection'){explorer.folder=null;explorer.selection.clear();chooseSpace(projectSpace.project,e.target.value);writePersonal('last-project',{...projectSpace});render();}
});

function renderSidebar(){
  const nav=$('navigation'),pins=readPersonal('pinned-projects',[]);
  nav.innerHTML=[['home','Home'],['projects','Projects'],['mine','My work'],['files','Library']].map(([page,label])=>spaceButton('workspace',label,page,'nav-link')).join('');
  $('sidebar-phases').previousElementSibling.textContent='PINNED PROJECTS';
  $('sidebar-phases').innerHTML=pins.filter(p=>state.data.libraryProjects?.includes(p)).map(p=>spaceButton('open',p,p,'nav-link')).join('');
  document.querySelector('.sidebar-foot').innerHTML=spaceButton('workspace','Members & settings','team','nav-link');
}
let navigationScope = '', locationKey = '', navigationDepth = 0;
function workspaceLocation(){
  const page=state.page,loc={page,space:{...projectSpace},folder:explorer.folder};
  if(['tasks','mine'].includes(page))Object.assign(loc,{view:boardView,filters:{search:state.search,filter:state.filter,phaseFilter:state.phaseFilter,quickFilter:state.quickFilter},assigneeFilter,dueFilter,openOnly});
  if(['notes','writing'].includes(page)) Object.assign(loc,{editor:notebookView.open,expanded:[...notebookView.expanded],note:draftPage?.id||0});
  if(['analysis','qualitative'].includes(page)){const a=analysisDraft();loc.entry=labEntry.get(a)||'';loc.pane=labPanes.get(a)||'Figure';}
  if(page==='files'){const l=libraryState();Object.assign(loc,{project:l.project,collection:l.collection,phase:state.libPhaseFilter,browse:!!l.browseFiles,unfiled:!!l.unfiled,review:state.activeReviewFileId});}
  return loc;
}
function applyLocation(loc) {
  if (!loc || !['home','projects','project','mine','writing','qualitative','overview','tasks','files','notes','analysis','activity','agent','team'].includes(loc.page)) loc={page:'projects'};
  const saved=loc.space||{};
  chooseSpace(state.data.libraryProjects?.includes(saved.project)?saved.project:'',saved.project?saved.collection||'':'');
  if(projectSpace.collection&&!projectCollections(projectSpace.project).includes(projectSpace.collection))chooseSpace(projectSpace.project,'');
  if(!projectSpace.project&&loc.page==='project')loc={page:'projects'};
  explorer.folder=loc.folder||null;
  state.page=loc.page;
  if(['tasks','mine'].includes(loc.page)){
    boardView=loc.view||'List';Object.assign(state,loc.filters||{});assigneeFilter=loc.assigneeFilter??null;dueFilter=!!loc.dueFilter;openOnly=!!loc.openOnly;
  }
  if(['analysis','qualitative'].includes(loc.page)){
    const a=analysisDraft();
    if(loc.entry) labEntry.set(a,loc.entry); else labEntry.delete(a);
    labPanes.set(a,loc.pane||'Figure');
  }
  if(loc.page==='files'){
    Object.assign(libraryState(),{project:loc.project||'',collection:loc.collection||'',browseFiles:!!loc.browse,unfiled:!!loc.unfiled});
    state.libPhaseFilter=loc.phase||'All';
    state.activeReviewFileId=state.data.files.some(f=>f.id===loc.review)?loc.review:null;
  }
  if(['notes','writing'].includes(loc.page)){
    initializeNotebook();
    notebookView.expanded=new Set(loc.expanded||[]);
    notebookView.open=!!loc.editor;
    const n=loc.editor && state.data.notes.find(n=>n.id===loc.note);
    if(n && !draftPage.dirty && draftPage.id!==n.id){
      const meta=unpackNote(n.body);
      draftPage=noteDraft(n,meta);
    }
  }
}
function openDialogs(){
  const dialogs=[];
  if($('task-dialog').open && Number($('task-form').elements.id.value)) dialogs.push(['task',Number($('task-form').elements.id.value)]);
  if($('task-files').open) dialogs.push(['files',Number($('task-files').dataset.taskId)]);
  if($('library-dialog')?.open && $('library-dialog').dataset.previewId) dialogs.push(['preview',Number($('library-dialog').dataset.previewId)]);
  if($('source-reader')?.open) dialogs.push(['reader',Number($('source-reader').dataset.id)]);
  return dialogs;
}
function restoreDialogs(dialogs){
  for(const [kind,id] of dialogs||[]){
    const task=taskById(id),file=state.data.files.find(f=>f.id===id);
    if(kind==='task' && task) openTask(task);
    if(kind==='files' && task){
      showTaskFiles(task);$('task-file-message').textContent='';$('task-files').showModal();
    }
    if(kind==='preview' && file) libPreview(file);
    if(kind==='reader' && file) readSource(id);
  }
}
function initializeNavigation(){
  const scope=personalKey('navigation');
  if(navigationScope===scope)return;
  navigationScope=scope;
  const entry=history.state?.researchflow;
  const saved=entry?.scope===scope?entry:null;
  navigationDepth=saved?.depth||0;
  applyLocation(saved?.loc?.space?saved.loc:null);
  locationKey='';
  return saved?.dialogs;
}
function writeNavigation(method,loc,dialogs=[]){
  const entry={scope:navigationScope,loc,depth:navigationDepth,dialogs,scroll:method==='pushState'?0:window.scrollY};
  history[method]({...history.state,researchflow:entry},'');
}
function updateBack(){
  if(!navigationScope || navigationScope!==personalKey('navigation'))return;
  const loc=workspaceLocation(), key=JSON.stringify(loc);
  if(key!==locationKey){
    if(locationKey)navigationDepth++;
    writeNavigation(locationKey?'pushState':'replaceState',loc);
    locationKey=key;
  }
  let button=$('workspace-back');
  if(!button){
    button=document.createElement('button');button.type='button';button.id='workspace-back';
    button.className='button secondary small';button.textContent='← Back';button.setAttribute('aria-label','Go back');
    const breadcrumb=$('breadcrumb-current').parentElement;
    breadcrumb.before(button);
    breadcrumb.style.marginRight='auto';
  }
  button.disabled=!navigationDepth && state.page==='overview';
}
function workspaceBack(){
  if(navigationDepth)history.back();else if(state.page!=='overview')goto('overview');
}
window.addEventListener('popstate',()=>{
  if(!state.user || navigationScope!==personalKey('navigation'))return;
  const entry=history.state?.researchflow;
  const saved=entry?.scope===navigationScope?entry:null;
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  navigationDepth=saved?.depth||0;
  applyLocation(saved?.loc);locationKey='';
  render();connectLive();restoreDialogs(saved?.dialogs);requestAnimationFrame(()=>window.scrollTo(0,saved?.scroll||0));
});
window.addEventListener('scroll',()=>{
  const entry=history.state?.researchflow;
  if(entry&&entry.scope===navigationScope&&entry.scroll!==window.scrollY)
    history.replaceState({...history.state,researchflow:{...entry,scroll:window.scrollY}},'');
},{passive:true});
window.addEventListener('pagehide',()=>{
  if(state.user && navigationScope===personalKey('navigation'))writeNavigation('replaceState',workspaceLocation(),openDialogs());
});
function labelDialogBack(dialog){
  const close=dialog.querySelector('.dialog-top [data-close-dialog],.dialog-top form[method="dialog"] button,.dialog-top #task-files-close,header [data-lib-action="close"],button[aria-label="Close search"]');
  if(!close)return;
  close.textContent='← Back';close.setAttribute('aria-label','Back to previous view');
  close.classList.remove('icon-button');close.classList.add('tiny-btn');
  close.style.whiteSpace='nowrap';
}
new MutationObserver(changes=>{
  const dialogs=changes.filter(change=>change.target.matches('dialog'));
  if(!dialogs.length)return;
  for(const change of dialogs)if(change.target.open)labelDialogBack(change.target);
  if(state.user && navigationScope===personalKey('navigation'))writeNavigation('replaceState',workspaceLocation(),openDialogs());
}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
document.addEventListener('click',e=>{if(e.target.closest('#workspace-back'))workspaceBack();});
let folderView={scope:'',id:null,open:false};
function folderPanel(){
  const {project,collection}=projectSpace,scope=JSON.stringify([state.workspace.id,project,collection]);
  if(folderView.scope!==scope)folderView={scope,id:null,open:false};
  const folders=(state.data.folders||[]).filter(f=>f.project===project&&f.collection===collection);
  const active=folders.find(f=>f.id===folderView.id);folderView.id=active?.id||null;
  const button=(action,label,id='')=>'<button type="button" class="tiny-btn" data-folder="'+action+'" data-id="'+id+'">'+esc(label)+'</button>';
  const children=folders.filter(f=>f.parent===folderView.id);
  const path=[];for(let f=active;f;f=folders.find(p=>p.id===f.parent))path.unshift(f);
  const records=(state.data.folderItems||[]).filter(r=>r.folder_id===folderView.id);
  const tools=libWritable()?button('new',active?'New subfolder':'New folder')+(active?button('rename','Rename folder')+button('delete','Delete folder'):''):'';
  return '<details class="card panel" data-folder-tree '+(folderView.open?'open':'')+'><summary>Folders</summary><nav class="rf-tools">'+button('open','Folders')+path.map(f=>' / '+button('open',f.name,f.id)).join('')+'</nav><div class="rf-tools">'+tools+'</div><div class="project-grid">'+children.map(f=>button('open','▸ '+f.name,f.id)).join('')+'</div>'+
    records.map(r=>{const kind=r.task_id?'task':r.note_id?'note':'file',id=r[kind+'_id'];return '<p>'+recordLink(kind,id)+(libWritable()?button('remove','Remove from folder',kind+'-'+id):'')+'</p>';}).join('')+
    (active&&libWritable()?'<form data-folder-add><label>Add an item <select class="field" name="item" required><option value="">Choose a task, note or file</option>'+
    [['task',state.data.tasks.filter(t=>(!project||t.project===project)&&(!collection||taskCollection(t)===collection))],['note',state.data.notes.filter(projectNote)],['file',state.data.files.filter(projectMaterials)]].map(([k,items])=>'<optgroup label="'+k+'">'+items.filter(r=>!records.some(i=>i[k+'_id']===r.id)).map(r=>'<option value="'+k+'-'+r.id+'">'+esc(k==='note'?notebookMetaTitle(r):r.title||r.original_name)+'</option>').join('')+'</optgroup>').join('')+'</select></label> <button class="tiny-btn">Add to folder</button></form>':'')+'</details>';
}
function notebookMetaTitle(note){
  const body=String(note?.body||'');
  const meta=body.match(/<!--\s*ResearchFlow notebook (.*?)\s*-->/s);
  if(meta){try{const title=JSON.parse(meta[1]).title;if(title)return cleanPreview(title);}catch{}}
  return cleanPreview(body).split(/\r?\n/).find(line=>line.trim())||'Untitled note';
}
function cleanPreview(value){
  return String(value||'').replace(/<!--[\s\S]*?(?:-->|$)/g,'').replace(/^---\s*\n[\s\S]*?\n---(?:\n|$)/,'').trim();
}
function activityTitle(a){
  if(a.record_kind==='note'&&/^Added research note:/i.test(a.description)){
    const note=state.data.notes.find(n=>n.id===a.record_id);
    return 'Added research note: '+(note?notebookMetaTitle(note):cleanPreview(a.description.replace(/^Added research note:\s*/i,'' )).split('\n')[0]||'Notebook entry');
  }
  return cleanPreview(a.description);
}
async function folderAction(action,value){
  const id=folderView.id,folder=state.data.folders.find(f=>f.id===id);
  if(action==='open'){folderView.id=Number(value)||null;folderView.open=true;render();return;}
  const body={...projectSpace,id,action};
  if(action==='new'||action==='rename'){
    body.name=prompt(action==='new'?'New folder name':'Rename folder',action==='rename'?folder.name:'')?.trim();if(!body.name)return;
    if(action==='new'){body.action='create';body.parent=id;}
  }else if(action==='delete'){
    if(!confirm('Delete “'+folder.name+'” and its subfolders? The linked tasks, notes and files will be kept.'))return;
  }else{const [kind,num]=value.split('-');body.kind=kind;body.record=Number(num);}
  await api('/folders',{method:'POST',body});
  if(action==='delete')folderView.id=folder.parent;
  folderView.open=true;await reload();
}
document.addEventListener('toggle',e=>{if(e.target.hasAttribute?.('data-folder-tree'))folderView.open=e.target.open;},true);
document.addEventListener('click',e=>{const b=e.target.closest('[data-folder]');if(b)folderAction(b.dataset.folder,b.dataset.id).catch(err=>toast(err.message,true));});
document.addEventListener('submit',e=>{if(e.target.hasAttribute('data-folder-add')){e.preventDefault();folderAction('add',e.target.elements.item.value).catch(err=>toast(err.message,true));}});

function render() {
  if (!state.user) return;
  document.querySelectorAll('[data-page]').forEach(b => b.classList.toggle('active', b.dataset.page === state.page));
  const names = {home:'Home',projects:'Projects',project:'Overview',mine:'My work',writing:'Writing',qualitative:'Qualitative analysis',
    overview: 'Overview',
    tasks: 'Task board',
    agent: 'AI research agent',
    files: 'Research library',
    notes: 'Research notebook',
    analysis: 'Data analysis',
    activity: 'Activity timeline',
    team: 'Team'
  };
  $('breadcrumb-current').parentElement.hidden=!!projectSpace.project;
  $('content').classList.toggle('rf-project',!!projectSpace.project);
  $('breadcrumb-current').textContent = names[state.page] || 'Overview';
  document.querySelectorAll('#navigation .nav-link').forEach(b=>b.classList.toggle('active',b.dataset.value===(projectSpace.project?'projects':state.page)));
  if(projectSpace.project)Object.assign(libraryState(),{project:projectSpace.project,collection:projectSpace.collection,browseFiles:true});
  $('content').innerHTML = (projectSpace.project?projectHeader():'')+(
    {
      home:projectDirectory,projects:projectDirectory,project:projectOverview,mine:tasksPage,writing:notesPage,qualitative:analysisPage,
      overview: overviewPage,
      tasks: tasksPage,
      agent: agentPage,
      files: projectSpace.project?explorerPage:filesPage,
      notes: projectSpace.project?explorerPage:notesPage,
      analysis: analysisPage,
      activity: activityPage,
      team: teamPage
    }[state.page] || overviewPage
  )();
  if(!projectSpace.project&&!['activity','team','agent'].includes(state.page)){const heading=$('content').querySelector('.project-header,.page-header,.library-heading');if(heading)heading.insertAdjacentHTML('afterend',folderPanel());else $('content').insertAdjacentHTML('afterbegin',folderPanel());}
  const reportBody = $('content').querySelector('[data-report-body]');
  if (reportBody) loadPhaseReport(reportBody);
  if(['analysis','qualitative'].includes(state.page)) drawAnalysis();
  updateBack();
  if(state.workspace?.role==='viewer'){
    for(const el of $('content').querySelectorAll('[data-new-task],[data-delete-task],[data-delete-note],[data-delete-file],[data-complete],[data-member-role],[data-add-block],[data-card-status],[data-limit],[data-batch],#save-task,#confirm-actions,#browse-files,#import-reference,#note-form button[type=submit]'))el.disabled=true;
  }
}

function goto(page) {
  if(page==='qualitative'){state.page=page;const a=analysisDraft();a.mode='Explore coded texts';labEntry.set(a,'work');}
  if(['home','projects','mine','team'].includes(page))chooseSpace();
  state.page = page;
  connectLive();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function pageHeading(kicker, title, description, actions = '') {
  return `<div class="page-header"><div><div class="eyebrow">${esc(kicker)}</div><h1>${esc(title)}</h1><p>${esc(description)}</p></div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;
}

function statusPill(s) {
  const cn = { 'To do': 'todo', 'In progress': 'progress', Done: 'done', Blocked: 'blocked' }[s] || 'todo';
  return `<span class="pill ${cn}">${esc(s)}</span>`;
}

function priorityPill(p) {
  return `<span class="pill priority${esc((p || 'low').toLowerCase())}">${esc(p)}</span>`;
}

function table(tasks, limit = 0) {
  const arr = limit ? tasks.slice(0, limit) : tasks;
  if (!arr.length)
    return `<div class="empty-state"><div class="empty-symbol">☷</div><strong>Nothing here yet</strong><span>Add a research task to start tracking progress.</span></div>`;
  return `<div class="task-table-wrap"><table class="task-table"><thead><tr><th>Task</th><th>Research phase</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due</th><th>Actions</th></tr></thead><tbody>${arr
    .map(
      t =>
        `<tr><td>${state.page==="tasks"?pick(t):""}<button class="text-link task-title" data-edit="${t.id}" title="Edit task">${esc(t.title)}</button></td><td>${esc(t.phase)}</td><td>${esc(t.assignee_name || 'Unassigned')}</td><td>${statusPill(t.status)}</td><td>${priorityPill(t.priority)}</td><td>${t.due_date ? shortDate(t.due_date + 'T12:00:00') : '—'}</td><td><div class="inline-actions"><button class="tiny-btn" data-edit="${t.id}">Edit</button>${t.status !== 'Done' ? `<button class="tiny-btn" data-complete="${t.id}" title="Mark completed">✓</button>` : ''}<button class="tiny-btn" data-delete-task="${t.id}" title="Delete task">✕</button></div></td></tr>`
    )
    .join('')}</tbody></table></div>`;
}

let nextWorkScope = 'mine';

function nextWorkPanel() {
  const mine = nextWorkScope === 'mine';
  const tasks = state.data.tasks.filter(t => t.status !== 'Done' &&
    (!mine || String(t.assignee_id) === String(state.user.id)));
  tasks.sort((a,b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) ||
    (a.title || '').localeCompare(b.title || ''));
  const controls = '<div role="group" aria-label="Task scope">'+
    [['mine','My work'],['team','Team work']].map(([key,label]) =>
      '<button type="button" class="tiny-btn" data-next-work="'+key+'" aria-pressed="'+(key===nextWorkScope)+'">'+label+'</button>').join(' ')+'</div>';
  const rows = tasks.map(t => {
    const sources = (t.source_ids || []).map(id => recordLink('file',id)).filter(Boolean).join(' ');
    return '<tr><th scope="row"><button class="text-link" data-edit="'+Number(t.id)+'">'+esc(t.title)+'</button></th>'+
      '<td>'+esc(t.phase || '—')+'</td><td>'+esc(t.assignee_name || 'Unassigned')+'</td>'+
      '<td>'+esc(t.due_date ? shortDate(t.due_date+'T12:00:00') : 'No due date')+'</td>'+
      '<td>'+statusPill(t.status)+'</td><td>'+sources+relatedNotes('task_id',t.id)+'</td></tr>';
  });
  const body = rows.length ? '<div class="task-table-wrap"><table class="task-table"><thead><tr>'+
    ['Task','Phase','Owner','Due','Status','Linked research'].map(label => '<th scope="col">'+label+'</th>').join('')+
    '</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>' :
    '<p>'+(mine?'You have no assigned open tasks. Choose Team work to see the workspace queue.':'The team has no open tasks.')+'</p>';
  return '<section class="card panel section-spacer"><div class="panel-heading"><h2>My next work</h2>'+controls+
    '</div>'+body+'<button class="text-link" data-go="tasks">Open task board ↗</button></section>';
}

document.addEventListener('click',event => {
  const control = event.target.closest('[data-next-work]');
  if (!control || state.page !== 'overview') return;
  nextWorkScope = control.dataset.nextWork === 'team' ? 'team' : 'mine';
  render();
  document.querySelector('[data-next-work="'+nextWorkScope+'"]')?.focus();
});

function overviewPage() {
  const tasks = state.data.tasks,
    done = tasks.filter(t => t.status === 'Done').length,
    active = tasks.filter(t => t.status === 'In progress').length,
    blocked = tasks.filter(t => t.status === 'Blocked').length,
    percent = tasks.length ? Math.round((100 * done) / tasks.length) : 0;
  const f = state.data.files;
  const wsName = state.workspace?.name || 'Shared research workspace';
  return `${pageHeading(esc(wsName.toUpperCase()) + ' · ' + new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase(), 'Good to see you, ' + state.user.name.split(' ')[0] + '.', 'Here is the current state of your shared research workspace.', `<button class="button secondary" data-go="team">↗ Invite / team</button>`)}
 <nav class="rf-tools" aria-label="Quick actions"><strong>Quick actions</strong><button class="tiny-btn" data-new-task>New task</button><button class="tiny-btn" data-overview-action="source">Add source</button><button class="tiny-btn" data-overview-action="note">New note</button><button class="tiny-btn" data-go="analysis">Start analysis</button></nav>${nextWorkPanel()}${continuePanel()}${upcomingPanel()}
 <section class="card panel section-spacer"><div class="panel-heading"><h2>Task completion</h2><button class="text-link" data-go="tasks">View task board</button></div><p><strong>${done} of ${tasks.length} tasks complete</strong> · ${percent}%</p><progress aria-label="Completed tasks" max="${tasks.length||1}" value="${done}"></progress></section><div class="section-spacer"> <section class="agent-feature"><div class="eyebrow">✧ RESEARCH COPILOT</div><h3>Update work in seconds.</h3><p>Tell the agent what you accomplished. Review its proposed updates and apply them with one click.</p><form id="quick-form" class="agent-inline"><input name="message" placeholder="e.g. Completed literature synthesis for Section 2" required /><button type="submit">Send ↗</button></form><div class="suggestions"><button data-overview-action="summary">Summarise recent changes</button><button data-overview-action="sources">Sources for my next task</button><button data-prompt="Add task: Compare two primary sources">＋ Add reading task</button></div></section></div>
 ${overviewAnalytics()}<div class="section-spacer"><section class="card panel"><div class="panel-heading">Latest activity <button class="text-link" data-go="activity">View timeline ↗</button></div>${handoverActivity()}</section></div>`;
}

function phaseTasks() {
  const project=projectFilter();
  let arr = project?state.data.tasks.filter(t=>t.project===project):state.data.tasks;
  if(projectSpace.collection)arr=arr.filter(t=>taskCollection(t)===projectSpace.collection);
  if (state.phaseFilter !== 'All') arr = arr.filter(t => t.phase === state.phaseFilter);
  if (state.page === 'mine') arr = arr.filter(t => t.assignee_id === state.user.id);
  return arr;
}

function filteredTasks() {
  let arr = phaseTasks();
  if(state.quickFilter==='mine')arr=arr.filter(t=>t.assignee_id===state.user.id);
  if(state.quickFilter==='blocked')arr=arr.filter(t=>t.status==='Blocked');
  if(state.quickFilter==='due')arr=arr.filter(t=>t.status!=='Done'&&t.due_date&&t.due_date<=shiftDate(today(),3));
  if(assigneeFilter!==null)arr=arr.filter(t=>(t.assignee_id||0)===assigneeFilter);
  if(dueFilter)arr=arr.filter(t=>t.status!=='Done'&&t.due_date&&t.due_date<today());
  if(openOnly)arr=arr.filter(t=>t.status!=='Done');
  if (state.filter !== 'All') arr = arr.filter(t => t.status === state.filter);
  if (state.search)
    arr = arr.filter(t =>
      [t.title, t.description, t.assignee_name, t.phase, t.task_group, t.activity_type].join(' ').toLowerCase().includes(state.search.toLowerCase())
    );
  return arr;
}

const labPrompts = {
  Problem: 'What question are you trying to answer?',
  Concept: 'Which idea, principle or assumption guides the work?',
  Solution: 'What did you do or try?',
  Analysis: 'What did you observe, and how do you interpret it?',
  Takeaway: 'What can you conclude, or what should you check next?'
};
function readReport(text) {
  const blocks = splitLabNotes(text);
  if (!blocks.some(b => b.label)) return null;
  const entries = {};
  for (const {label, text} of blocks.filter(b => b.label)) {
    entries[label] = [entries[label], text].filter(Boolean).join('\n\n');
  }
  return { entries, preamble: blocks.filter(b => !b.label).map(b => b.text).join('\n') };
}
function reportFields(entries = {}) {
  return `<fieldset class="report-fields"><legend>Lab report</legend>${labLabels.map(label =>
    `<label class="lab-block lab-${label.toLowerCase()}"><strong>${label}</strong><textarea class="field" data-report-entry="${label}" rows="2" placeholder="${labPrompts[label]}">${esc(entries[label] || '')}</textarea></label>`
  ).join('')}</fieldset>`;
}
function taskReportAction(task) {
  const existing = readReport(task.description);
  if (!existing && state.workspace.role === 'viewer') return '';
  const label = state.workspace.role === 'viewer' ? 'View report' : existing ? 'Continue report' : 'Add lab report';
  return `<button class="button secondary small task-report-action" data-edit="${task.id}" data-open-report>${label}</button>`;
}
function notebookTaskReports() {
  const tasks = state.data.tasks.filter(t => (!projectSpace.project || t.project === projectSpace.project)
    && (!projectSpace.collection || taskCollection(t) === projectSpace.collection) && readReport(t.description));
  if (!tasks.length) return '';
  return `<section class="nb-task-reports"><h2>Task lab reports</h2>${tasks.map(t =>
    `<div><span>${esc(t.title)}</span>${taskReportAction(t)}</div>`).join('')}</section>`;
}

function renderTaskNotes(description, report = false) {
  const blocks = splitLabNotes(description);
  const section = ({label, text}) => label
    ? `<section class="lab-block lab-${label.toLowerCase()}"><strong>${label}</strong><p>${esc(text) || '—'}</p></section>`
    : `<p class="task-prose">${esc(text)}</p>`;
  if (!report) return blocks.filter(b => b.text || b.label).map(section).join('');
  const preamble = blocks.filter(b => !b.label && b.text);
  return [...preamble, ...labLabels.map(label => ({
    label, text: blocks.filter(b => b.label === label).map(b => b.text).filter(Boolean).join('\n')
  }))].map(section).join('');
}

function phaseReport() {
  const heading = [projectFilter() || state.workspace.name, collectionLabel(projectSpace.collection), state.phaseFilter === 'All' ? 'All phases' : state.phaseFilter].filter(Boolean).join(' · ');
  return `<section class="lab-document"><header><p>${esc(heading)}</p><h2>Lab report</h2><button type="button" class="button secondary" data-print-report disabled>🖨️ Print / Save PDF</button></header><div data-report-body aria-live="polite">Loading phase tasks…</div></section>`;
}

async function loadPhaseReport(target) {
  const params = new URLSearchParams({ project: projectFilter(), collection: projectSpace.collection,
    phase: state.phaseFilter, mine: String(state.page === 'mine') });
  try {
    const { tasks } = await api('/lab-report?' + params);
    if (!target.isConnected) return;
    target.innerHTML = tasks.map(task => {
      const images = task.images.map(file => `<figure><img src="/api/files/${encodeURIComponent(file.id)}/download?display=image" alt="${esc(file.name)}"><figcaption>${esc(file.name)}</figcaption></figure>`).join('');
      return `<article><h3>${esc(task.title)}</h3>${renderTaskNotes(task.description, true)}${images}</article>`;
    }).join('') || '<p>No tasks in this phase.</p>';
    target.closest('.lab-document').querySelector('[data-print-report]').disabled = false;
  } catch (error) {
    target.textContent = error.message;
    const retry = document.createElement('button');
    retry.className = 'button secondary';
    retry.textContent = 'Retry';
    retry.onclick = () => { target.textContent = 'Loading phase tasks…'; loadPhaseReport(target); };
    target.append(' ', retry);
  }
}

document.addEventListener('click', async event => {
  if (event.target.closest('[data-report-toggle]')) {
    reportView = !reportView;
    render();
    document.querySelector('[data-report-toggle]')?.focus();
  }
  const print = event.target.closest('[data-print-report]');
  if (print) {
    print.disabled = true;
    try {
      const images = [...print.closest('.lab-document').querySelectorAll('img')];
      await Promise.all(images.map(image => image.decode()));
      if (print.isConnected) window.print();
    } catch { toast('An attached image could not load. Refresh before printing.', true); }
    finally { print.disabled = false; }
  }
});

function tasksPage() {
  const controls=boardTools();
  const title = pageHeading('',state.page==='mine'?'My work':'Tasks',state.page==='mine'?'Your assignments across this workspace.':'',libWritable()?'<button class="button solid" data-new-task>+ New Task</button>':'');
  const phaseBar = `<div class="lab-phase"><label>Research phase <select class="field" id="phase-filter" aria-label="Filter by phase"><option value="All">All phases</option>${phases.map(p => `<option ${state.phaseFilter === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label><button type="button" class="button secondary" data-report-toggle aria-pressed="${reportView}">📄 Report View</button></div>`;
  if (reportView) return title + phaseBar + phaseReport();
  return title + phaseBar +
    `<section class="card panel tb-panel">${controls}<details class="project-filters" ${state.search||state.filter!=='All'||state.phaseFilter!=='All'||state.quickFilter?'open':''}><summary>Filter</summary><div class="filter-bar"><div class="search-box"><input class="field" id="task-search" placeholder="Search tasks..." value="${esc(state.search)}" /></div><select class="field" id="status-filter" aria-label="Filter by status"><option value="All">All statuses</option>${statuses.map(s => `<option ${state.filter === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>${['mine','blocked','due'].map((id,i)=>'<button class="tiny-btn" aria-pressed="'+(state.quickFilter===id)+'" data-quick-task="'+id+'">'+['Assigned to me','Blocked','Due soon'][i]+'</button>').join('')} <button data-reset-board class="text-link">Clear filters</button></details><p id="task-count">${filteredTasks().length} tasks</p><div id="task-table-target">${boardContent()}</div></section>`;
}
function agentPage() {
  const messages = state.messages.length
    ? state.messages
    : [
        {
          role: 'assistant',
          text: 'Welcome to your research copilot. I can turn updates into proposed task changes, create research notes, and summarize your project. Every write action requires your confirmation.'
        }
      ];
  const proposals = state.pendingActions.length
    ? `<div class="action-review"><strong>PROPOSED CHANGES · REVIEW BEFORE APPLYING</strong><ul>${state.pendingActions.map(a => `<li>${esc(describeAction(a))}</li>`).join('')}</ul><div class="action-buttons"><button class="button teal small" id="confirm-actions">✓ Apply ${state.pendingActions.length} update(s)</button><button class="button secondary small" id="discard-actions">Discard</button></div></div>`
    : '';
  return `${pageHeading('NATURAL LANGUAGE WORKFLOW', 'AI research agent', 'Talk to your project workspace instead of navigating multiple forms.', `<span class="meta-tag">${state.aiEnabled ? 'AI-POWERED' : 'QUICK COMMAND MODE'}</span>`)}<div class="agent-page-layout"><section class="card panel agent-main"><div class="panel-heading">✧ Research copilot <span class="small-text muted">Actions require approval</span></div><div class="chat-scroll" id="chat-scroll">${messages.map(m => `<div class="chat-bubble ${m.role}">${esc(m.text)}</div>`).join('')}</div>${proposals}<form id="agent-form" class="agent-compose"><textarea id="agent-message" name="message" rows="2" placeholder="Type what you completed, started, or want to add..." required maxlength="3000"></textarea><button class="button solid" type="submit">Send ↗</button></form><p class="muted" style="font-size:10px">${state.aiEnabled ? 'Commands are sent securely from the server to the configured AI provider.' : 'Add OPENAI_API_KEY on the server for full natural-language AI. Basic commands work without it.'}</p></section><aside class="card panel"><div class="panel-heading">Things you can ask</div>${['“Completed literature review matrix”', '“Started chapter revision”', '“Add task: Compare two translations”', '“Note: Check the edition before citing this passage”', '“Show project progress”'].map(x => `<button class="mini-tip text-link" data-prompt="${esc(x.slice(1, -1))}" style="text-align:left;display:block;width:100%;white-space:normal">${esc(x)} ↗</button>`).join('')}<div class="hint" style="margin-top:22px">The agent will never mark work complete or add notes without presenting the proposed changes for your approval.</div></aside></div>`;
}

function describeAction(a) {
  if (a.type === 'add_task') return 'Create task: ' + a.title;
  if (a.type === 'add_note') return 'Add research note: ' + a.body.slice(0, 140);
  if (a.type === 'update_task') {
    const t = state.data.tasks.find(t => t.id === a.taskId);
    return 'Set ' + (t?.title || 'task #' + a.taskId) + ' to ' + a.status;
  }
  return 'Unknown action';
}

// =========================================================================
// LITERATURE REVIEW & RESEARCH LIBRARY
// =========================================================================

function baseLibraryFilter() {
  let arr = state.data.files || [];
  if (state.libStatusFilter !== 'All') {
    arr = arr.filter(f => (f.reading_status || 'To Read') === state.libStatusFilter);
  }
  if (state.libPhaseFilter !== 'All') {
    arr = arr.filter(f => (f.project_phase || 'Other') === state.libPhaseFilter);
  }
  if (state.libSearch) {
    const q = state.libSearch.toLowerCase();
    arr = arr.filter(f => {
      const rev = f.ai_review_data || {};
      const cit = f.citation_meta || {};
      return [
        f.original_name,
        f.uploader_name,
        f.reading_status,
        f.project_phase,
        (f.tags || []).join(' '),
        f.user_notes,
        cit.authors,
        cit.title,
        cit.year,
        rev.objective,
        rev.methodology,
        rev.key_findings
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }
  return arr;
}

function isTextExtractable(filename) {
  return /\.(pdf|docx|txt|csv|md|json|inp|dat|log|sta|msg|py)$/i.test(filename);
}

function renderFileListOrMatrix(files) {
  if (!files.length) {
    return empty(
      '▤',
      state.data.files.length ? 'No matching papers' : 'No research files yet',
      state.data.files.length
        ? 'Try clearing your search or status/phase filters.'
        : 'Upload your first research document and it will appear here for your team.'
    );
  }

  if (state.libView === 'matrix') {
    return `<div class="task-table-wrap"><table class="task-table">
      <thead>
        <tr>
          <th style="width:28px"><input type="checkbox" data-select-group ${files.every(f => state.selectedFiles.includes(f.id)) ? 'checked' : ''} /></th>
          <th>Paper / File</th>
          <th>Phase & Status</th>
          <th>Objective & Methodology</th>
          <th>Evidence & Concepts</th>
          <th>Key Findings & Gaps</th>
          ${dimensions().map(k=>'<th>'+esc(k)+'</th>').join('')}
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${files
          .map(f => {
            const rev = f.ai_review_data;
            const cit = f.citation_meta || {};
            const checked = state.selectedFiles.includes(f.id);
            return `<tr data-lib-row="${f.id}" draggable="${libWritable()}">
              <td><input type="checkbox" data-select-file="${f.id}" ${checked ? 'checked' : ''} /></td>
              <td style="min-width:170px">
                <button class="lib-star" data-lib-action="pin" data-value="${f.id}" aria-label="Toggle pin" ${libWritable()?'':'disabled'}>${libFlags.Pinned(f)?'★':'☆'}</button>
                <button class="lib-title" data-lib-action="preview" data-value="${f.id}">${esc(f.original_name)}</button>
                <small>${esc(cit.authors||'')} ${esc(cit.year||'')}</small>
                <div>${(f.tags||[]).slice(0,3).map(t=>libButton('tag',t,'#'+t)).join(' ')} ${f.tags?.length>3?libButton('preview',f.id,'+'+(f.tags.length-3)):''}</div>
              </td><td>${libSelector(f)} ${libSelector(f,true)}</td>
              <td style="min-width:210px;max-width:260px;white-space:normal;font-size:12px">
                ${
                  rev
                    ? `<div><strong>Obj:</strong> ${esc((rev.objective || '—').slice(0, 140))}${rev.objective?.length > 140 ? '…' : ''}</div>
                       <div style="margin-top:4px"><strong>Method:</strong> ${esc((rev.methodology || '—').slice(0, 140))}${rev.methodology?.length > 140 ? '…' : ''}</div>`
                    : `<span class="muted">Not extracted yet. Click <strong>Analyze</strong>.</span>`
                }
              </td>
              <td style="min-width:180px;max-width:230px;white-space:normal;font-size:12px">
                ${rev ? esc((rev.governing_equations_and_params || '—').slice(0, 180)) + (rev.governing_equations_and_params?.length > 180 ? '…' : '') : '<span class="muted">—</span>'}
              </td>
              <td style="min-width:210px;max-width:260px;white-space:normal;font-size:12px">
                ${
                  rev
                    ? `<div><strong>Findings:</strong> ${esc((rev.key_findings || '—').slice(0, 140))}${rev.key_findings?.length > 140 ? '…' : ''}</div>
                       <div style="margin-top:4px" class="muted"><strong>Gaps:</strong> ${esc((rev.limitations_and_gaps || '—').slice(0, 110))}</div>`
                    : '<span class="muted">—</span>'
                }
              </td>
              ${dimensions().map(k=>'<td><button class="text-link" data-dimension="'+f.id+'" data-key="'+esc(k)+'">'+esc(cit.dimensions?.[k]||'Add value')+'</button></td>').join('')}
              <td>
                <div class="inline-actions" style="flex-wrap:wrap">
                  <button class="tiny-btn" data-new-dimension="${f.id}">Add dimension</button>
                  <button class="button solid small" data-open-review="${f.id}">✧ Analyze</button>
                  ${libMenu(f)}
                </div>
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table></div>`;
  }

  return files.map(libRow).join('');
}

function renderActiveReviewDrawer() {
  if (!state.activeReviewFileId) return '';
  const f = state.data.files.find(x => x.id === state.activeReviewFileId);
  if (!f) return '';
  const rev = f.ai_review_data;
  const cit = f.citation_meta || {};
  const extractable = isTextExtractable(f.original_name);

  return `<div id="file-summary" class="card panel section-spacer" style="border-left:3px solid var(--accent,#0d9488)">
    <button class="button secondary" data-preview="${f.id}">Open source preview</button>
  <div class="mini-tip"><strong>Linked tasks</strong> ${state.data.tasks.filter(t => t.source_ids?.includes(f.id)).map(t => recordLink('task',t.id)).join(' ') || 'No linked tasks yet.'}
    ${relatedNotes('source_id',f.id)}${recordHistory('file',f.id)}</div>
    <div class="panel-heading" style="flex-wrap:wrap;gap:8px">
      <span>✧ Literature Review & Notes · <strong>${esc(f.original_name)}</strong></span>
      <div class="inline-actions" style="flex-wrap:wrap">
        ${
          extractable
            ? `<button class="button secondary small" data-summarize="${f.id}" data-force="${rev ? '1' : '0'}" ${state.aiEnabled ? '' : 'disabled'}>
                ${rev ? '↻ Re-analyze Paper' : '✧ Run AI Extraction'}
              </button>`
            : ''
        }
        ${canCite(f)?`<button class="button secondary small" data-copy-bibtex="${f.id}">Copy BibTeX</button>`:''}
        <button class="button secondary small" data-send-to-notebook="${f.id}">＋ Send to Research Notebook</button>
        <button class="button secondary small" data-task-from-file="${f.id}">＋ Follow-up Task</button>
        <button class="text-link" id="dismiss-summary">Close ✕</button>
      </div>
    </div>

    ${
      cit.title || cit.authors
        ? `<div class="hint" style="margin-bottom:14px">
            <strong>${esc(cit.title || f.original_name)}</strong><br/>
            <span class="small-text">${esc(cit.authors || '')} ${cit.year ? `(${esc(cit.year)})` : ''} ${cit.journal ? `· <em>${esc(cit.journal)}</em>` : ''}</span>
          </div>`
        : ''
    }

    ${
      rev
        ? `<div class="two-col" style="margin-bottom:16px">
            <div class="mini-tip"><strong>1. Research Objective</strong><p style="margin:6px 0 0;white-space:pre-wrap">${esc(rev.objective || '—')}</p></div>
            <div class="mini-tip"><strong>2. Methodology & Model</strong><p style="margin:6px 0 0;white-space:pre-wrap">${esc(rev.methodology || '—')}</p></div>
            <div class="mini-tip"><strong>3. Evidence, Concepts & Parameters</strong><p style="margin:6px 0 0;white-space:pre-wrap">${esc(rev.governing_equations_and_params || '—')}</p></div>
            <div class="mini-tip"><strong>4. Key Findings & Conclusions</strong><p style="margin:6px 0 0;white-space:pre-wrap">${esc(rev.key_findings || '—')}</p></div>
          </div>
          <div class="mini-tip" style="margin-bottom:16px"><strong>5. Limitations & Research Gaps</strong><p style="margin:6px 0 0;white-space:pre-wrap">${esc(rev.limitations_and_gaps || '—')}</p></div>
          ${rev.truncated ? '<div class="hint" style="margin-bottom:14px">Note: Middle sections were truncated to fit model context limits.</div>' : ''}`
        : extractable
          ? `<div class="hint" style="margin-bottom:16px">No structured AI review cached yet. Click <strong>Run AI Extraction</strong> above to extract Objective, Methodology, Evidence, Findings, and BibTeX automatically.</div>`
          : ''
    }

    <form id="file-notes-form" data-file-id="${f.id}">
      <div class="two-col" style="margin-bottom:10px">
        <label style="display:block">
          <span class="small-text"><strong>Topic Tags</strong> (comma-separated)</span>
          <input name="tags" class="field" value="${esc((f.tags || []).join(', '))}" placeholder="e.g. Methodology, Baseline, Simulation, Theory" />
        </label>
        <div style="display:flex;gap:10px">
          <label style="flex:1">
            <span class="small-text"><strong>Reading Status</strong></span>
            <select name="reading_status" class="field">
              ${readingStatuses.map(s => `<option ${(f.reading_status || 'To Read') === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select>
          </label>
          <label style="flex:1">
            <span class="small-text"><strong>Project Phase</strong></span>
            <select name="project_phase" class="field">
              ${phases.map(p => `<option ${(f.project_phase || 'Other') === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
            </select>
          </label>
        </div>
      </div>
      <label style="display:block">
        <span class="small-text"><strong>Personal Literature Notes, Evidence & Concepts</strong></span>
        <textarea name="user_notes" class="field" rows="4" placeholder="Record a passage and page number, an archival reference, a model assumption or your interpretation...">${esc(f.user_notes || '')}</textarea>
      </label>
      <div style="display:flex;justify-content:flex-end;margin-top:10px">
        <button type="submit" class="button solid small">✓ Save Notes & Tags</button>
      </div>
    </form>
  </div>`;
}

function renderComparisonPanel() {
  if (!state.comparisonPapers || state.comparisonPapers.length < 2) return '';
  const papers = state.comparisonPapers;
  const rows = [
    { label: 'Citation / Year', fn: p => `${p.citation_meta?.authors || '—'} (${p.citation_meta?.year || '—'})` },
    { label: 'Phase & Status', fn: p => `${p.project_phase || 'Other'} · ${p.reading_status || 'To Read'}` },
    { label: 'Objective', fn: p => p.ai_review_data?.objective || 'Not extracted yet' },
    { label: 'Methodology', fn: p => p.ai_review_data?.methodology || 'Not extracted yet' },
    { label: 'Evidence & Concepts', fn: p => p.ai_review_data?.governing_equations_and_params || 'Not extracted yet' },
    { label: 'Key Findings', fn: p => p.ai_review_data?.key_findings || 'Not extracted yet' },
    { label: 'Limitations & Gaps', fn: p => p.ai_review_data?.limitations_and_gaps || 'Not extracted yet' },
    { label: 'Your Notes', fn: p => p.user_notes || '—' }
  ];

  return `<div id="comparison-panel" class="card panel section-spacer" style="border-left:3px solid #6366f1">
    <div class="panel-heading">
      <span>⇄ Side-by-Side Literature Comparison (${papers.length} papers)</span>
      <button class="text-link" id="close-comparison">Close ✕</button>
    </div>
    <div class="task-table-wrap">
      <table class="task-table">
        <thead>
          <tr>
            <th style="width:160px">Dimension</th>
            ${papers.map(p => `<th style="min-width:240px">${esc(p.original_name)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              r => `<tr>
                <td><strong>${esc(r.label)}</strong></td>
                ${papers.map(p => `<td style="white-space:normal;vertical-align:top;font-size:12px">${esc(r.fn(p))}</td>`).join('')}
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  </div>`;
}

let uploadReport = null;
let uploading = false;
function uploadFeedback() {
  if (!uploadReport || uploadReport.workspace !== state.workspace?.id) return '';
  const {done,total,failures,current} = uploadReport;
  return '<p>' + (current ? 'Uploading ' + esc(current) + '… · ' : '') + done + ' of ' + total + ' uploaded</p>' +
    failures.map(message => '<div class="small-text">' + esc(message) + '</div>').join('');
}
let libraryScope, library;
function libraryState() {
  const key = personalKey('library');
  if (key !== libraryScope) {
    libraryScope = key;
    library = {project:'',collection:'', tag:'', flags:new Set(), group:'None (Flat List)', sort:'Newest First', collapsed:new Set(), strip:false};
  }
  return library;
}
const libWritable = () => state.workspace.role !== 'viewer';
const fileOrganization = f => f.citation_meta?.library || {};
const fileCollections = f => fileOrganization(f).collections || [];
const projectFileCollections = (file,project) => fileCollections(file).filter(n=>!fileOrganization(file).excludedCollections?.[project]?.includes(n));
const suggestedCollections = () => state.data.libraryReset?[]:['Literature Review','Chai Parametric Runs','Pulse Loading Models',...readPersonal('empty-collections',[])].filter(n=>!state.data.removedCollectionSuggestions?.includes(n));
const libNames = () => [...new Set([...projectCollections(projectSpace.project),...suggestedCollections(),...(state.data.libraryCollections||[]).map(c=>c.name),...state.data.files.flatMap(fileCollections)])];
const collectionProject = name => (state.data.libraryCollections||[]).find(c=>c.name===name)?.project || '';
const projectFiles = (file,project) => {
  const projects=fileOrganization(file).projects||[];
  return projects.length?projects.includes(project):fileCollections(file).some(name=>collectionProject(name)===project);
};
const writeOrganization = (kind,name,project) => api('/library/organization',{method:'POST',body:{kind,name,project}});
const fileExt = f => f.original_name.split('.').pop().toLowerCase();
const canCite = f => !/^(inp|dat|csv|xlsx?|odb|log|sta|msg|json|zip|py)$/.test(fileExt(f));
const libFlags = {
  'Extracted':f=>Boolean(f.ai_review_data), 'Key/Cited':f=>['Cited','Key Reference'].includes(f.reading_status),
  'Has Notes':f=>Boolean(f.user_notes?.trim()), 'Pinned':f=>Boolean(fileOrganization(f).pinned),
  'Unreviewed':f=>(f.reading_status||'To Read')==='To Read'
};
const libSorts=['Newest First','Recently Modified','Alphabetical (A–Z)','File Size','Reading Status'];
const libGroups=['None (Flat List)','Project','Project Phase','File Type','Tag / Topic','Upload Date'];
const libOptions=(items,chosen)=>items.map(s=>`<option ${s===chosen?'selected':''}>${esc(s)}</option>`).join('');
const libButton=(action,value,label,active=false)=>`<button type="button" class="lib-chip${active?' chosen':''}" data-lib-action="${action}" data-value="${esc(value)}" aria-pressed="${active}">${esc(label)}</button>`;
function filteredFiles(){
  const l=libraryState();
  const files=baseLibraryFilter().filter(f=>projectSpace.project?projectMaterials(f)&&(!l.tag||f.tags?.includes(l.tag))&&[...l.flags].every(k=>libFlags[k](f)):(!l.unfiled||!(state.data.libraryProjects||[]).some(p=>projectFiles(f,p)))&&(!l.project||projectFiles(f,l.project))&&(!l.collection||fileCollections(f).includes(l.collection))&&(!l.tag||f.tags?.includes(l.tag))&&[...l.flags].every(k=>libFlags[k](f)));
  const modified=f=>Math.max(Date.parse(f.modified_at||f.created_at)||0,Date.parse(f.ai_review_data?.analyzed_at)||0);
  return files.sort((a,b)=>Number(libFlags.Pinned(b))-Number(libFlags.Pinned(a))||
    (l.sort===libSorts[1]?modified(b)-modified(a):l.sort===libSorts[2]?a.original_name.localeCompare(b.original_name):l.sort===libSorts[3]?b.bytes-a.bytes:l.sort===libSorts[4]?readingStatuses.indexOf(a.reading_status||'To Read')-readingStatuses.indexOf(b.reading_status||'To Read'):Date.parse(b.created_at)-Date.parse(a.created_at))||b.id-a.id);
}
function groupLabels(f){
  switch(libraryState().group){
    case 'Project':{
      const projects=[...new Set([...(fileOrganization(f).projects||[]),...fileCollections(f).map(collectionProject).filter(Boolean)])];
      return projects.length?projects:['Outside projects'];
    }
    case 'Project Phase':return [f.project_phase||'Other'];
    case 'File Type':return [fileExt(f)==='inp'?'Simulation inputs':/^(pdf|docx?|txt|md)$/.test(fileExt(f))?'Papers & documents':'Outputs / data'];
    case 'Tag / Topic':return f.tags?.length?[...new Set(f.tags)]:['Untagged'];
    case 'Upload Date':{
      const now=new Date(),week=new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getDay()+6)%7);
      const d=new Date(f.created_at);return [d>=week?'This Week':d>=new Date(now.getFullYear(),now.getMonth(),1)?'Earlier This Month':'Older'];
    }
    default:return [''];
  }
}
function libSelector(f,phase=false){
  const value=phase?(f.project_phase||'Other'):(f.reading_status||'To Read');
  const tone={'Skimming':'amber','Cited':'green','Key Reference':'green','Numerical':'blue','Literature review':'violet','Deep Read':'violet'}[value]||'neutral';
  return `<select class="lib-pill ${tone}" aria-label="${phase?'Project phase':'Reading status'}" data-file-${phase?'phase':'status'}="${f.id}" ${libWritable()?'':'disabled'}>${libOptions(phase?phases:readingStatuses,value)}</select>`;
}
function libMenu(f){
  const id=f.id;
  return `<details class="lib-menu"><summary aria-label="More actions for ${esc(f.original_name)}">⋮</summary><div>
    <button data-open-review="${id}">Analyze file</button>
    <label>Reading status ${libSelector(f)}</label><label>Project phase ${libSelector(f,true)}</label>
    ${libWritable()?renameButton('file',id)+libButton('to-project',id,'Add to project')+libButton('tags',id,'Tag file'):''}
    ${canCite(f)?`<button data-copy-bibtex="${id}">Copy BibTeX</button>`:''}<button data-download="${id}">Download</button>${labFileButton(f)}
    ${libWritable()?`<button data-lib-action="assign" data-value="${id}">Add to Collection</button><button class="danger" data-delete-file="${id}">Delete</button>`:''}</div></details>`;
}
function libRow(f){
  const id=f.id,ext=fileExt(f),pin=libFlags.Pinned(f),tags=f.tags||[];
  return `<article class="lib-row" data-lib-row="${id}" draggable="${libWritable()}">
    <input type="checkbox" data-select-file="${id}" aria-label="Select ${esc(f.original_name)}" ${state.selectedFiles.includes(id)?'checked':''}>
    <button class="lib-star" data-lib-action="pin" data-value="${id}" aria-label="${pin?'Unpin':'Pin'} ${esc(f.original_name)}" aria-pressed="${pin}" ${libWritable()?'':'disabled'}>${pin?'★':'☆'}</button>
    <span class="lib-ext ${/^(pdf|inp|docx|csv|xlsx)$/.test(ext)?ext:''}">${esc(ext.toUpperCase().slice(0,6))}</span>
    <div class="lib-info"><button class="lib-title" data-lib-action="preview" data-value="${id}">${esc(f.original_name)}</button>
    <small>${esc(f.citation_meta?.authors||f.uploader_name)}</small>
    ${tags.slice(0,2).map(t=>libButton('tag',t,'#'+t)).join(' ')} ${tags.length>2?libButton('preview',id,'+'+(tags.length-2)):''}</div>
    <time class="explorer-date">${shortDate(f.created_at)}</time><span class="explorer-size">${formatBytes(f.bytes)}</span><div class="lib-tools">${libMenu(f)}</div></article>`;
}
function libRows(files){
  if(state.libView==='matrix')return renderFileListOrMatrix(files);
  return '<div class="explorer-columns" aria-hidden="true"><span>Name</span><span>Date added</span><span>Size</span></div>'+files.map(libRow).join('');
}
function groupedLibrary(files){
  if(!files.length)return empty('⌕',state.data.files.length?'No matching files':'Your library is empty',state.data.files.length?'Clear a filter or try a different search.':'Upload files or import a reference to begin.');
  if(library.group===libGroups[0])return libRows(files);
  const groups=new Map();
  for(const f of files)for(const key of groupLabels(f)){if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}
  return [...groups].map(([key,items])=>`<section class="lib-group"><button aria-expanded="${!library.collapsed.has(key)}" data-lib-action="group" data-value="${esc(key)}">${library.collapsed.has(key)?'▸':'▾'} ${esc(key)} <span>${items.length}</span></button>${library.collapsed.has(key)?'':libRows(items)}</section>`).join('');
}
function libActive(){
  const l=library;
  const filters=[['collection',projectSpace.project?'':l.collection],['tag',l.tag],['search',state.libSearch],['phase',l.project||state.libPhaseFilter==='All'?'':state.libPhaseFilter],['status',state.libStatusFilter==='All'?'':state.libStatusFilter],...[...l.flags].map(k=>['flag',k])].filter(([,v])=>v);
  return filters.length?'<span>All files /</span> '+filters.map(([k,v])=>libButton('remove-'+k,v,v+' ×',true)).join(' ')+libButton('clear','','Clear all'):'';
}
function libBulk(){
  const count=state.selectedFiles.length;
  if(!count)return '';
  return `<aside class="lib-bulk" aria-label="Selected file actions"><strong>${count} selected</strong>
  ${count>=2?'<button class="lib-chip" id="compare-selected-btn">Compare files</button>':''}
  ${count===1?`<button class="lib-chip" data-open-review="${state.selectedFiles[0]}">Analyze</button>`:libButton('analyze-selection','','Analyze')}${libWritable()?libButton('tags','','Tag files')+libButton('to-project','','Add to project'):''}
  <details class="lib-menu"><summary>More</summary><div>${libWritable()?libButton('assign','','Add to collection')+libButton('phase','','Move to phase')+libButton('status','','Change status')+'<button class="danger" data-lib-action="delete">Delete selected</button>':''}
  ${libButton('bib','','Export BibTeX')}<button data-lib-action="compare" ${count<2?'disabled':''}>Compare in AI agent</button></div></details><button class="lib-chip" id="clear-selected-btn" aria-label="Clear selection">×</button></aside>`;
}
function explorerLocation(kind,action,value,name,count){
  return `<button type="button" class="explorer-item" data-lib-action="${action}" data-value="${esc(value)}">
    <i aria-hidden="true" class="explorer-icon ${kind}"></i><span><strong>${esc(name)}</strong>
    <small>${count} file${count===1?'':'s'}</small></span></button>`;
}
function projectNavigation(all){
  const l=libraryState(),project=l.project,projects=state.data.libraryProjects||[];
  const phase=state.libPhaseFilter;
  const current=l.collection|| (phase!=='All'?phase:l.unfiled?'Unfiled files':l.browseFiles?'All files':'');
  const path='<nav class="explorer-path" aria-label="Folder path">'+libButton('project','','Research library')+
    (project?' <span>›</span> '+libButton('project',project,project):'')+
    (current?' <span>›</span> <strong>'+esc(current)+'</strong>':'')+'</nav>';
  if(current)return path;
  const contents=project?all.filter(f=>projectFiles(f,project)):all;
  const location=(kind,action,value,label,count)=>explorerLocation(kind,action,value,label,count);
  const group=(title,items)=>items.length?'<section class="explorer-section"><h2>'+title+'</h2><div class="explorer-grid">'+items.join('')+'</div></section>':'';
  const shortcuts=[location('folder','scope-all','','All files',contents.length)];
  let groups='';
  if(project){
    const phaseNames=[...new Set([...phases,...contents.map(f=>f.project_phase||'Other')])];
    const topicItems=phaseNames.map(name=>location('folder','subsection',name,name,contents.filter(f=>(f.project_phase||'Other')===name).length));
    const populated=topicItems.filter((_,i)=>contents.some(f=>(f.project_phase||'Other')===phaseNames[i]));
    const emptyTopics=topicItems.filter(item=>!populated.includes(item));
    groups=group('Folders',populated)+group('Collections',libNames().filter(n=>collectionProject(n)===project).map(n=>location('folder','collection',n,n,contents.filter(f=>fileCollections(f).includes(n)).length)));
    if(emptyTopics.length)groups+='<details class="explorer-empty"><summary>Empty folders ('+emptyTopics.length+')</summary><div class="explorer-grid">'+emptyTopics.join('')+'</div></details>';
  }else{
    groups=group('Projects',projects.map(name=>location('drive','project',name,name,all.filter(f=>projectFiles(f,name)).length)));
    shortcuts.push(location('folder','unfiled','','Unfiled files',all.filter(f=>!projects.some(name=>projectFiles(f,name))).length));
  }
  return path+'<div class="explorer-locations">'+groups+group('File locations',shortcuts)+'</div>';
}
function libraryMetrics(files){
  return '<div class="library-metrics">'+libButton('scope-all','',files.length+' files')+
    ['Extracted','Key/Cited'].map(k=>libButton('flag',k,files.filter(libFlags[k]).length+' '+k,library.flags.has(k))).join('')+'</div>';
}
function librarySettings(project){
  const actions=(project&&libWritable()?libButton('add-project-files','','Add existing files')+libButton('delete-project','','Delete project'):'')+
    (state.workspace.role==='owner'?libButton('reset-library','','Manage / Reset Library'):'');
  return actions?'<details class="lib-menu"><summary aria-label="Library settings">⋮</summary><div>'+actions+'</div></details>':'';
}
async function confirmLibraryDeletion(mode,ids=[],targetProject=library.project){
  const workspaceId=state.workspace.id,project=mode==='project'?targetProject:undefined;
  const scope={mode,workspaceId,project,ids};
  const summary=await api('/library/manage',{method:'POST',body:{...scope,preview:true}});
  if(state.workspace.id!==workspaceId)return;
  const n=summary.files,files=n+' file'+(n===1?'':'s');
  const title=mode==='reset'?'Reset research library?':mode==='project'?'Delete '+project+'?':'Delete '+files+'?';
  const fields=mode==='reset'?
    '<p>Permanently erase '+summary.projects+' projects, '+summary.collections+' saved collections and '+files+' in <strong>'+esc(state.workspace.name)+'</strong>. File links in tasks and notes will be removed.</p><label>Type <strong>DELETE ALL</strong> to confirm<input class="field" name="confirmation" autocomplete="off" spellcheck="false"></label>':
    mode==='project'?'<p>Collections in this project will be available under All files.</p><label><input type="radio" name="scope" value="keep" checked> Delete project only. Keep '+files+' in All files.</label><label><input type="radio" name="scope" value="erase"> Delete project and permanently erase '+files+', including from other projects.</label>':
    '<p>Permanently remove the selected files from this workspace and its projects? This cannot be undone.</p>';
  const dlg=libDialog(title,'<form>'+fields+'<p role="alert"></p><footer><button type="button" data-lib-action="close" class="button secondary">Cancel</button> <button class="button erase" type="submit" '+(mode==='reset'?'disabled':'')+'>'+esc(mode==='reset'?'Reset library':mode==='project'?'Delete project':'Delete selected')+'</button></footer></form>');
  const form=dlg.querySelector('form'),submit=form.querySelector('[type=submit]');
  form.oninput=()=>{submit.disabled=mode==='reset' && form.elements.confirmation.value!=='DELETE ALL';};
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled)return;
    submit.disabled=true;
    try{
      await api('/library/manage',{method:'POST',body:{...scope,token:summary.token,confirmation:form.elements.confirmation?.value,deleteFiles:form.elements.scope?.value==='erase'}});
      dlg.close();
      if(state.workspace.id!==workspaceId)return;
      if(mode!=='selected'){library.project=library.collection=library.tag=state.libSearch='';library.flags.clear();state.libPhaseFilter=state.libStatusFilter='All';}
      state.selectedFiles=[];await reload();toast(mode==='reset'?'Research library reset':mode==='project'?'Project deleted':'Selected files deleted');
    }catch(error){form.querySelector('[role=alert]').textContent=error.message;submit.disabled=false;}
  };
}

function addProjectFiles(){
  const project=library.project,phase=state.libPhaseFilter;
  const eligible=state.data.files.filter(f=>!projectFiles(f,project)||(phase!=='All'&&(f.project_phase||'Other')!==phase));
  const dlg=libDialog('Add files to '+(phase==='All'?project:phase),`<form><p>${esc(project)}${phase==='All'?'':' / '+esc(phase)}${phase==='All'?'':'. Adding files sets their project phase to '+esc(phase)+'.'}</p>
    <input class="field" type="search" aria-label="Find files to add" placeholder="Find a file">
    <div class="lib-pick">${eligible.map(f=>`<label><input type="checkbox" value="${f.id}"> ${esc(f.original_name)}</label>`).join('')||'All workspace files are already here.'}</div>
    <button class="button solid" disabled>Add selected files</button></form>`);
  const form=dlg.querySelector('form'),submit=form.querySelector('button');
  form.oninput=e=>{
    if(e.target.type==='search')for(const label of form.querySelectorAll('.lib-pick label'))label.hidden=!label.textContent.toLowerCase().includes(e.target.value.toLowerCase());
    submit.disabled=!form.querySelector('input:checked');
  };
  form.onsubmit=async e=>{
    e.preventDefault();submit.disabled=true;
    const ids=Array.from(form.querySelectorAll('input:checked'),el=>Number(el.value));
    dlg.close();await libBatch(ids,id=>libPatch(id,{library:{addProject:project},...(phase==='All'?{}:{project_phase:phase})}));
  };
}

function filesPage(){
  const l=libraryState(),all=state.data.files,shown=filteredFiles(),freq=new Map();
  for(const f of all)for(const t of new Set(f.tags||[]))freq.set(t,(freq.get(t)||0)+1);
  const top=[...freq].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,7);
  const flag=k=>libButton('flag',k,k,l.flags.has(k));
  const scoped=projectSpace.project?all.filter(projectMaterials):l.project?all.filter(f=>projectFiles(f,l.project)):all;
  return `<section class="lib-shell card library-workbench explorer ${state.libSearch||l.flags.size||l.tag||state.libStatusFilter!=='All'?'explorer-filtered':''}"><header class="library-heading"><div>
  <h1>${projectSpace.project?'Materials':'Library'}</h1>${libraryMetrics(scoped)}</div><div class="library-actions">
  ${!l.project&&libWritable()?libButton('new-project','','+ New project'):''}
  ${l.project&&libWritable()?libButton('add-project-files','','Add from library'):''}
  ${libWritable()?'<details class="lib-filter-menu"><summary class="button solid">+ Add Research</summary><div class="lib-filter-panel library-add">':''}
  ${libWritable() ? `<button id="browse-files" title="Upload research files up to 15 MiB each" class="button solid">+ Upload Files</button><input type="file" multiple hidden id="file-input" accept=".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.json,.inp,.dat,.log,.sta,.msg,.odb,.py,.png,.jpg,.jpeg,.webp,.gif,.zip,.mp3,.wav,.m4a,.ogg,.mp4,.webm">
  <input id="source-identifier" class="field" aria-label="Import DOI / arXiv ID" placeholder="Import DOI / arXiv ID"><button class="button secondary" id="import-reference">Import</button>` : ''}${libWritable()?'</div></details>':''}${librarySettings(l.project)}</div></header>
  <div id="upload-feedback" role="status">${uploadFeedback()}</div>
  ${projectSpace.project?'':projectNavigation(all)}
  <div class="lib-searchline"><div class="lib-find"><input id="lib-search" class="field" type="search" autocomplete="off" aria-label="Search library" placeholder="Search files, tags, notes or authors   /" value="${esc(state.libSearch)}"><div id="lib-suggest"></div></div>
  ${flag('Pinned')}<details class="lib-filter-menu"><summary>Filters</summary><div class="lib-filter-panel">${projectSpace.project?'':`<strong>Collections</strong><div class="lib-chips">${libButton('collection','','All collections',!l.collection)+libNames().filter(n=>!l.project||collectionProject(n)===l.project).map(n=>libButton('collection',n,n,l.collection===n)).join('')+(libWritable()?libButton('new','','+ New collection')+(l.project?libButton('move-in','','Move collection here'):''):'')}</div>`}<strong>Reading status and phase</strong>  <select id="lib-status-filter" class="field" aria-label="Filter by reading status"><option value="All">All statuses</option>${libOptions(readingStatuses,state.libStatusFilter)}</select>
  <select id="lib-phase-filter" class="field" aria-label="Filter by project phase"><option value="All">All phases</option>${libOptions(phases,state.libPhaseFilter)}</select>
  <div class="lib-chips">${top.map(([t])=>libButton('tag',t,'#'+t,l.tag===t)).join('')}${['Has Notes','Pinned','Unreviewed'].map(flag).join('')}</div>
  </div></details></div>

  <div class="explorer-results"><div id="lib-active" class="lib-chips">${libActive()}${l.collection&&!projectSpace.project&&libWritable()?collectionDeleteButton(l.collection):''}</div>
  <div class="lib-view"><input type="checkbox" id="lib-select-all" aria-label="Select all matching files" ${shown.length&&shown.every(f=>state.selectedFiles.includes(f.id))?'checked':''} ${shown.length?'':'disabled'}><strong id="lib-count">${shown.length} of ${all.length} files</strong>
  <details class="lib-menu rf-display"><summary>View options</summary><div><label>Sort <select class="lib-pill" id="lib-sort">${libOptions(libSorts,l.sort)}</select></label><label>Group by <select class="lib-pill" id="lib-group">${libOptions(libGroups,l.group)}</select></label>
  <button class="lib-chip ${state.libView==='list'?'chosen':''}" data-lib-view="list">List View</button><button class="lib-chip ${state.libView==='matrix'?'chosen':''}" data-lib-view="matrix">Literature Matrix</button></div></details></div>
  <div id="visual-panel">${visualPanel(shown)}</div><div id="lib-files-target">${!shown.length&&l.project&&!state.libSearch&&!l.flags.size&&!l.tag&&!l.collection&&state.libStatusFilter==='All'?empty('▤',state.libPhaseFilter==='All'?'No files in this project yet':'No files in '+state.libPhaseFilter+' yet',libWritable()?'Add existing files or upload a file to this subsection.':'Files added by your team will appear here.'):groupedLibrary(shown)}</div></div></section>${libBulk()}${renderActiveReviewDrawer()}${renderComparisonPanel()}`;
}
function libSuggestions(){
  const q=state.libSearch.trim().toLowerCase(),box=$('lib-suggest');
  if(!q){box.replaceChildren();return;}
  const fields={'File Name':f=>[f.original_name],'Tag':f=>f.tags||[],'Note content':f=>[f.user_notes],'Author':f=>[f.citation_meta?.authors]};
  box.innerHTML=Object.entries(fields).map(([label,get])=>{
    const matches=new Map();
    for(const f of state.data.files.filter(projectMaterials))for(const item of get(f)){
      const value=String(item||''),index=value.toLowerCase().indexOf(q);
      if(index>=0&&!matches.has(value)&&matches.size<4)matches.set(value,{id:f.id,text:value.slice(Math.max(0,index-24),index+90)});
    }
    return matches.size?`<section><strong>${label}</strong>${[...matches].map(([v,m])=>libButton(label==='Tag'?'suggest-tag':label==='Author'?'author':'preview',label==='Tag'||label==='Author'?v:m.id,m.text)).join('')}</section>`:'';
  }).join('');
}
function libDialog(title,body,drawer=false){
  $('library-dialog')?.remove();
  const dlg=document.createElement('dialog');dlg.id='library-dialog';dlg.className=drawer?'lib-drawer':'lib-modal';
  dlg.setAttribute('aria-labelledby','lib-dialog-title');
  dlg.innerHTML=`<header><h2 id="lib-dialog-title">${esc(title)}</h2><button aria-label="Close" class="lib-chip" data-lib-action="close">×</button></header>${body}`;
  document.body.append(dlg);dlg.addEventListener('close',()=>dlg.remove(),{once:true});dlg.showModal();return dlg;
}
function libPreview(f){
  if(imageSource(f)){openVisual(f);return;}
  const meta=f.citation_meta||{},w=libWritable();
  const entries=Object.entries(meta).filter(([k,v])=>k!=='library'&&v!==null&&v!=='');
  const dlg=libDialog(f.original_name,`<dl><dt>File type</dt><dd>${esc(f.mime_type)} · ${formatBytes(f.bytes)}</dd><dt>Uploaded</dt><dd>${esc(f.uploader_name)} · ${timeDate(f.created_at)}</dd>
  ${entries.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(typeof v==='object'?JSON.stringify(v):v)}</dd>`).join('')}</dl>
  <form id="lib-preview-form"><fieldset ${w?'':'disabled'}>
  <label>Notes<textarea class="field" name="notes" rows="5" maxlength="20000">${esc(f.user_notes)}</textarea></label>
  <label>Tags (comma-separated)<input class="field" name="tags" value="${esc((f.tags||[]).join(', '))}"></label>
  <label>Reading status<select class="field" name="status">${libOptions(readingStatuses,f.reading_status||'To Read')}</select></label>
  <label>Project phase<select class="field" name="phase">${libOptions(phases,f.project_phase||'Other')}</select></label>
  <fieldset><legend>Collections</legend>${libNames().map(n=>`<label><input type="checkbox" name="collection" value="${esc(n)}" ${projectFileCollections(f,projectSpace.project).includes(n)?'checked':''}> ${esc(n)}</label>`).join('')}</fieldset>
  ${w?'<button class="button solid">Save changes</button>':''}</fieldset></form>
  <p>Linked tasks ${state.data.tasks.filter(t=>t.source_ids?.includes(f.id)).map(t=>recordLink('task',t.id)).join(' ')||'—'}</p>
  <footer>${w?'<button class="tiny-btn danger" data-delete-file="'+f.id+'">Delete file</button>':''} <button class="tiny-btn" data-file-question="${f.id}">Ask AI</button> ${labFileButton(f)} <button class="button solid" data-open-review="${f.id}">✧ Analyze</button> <button class="button secondary" data-download="${f.id}">Download</button></footer>`,true);
  dlg.dataset.previewId=f.id;
  dlg.querySelector('[data-open-review]').addEventListener('click',()=>dlg.close());
  dlg.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const form=e.target,values=new FormData(form),tags=[...new Set(values.get('tags').split(',').map(x=>x.trim()).filter(Boolean))];
    if(tags.length>25||tags.some(t=>t.length>40))return toast('Use up to 25 tags of 40 characters each.',true);
    const selected=values.getAll('collection'),before=projectFileCollections(f,projectSpace.project);
    const patch={};
    for(const [k,v,old] of [['user_notes',values.get('notes'),f.user_notes||''],['reading_status',values.get('status'),f.reading_status||'To Read'],['project_phase',values.get('phase'),f.project_phase||'Other']])if(v!==old)patch[k]=v;
    if(JSON.stringify(tags)!==JSON.stringify(f.tags||[]))patch.tags=tags;
    form.querySelector('button').disabled=true;
    try{
      if(Object.keys(patch).length)await libPatch(f.id,patch);
      for(const n of selected.filter(n=>!before.includes(n)))await libPatch(f.id,{library:{add:n,project:projectSpace.project}});
      for(const n of before.filter(n=>!selected.includes(n)))await libPatch(f.id,{library:{remove:n}});
      dlg.close();await reload({quiet:true});toast('File details saved');
    }catch(err){toast(err.message,true);form.querySelector('button').disabled=false;}
  };
}
const libPatch=(id,body)=>api('/files/'+id+'/metadata',{method:'PATCH',body});
function libChoice(title,options,callback){
  const dlg=libDialog(title,`<form><label>${esc(title)}${options?`<select class="field" required>${libOptions(options,'')}</select>`:'<input class="field" required maxlength="80" autocomplete="off">'}</label><button class="button solid">Apply</button></form>`);
  dlg.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const value=dlg.querySelector('select,input').value.trim();if(!value)return;
    e.submitter.disabled=true;try{await callback(value);dlg.close();}catch(err){toast(err.message,true);e.submitter.disabled=false;}
  };
}
async function libBatch(ids,operation){
  const scope=libraryScope,failed=[];
  for(const id of ids){if(scope!==personalKey('library'))break;try{await operation(id);}catch(err){failed.push([id,err.message]);}}
  if(scope!==personalKey('library'))return;
  if(failed.length)state.selectedFiles=failed.map(([id])=>id);
  await reload({quiet:true});
  toast(failed.length?`${failed.length} file(s) failed: ${failed[0][1]}`:'Library updated',Boolean(failed.length));
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-lib-action]'),row=e.target.closest('[data-lib-row]');
  if(!b){if(!e.target.closest('.lib-find'))$('lib-suggest')?.replaceChildren();if(row&&!e.target.closest('a,button,input,select,summary,details'))libPreview(state.data.files.find(f=>f.id===Number(row.dataset.libRow)));return;}
  const l=libraryState(),v=b.dataset.value||'',a=b.dataset.libAction,id=Number(v),ids=id?[id]:[...state.selectedFiles];
  const f=state.data.files.find(f=>f.id===id);
  try{
    if(a==='close'){b.closest('dialog').close();return;}
    if(a==='project'&&v){openProject(v);return;}
    if(a==='preview'){if(f)libPreview(f);return;}
    if(a==='pin'){b.disabled=true;await libPatch(id,{library:{pinned:!libFlags.Pinned(f)}});await reload({quiet:true});return;}
    if(a==='assign'||a==='phase'||a==='status'){
      libChoice({assign:'Add to Collection',phase:'Change Phase',status:'Change Status'}[a],a==='assign'?libNames():a==='phase'?phases:readingStatuses,value=>libBatch(ids,id=>libPatch(id,a==='assign'?{library:{add:value,project:projectSpace.project}}:{[a==='phase'?'project_phase':'reading_status']:value})));return;
    }
    if(a==='analyze-selection'){
      if(ids.length)await handleAgent('Analyze the selected research files. Summarize the evidence for each file and cite its source.',ids);
      return;
    }
    if(a==='to-project'){
      const projects=state.data.libraryProjects||[];
      if(!projects.length){toast('Create a project first.');return;}
      libChoice('Add to project',projects,name=>libBatch(ids,id=>libPatch(id,{library:{addProject:name}})));
      return;
    }
    if(a==='new-project'){projectForm('create');return;}
    if(a==='new'){
      libChoice('New collection',null,async name=>{
        if(libNames().includes(name))throw Error('A collection with this name already exists. Choose Move collection here to change its project.');
        await writeOrganization('collection',name,l.project);l.collection=name;await reload({quiet:true});
      });return;
    }
    if(a==='move-in'){
      const choices=libNames().filter(n=>collectionProject(n)!==l.project);
      if(!choices.length){toast('All collections are already in this project.');return;}
      libChoice('Move collection into '+l.project,choices,async name=>{
        await writeOrganization('move',name,l.project);l.collection='';await reload({quiet:true});
      });return;
    }
    if(a==='project'){l.browseFiles=l.unfiled=false;l.project=v;l.collection='';state.libPhaseFilter='All';l.flags.clear();l.tag=state.libSearch='';state.libStatusFilter='All';l.collapsed.clear();}
    if(a==='subsection'){state.libPhaseFilter=v===state.libPhaseFilter?'All':v;l.collection='';}
    if(a==='add-project-files'){addProjectFiles();return;}
    if(a==='remove-project'){l.project='';l.collection='';state.libPhaseFilter='All';}
    if(['delete','delete-project','reset-library'].includes(a)){await confirmLibraryDeletion({'delete':'selected','delete-project':'project','reset-library':'reset'}[a],a==='delete'?ids:[]);return;}
    if(a==='unfiled'){l.unfiled=true;l.browseFiles=true;}
    if(a==='scope-all'){l.browseFiles=true;l.unfiled=false;l.flags.clear();l.tag=l.collection=state.libSearch='';state.libPhaseFilter=state.libStatusFilter='All';}
    if(a==='tags'){
      libChoice('Add tags (comma-separated)',null,async value=>{
        const tags=value.split(',').map(t=>t.trim()).filter(Boolean);
        await api('/library/tags',{method:'POST',body:{ids,tags,workspaceId:state.workspace.id}});await reload({quiet:true});
      });return;
    }
    if(a==='bib'){
      const files=state.data.files.filter(f=>ids.includes(f.id)&&canCite(f));
      if(files.length)downloadText('researchflow-references.bib',files.map(buildBibtexFallback).join('\n\n'),'application/x-bibtex');else toast('Select a reference file to export.',true);return;
    }
    if(a==='compare'){await handleAgent('Compare these '+ids.length+' selected research files. Cite each source and identify similarities, differences, and gaps in the available evidence.',ids);return;}
    if(a==='clear'){l.unfiled=false;l.browseFiles=true;l.flags.clear();l.tag=l.collection=l.project=state.libSearch='';state.libStatusFilter=state.libPhaseFilter='All';}
    if(a==='remove-phase')state.libPhaseFilter='All';
    if(a==='remove-status')state.libStatusFilter='All';
    if(a==='remove-search')state.libSearch='';
    if(a==='remove-tag')l.tag='';
    if(a==='remove-collection')l.collection='';
    if(a==='remove-flag')l.flags.delete(v);
    if(a==='collection'){l.collection=v;l.flags.delete('Pinned');}
    if(a==='flag'){if(l.flags.has(v))l.flags.delete(v);else l.flags.add(v);}
    if(a==='tag')l.tag=l.tag===v?'':v;
    if(a==='suggest-tag'){l.tag=v;state.libSearch='';}
    if(a==='author')state.libSearch=v;
    if(a==='group'){if(l.collapsed.has(v))l.collapsed.delete(v);else l.collapsed.add(v);}
    if(a==='strip')l.strip=!l.strip;
    render();
  }catch(err){b.disabled=false;toast(err.message,true);}
});
document.addEventListener('change',e=>{
  if(e.target.id==='lib-group'){library.group=e.target.value;library.collapsed.clear();render();}
  if(e.target.id==='lib-sort'){library.sort=e.target.value;render();}
});
document.addEventListener('keydown',e=>{
  if(state.page!=='files'||document.querySelector('dialog[open]')||!$('lib-search'))return;
  if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')||(e.key==='/'&&!e.target.closest('input,textarea,select,[contenteditable]'))){
    e.preventDefault();e.stopImmediatePropagation();$('lib-search').focus();$('lib-search').select();
  }
  if(e.key==='Escape')$('lib-suggest')?.replaceChildren();
  if(e.key==='ArrowDown'&&e.target.id==='lib-search'&&$('lib-suggest').querySelector('button')){e.preventDefault();$('lib-suggest').querySelector('button').focus();}
},true);
const dismissibleMenus='details.lib-menu, details.lib-filter-menu';
const menuTimers=new WeakMap();
document.addEventListener('pointerout',event=>{
  if(event.pointerType!=='mouse')return;
  const menu=event.target.closest(dismissibleMenus);
  if(!menu?.open||menu.contains(event.relatedTarget))return;
  clearTimeout(menuTimers.get(menu));
  menuTimers.set(menu,setTimeout(()=>{if(!menu.matches(':hover'))menu.open=false;},240));
});
document.addEventListener('pointerover',event=>{
  const menu=event.target.closest(dismissibleMenus);
  if(menu)clearTimeout(menuTimers.get(menu));
});
document.addEventListener('pointerdown',event=>{
  for(const menu of document.querySelectorAll(dismissibleMenus))if(menu.open&&!menu.contains(event.target))menu.open=false;
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  for(const menu of document.querySelectorAll(dismissibleMenus))if(menu.open){
    menu.open=false;
    menu.querySelector('summary')?.focus();
  }
});
document.addEventListener('dragstart',e=>{const row=e.target.closest('[data-lib-row]');if(row&&libWritable())e.dataTransfer.setData('application/x-researchflow-file',row.dataset.libRow);});
let libDragDepth=0;
function libEndDrag(){libDragDepth=0;document.body.classList.remove('lib-dropping');}
document.addEventListener('dragenter',e=>{if(state.page==='files'&&libWritable()&&e.dataTransfer.types.includes('Files')){libDragDepth++;document.body.classList.add('lib-dropping');}});
document.addEventListener('dragleave',()=>{if(libDragDepth&&!--libDragDepth)libEndDrag();});
document.addEventListener('dragend',libEndDrag);
document.addEventListener('dragover',e=>{if(state.page==='files'&&(e.dataTransfer.types.includes('Files')||e.target.closest('[data-lib-action="collection"]')))e.preventDefault();});
document.addEventListener('drop',async e=>{
  if(state.page!=='files')return;libEndDrag();
  if(e.dataTransfer.files.length){e.preventDefault();if(libWritable())uploadFiles(Array.from(e.dataTransfer.files));return;}
  const target=e.target.closest('[data-lib-action="collection"]'),id=Number(e.dataTransfer.getData('application/x-researchflow-file'));
  if(libWritable()&&target?.dataset.value&&state.data.files.some(f=>f.id===id)){e.preventDefault();await libBatch([id],id=>libPatch(id,{library:{add:target.dataset.value,project:projectSpace.project}}));}
});

const libraryStyle=document.createElement("style");
libraryStyle.textContent=`.lib-shell{position:relative;padding:clamp(12px,2vw,26px);margin-bottom:78px;color:#163c40}
.lib-projects,.lib-ingest,.lib-strip,.lib-view,.lib-chips,.lib-searchline,.lib-tools,.lib-bulk,.lib-drawer footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.lib-projects{padding:14px 0 9px;border-bottom:1px solid #dfebe8}.lib-projects strong{margin-right:5px}.lib-projects .chosen{background:#195a53;color:white}.lib-ingest{padding-bottom:14px;border-bottom:1px solid #dce7e5}.lib-ingest .field{width:min(320px,100%)}.lib-strip{padding:16px 0}.lib-strip .lib-title{margin-right:8px}
.lib-chip,.lib-pill,.lib-star,.lib-menu summary,.lib-menu button,.lib-title,.lib-group>button{font:inherit;cursor:pointer;color:inherit}
.lib-chip,.lib-pill{font-size:.82rem;border:1px solid #cfdfdc;background:white;border-radius:100px;padding:5px 10px}.lib-chip:hover,.lib-chip.chosen,.lib-menu button:hover{background:#e1f2ed;color:#075647;border-color:#91bdb2}.lib-chip.chosen{font-weight:650}
.lib-searchline{margin:5px 0 10px}.lib-searchline>select{width:auto}.lib-find{position:relative;flex:1;min-width:min(240px,100%)}
#lib-suggest:not(:empty){position:absolute;top:100%;left:0;right:0;z-index:8;padding:10px;background:white;border:1px solid #b8d0ca;border-radius:10px;box-shadow:0 10px 22px #133e3820;max-height:42vh;overflow:auto}
#lib-suggest section strong{display:block;font-size:.78rem;color:#45675f;margin:7px}#lib-suggest button{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:0;text-align:left}
.lib-chips:not(:empty){margin-bottom:10px}.lib-view{border-block:1px solid #dce7e5;margin-top:12px;padding:12px 0}.lib-view strong{margin-right:auto}.lib-view label{display:flex;align-items:center;gap:4px;font-size:.8rem}
.lib-row{display:flex;align-items:center;gap:9px;padding:13px 1px;border-bottom:1px solid #e2ebe8;cursor:pointer}.lib-row:hover{background:#f6faf9}.lib-info{min-width:0;flex:1}.lib-info small{display:block;color:#546d6a;font-size:.78rem}.lib-title{border:0;background:none;text-align:left;font-weight:650;padding:0;overflow-wrap:anywhere}.lib-info .lib-chip{font-size:.72rem;padding:2px 7px;margin-top:4px}
.lib-star{background:none;border:0;font-size:1.3rem;padding:1px;color:#546c66}.lib-star[aria-pressed=true]{color:#986309}
.lib-ext{font-size:.71rem;font-weight:750;letter-spacing:.025em;border-radius:6px;padding:6px;background:#edf1f1;color:#425c59}.lib-ext.pdf{background:#ffe8e6;color:#9c3e38}.lib-ext.inp,.lib-pill.blue{background:#dceff2;color:#165c68}.lib-ext.docx,.lib-pill.violet{background:#ede8ff;color:#564486}.lib-ext.csv,.lib-ext.xlsx,.lib-pill.green{background:#dff2df;color:#286138}.lib-pill.amber{background:#fff0d2;color:#795115}.lib-tools .lib-pill{max-width:145px}
.lib-menu{position:relative}.lib-menu summary{list-style:none;padding:4px 10px;font-size:20px}.lib-menu>div{position:absolute;right:0;z-index:6;min-width:155px;background:white;border:1px solid #ccddd9;border-radius:8px;padding:4px;box-shadow:0 6px 22px #163c4020}.lib-menu button{display:block;text-align:left;width:100%;background:none;border:0;padding:8px}.danger,.lib-menu .danger{color:#a03136}
.lib-group>button{display:block;width:100%;border:0;background:#eef5f3;text-align:left;font-weight:650;padding:10px;margin:7px 0}.lib-group>button span{background:white;border-radius:20px;padding:2px 8px;font-size:.78rem}
.lib-bulk{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:9;justify-content:center;width:max-content;max-width:95vw;border:1px solid #94b5ae;background:#173f40;color:white;border-radius:12px;padding:10px 14px;box-shadow:0 6px 24px #133d3933;animation:lib-rise .16s ease-out}.lib-bulk button{color:#153f3a}.lib-bulk .danger{color:#9a2727}.lib-shell button:disabled,.lib-bulk button:disabled{opacity:.5;cursor:default}
.lib-modal,.lib-drawer{color:#173e40;border:1px solid #c7d6d3;background:white;max-width:96vw;padding:22px;box-shadow:0 8px 35px #15353430}.lib-modal{border-radius:12px;width:360px}.lib-drawer{position:fixed;inset:0 0 0 auto;margin:0;width:min(440px,96vw);height:100dvh;max-height:100dvh;overflow:auto}.lib-drawer::backdrop,.lib-modal::backdrop{background:#143b3c45}.lib-drawer header,.lib-modal header{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.lib-drawer h2,.lib-modal h2{font-size:1.22rem;overflow-wrap:anywhere}.lib-drawer dt{font-weight:650;margin-top:8px}.lib-drawer dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}.lib-drawer fieldset{min-width:0;border:0;padding:0}.lib-drawer label,.lib-modal label{display:block;margin:10px 0}.lib-drawer footer{margin-top:15px}.lib-dropping .lib-shell:after{content:"Drop files to upload";display:grid;place-items:center;position:fixed;inset:10%;z-index:15;background:#e5f6f2ef;border:2px dashed #358578;border-radius:16px;pointer-events:none;font-size:1.5rem;font-weight:650}
@keyframes lib-rise{from{bottom:-35px;opacity:0}}
@media(max-width:980px){.lib-row{flex-wrap:wrap}.lib-tools{justify-content:flex-end;flex:1 1 100%}.lib-bulk{bottom:65px}.lib-info{min-width:45%}}
.lib-project-home,.lib-project-detail{padding:20px 0 10px}.lib-project-home header,.lib-project-detail header,.sub-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.lib-project-home h2,.lib-project-detail h2{margin:0;font-size:1.27rem;letter-spacing:-.025em}
.project-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:12px;margin-top:12px}
.accent-0{--ink:#1a6659;--wash:#e2f2e9;--edge:#b3d7c4}.accent-1{--ink:#495a92;--wash:#e9edf9;--edge:#c4cce3}.accent-2{--ink:#8b5730;--wash:#fbefe2;--edge:#e8cfb3}.accent-3{--ink:#78496b;--wash:#f6eaf0;--edge:#dfc4d1}
.project-tile{display:flex;align-items:center;gap:18px;position:relative;min-width:0;padding:20px 18px;text-align:left;cursor:pointer;border:1px solid var(--edge);border-radius:12px;background:linear-gradient(115deg,var(--wash),#fff 160%);color:var(--ink);font:inherit}
.project-tile:hover,.subsection:hover{box-shadow:0 3px 12px #173e4014;border-color:var(--ink)}.project-tile strong{display:block;font-size:1.08rem;overflow-wrap:anywhere}.project-tile small,.lib-project-detail header small{display:block;margin-top:4px;font-size:.8rem;color:#435b59}
.project-tile i{position:relative;display:block;width:46px;height:33px;flex:0 0 46px;background:var(--ink);border-radius:4px 5px 6px 6px;transform:rotate(-5deg);box-shadow:2px 3px 0 var(--edge)}
.project-tile i:before,.project-tile i:after{content:"";position:absolute}.project-tile i:before{background:var(--ink);width:20px;height:7px;left:0;top:-5px;border-radius:4px 7px 0 0}.project-tile i:after{left:6px;right:6px;top:5px;height:3px;border-radius:2px;background:var(--wash)}
.lib-back{border:0;background:none;color:#38675f;font:inherit;cursor:pointer;padding:0 0 9px}.lib-project-detail header{padding-bottom:16px}.lib-project-detail nav{padding:13px 14px;border:1px solid #d8e7e2;background:#f5faf8;border-radius:12px}.sub-head{font-size:.88rem;margin-bottom:10px}
.sub-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr));gap:7px}.subsection{display:flex;align-items:center;gap:8px;min-width:0;padding:9px 10px;border:1px solid #dce6e2;border-radius:7px;background:white;font:inherit;font-size:.85rem;text-align:left;color:#22423e;cursor:pointer}
.subsection[aria-pressed=true]{border-color:var(--ink);background:var(--wash);color:var(--ink);font-weight:650}.subsection b{margin-left:auto;color:var(--ink);font-size:.78rem}.section-mark{height:14px;width:4px;background:var(--ink);border-radius:3px}.more-sections summary,.lib-filter-menu summary{cursor:pointer;font-size:.82rem;font-weight:600}.more-sections summary{margin-top:9px;color:#466c62}.more-sections[open] .sub-grid{margin-top:8px}
.lib-strip{padding:8px 0 11px}.lib-searchline{gap:8px}.lib-filter-menu{position:relative}.lib-filter-menu summary{padding:9px 14px;border:1px solid #cddbd7;border-radius:7px;color:#315e55}.lib-filter-panel{position:absolute;right:0;z-index:7;background:white;box-shadow:0 8px 26px #183e3b24;border:1px solid #cddbd7;border-radius:10px;padding:14px;width:min(330px,85vw)}.lib-filter-panel select{margin-bottom:9px}
.lib-pick{max-height:46vh;overflow:auto;margin:12px 0}.lib-pick label{display:flex;gap:8px;align-items:baseline;overflow-wrap:anywhere}.lib-pick label[hidden]{display:none}.lib-shell .lib-view{margin-top:6px}
@media(max-width:600px){.project-tile{padding:13px}.project-grid{grid-template-columns:1fr}.sub-grid{grid-template-columns:1fr 1fr}.lib-tools{justify-content:flex-start}.lib-project-detail header{align-items:flex-start}}
body:has(.library-workbench) .sidebar{background:#111827}
.library-workbench{container-type:inline-size;min-width:0;border:1px solid #e2e8f0;box-shadow:0 3px 18px #152a3909;border-radius:16px}
.library-heading,.library-actions,.library-phases,.library-metrics,.library-phases>div{display:flex;align-items:center;gap:10px}
.library-heading{justify-content:space-between;align-items:flex-start;gap:14px}.library-heading>div:first-child{min-width:0}
.library-heading h1{font-size:clamp(1.4rem,3vw,2.15rem);line-height:1.18;letter-spacing:-.035em;margin:0 0 6px;color:#142b31;overflow-wrap:anywhere}
.library-actions{flex:none}.library-actions summary.button{color:white;background:#087763;white-space:nowrap;list-style:none}
.library-metrics{gap:0;flex-wrap:wrap}.library-metrics .lib-chip{border:0;border-radius:3px;background:transparent;color:#536572;padding:2px 8px;font-size:.83rem}
.library-metrics .lib-chip:first-child{padding-left:0}.library-metrics .lib-chip+.lib-chip{border-left:1px solid #dde4e8}.library-metrics .chosen{color:#006854;text-decoration:underline}
.library-phases{border-bottom:1px solid #e2e8f0;margin:14px 0;gap:0}.library-phases>div{overflow-x:auto;min-width:0;flex:1;gap:0}
.library-phases>div button{white-space:nowrap;border:0;border-bottom:2px solid transparent;border-radius:0;padding:10px 12px;background:none}
.library-phases>div .chosen{border-color:#078269;color:#076a56}.library-phases summary{font-size:.85rem}.library-phases .lib-menu>div{max-height:45vh;overflow:auto}
.library-workbench .lib-filter-panel{margin-top:5px;max-height:60vh;overflow:auto;border:1px solid #e2e8f0}.library-workbench .lib-filter-panel>strong{display:block;margin:4px 0 7px;font-size:.82rem}
.library-add{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px}.library-add #browse-files{grid-column:1/-1}
.library-workbench .lib-view{gap:8px;border-color:#e2e8f0}.library-workbench .lib-view .lib-chip,.library-workbench .lib-view select{border-radius:6px}
.library-workbench .lib-row{display:grid;grid-template-columns:auto auto auto minmax(0,1fr) auto;gap:9px;padding:14px 5px;border-color:#e2e8f0}
.library-workbench .lib-row:has(input:checked){background:#eaf7f3}.library-workbench .lib-info{min-width:0}.library-workbench .lib-info small,.library-workbench .lib-info .lib-title{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.library-workbench .lib-tools{flex-wrap:nowrap;gap:5px}.library-workbench .lib-tools select{max-width:8.6rem}.library-workbench .lib-menu>div{min-width:174px}.library-workbench .lib-menu button{border:0;border-radius:4px}
.lib-modal .erase{background:#aa2934;color:white}.lib-modal footer{display:flex;justify-content:flex-end;gap:7px}.lib-modal p[role=alert]{color:#9a2530}.lib-modal p:empty{display:none}
.lib-bulk .lib-menu>div{bottom:100%;right:0}.lib-bulk .lib-menu button{color:#183d3a}.lib-bulk .lib-menu summary{font-size:.88rem}
@container(max-width:800px){.library-workbench .lib-row{grid-template-columns:auto auto auto minmax(0,1fr)}.library-workbench .lib-tools{grid-column:4;justify-content:flex-start;flex-wrap:wrap}.lib-view label{min-width:0}}
@container(max-width:500px){.library-heading{display:grid}.library-actions{justify-content:space-between}.library-actions .lib-filter-panel{left:0;right:auto;width:min(285px,78vw)}.library-workbench .lib-searchline{display:grid;grid-template-columns:1fr auto auto}.library-workbench .lib-find{min-width:0}.library-workbench .lib-view strong{flex:1 1 65%}.library-workbench .lib-tools{grid-column:1/-1}.library-workbench .lib-row{gap:6px}.library-workbench .lib-view select{max-width:9rem}}
.library-workbench{font-family:Inter,"Segoe UI",sans-serif;color:var(--ink);background:white}
.library-workbench button,.library-workbench select,.library-workbench summary{font-family:inherit}
.library-workbench .library-heading{padding-bottom:16px;border-bottom:1px solid #e1e8e6}
.rf-projects{margin:20px 0 12px}.rf-projects header,.rf-projects nav{display:flex;align-items:center;gap:8px}
.rf-projects header{justify-content:space-between}.rf-projects h2{font-size:1rem;margin:0}
.rf-projects nav{overflow-x:auto;padding:8px 0 4px}.rf-projects nav button{white-space:nowrap}
.rf-projects .lib-chip,.library-actions>.lib-chip{border-radius:7px;background:#fff;color:var(--ink)}
.rf-projects nav .chosen{background:#076a56;color:white;border-color:#076a56}
.library-workbench .library-phases{margin:0 0 18px;padding:0 4px}
.library-workbench .lib-row{grid-template-columns:auto auto auto minmax(0,1fr) auto;align-items:center}
.library-workbench .lib-row .lib-tools{grid-column:auto}.library-workbench .lib-menu label{display:grid;gap:3px;padding:7px;font-size:.8rem}
.library-workbench .lib-menu select{width:100%;max-width:none}.library-workbench .rf-display summary{font-size:.85rem}
.library-workbench .lib-filter-panel{margin-top:0}.library-workbench .lib-menu[open]{z-index:8}
.library-workbench .lib-menu>div{max-height:55vh;overflow:auto}
/* Projects, folders and file details */
.explorer-path{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:16px 0;padding:9px 12px;border:1px solid #cad5dd;border-radius:5px;color:#274353;background:#f8fafc;font-size:.88rem}
.explorer-path button{border:0;background:none;padding:2px;color:#17556a;font-weight:600}
.explorer-section{margin:18px 0}.explorer-section h2{font-size:1rem;border-bottom:1px solid #d9e0e5;padding-bottom:7px;margin:0 0 8px}
.explorer-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(235px,100%),1fr));gap:5px 14px}
.explorer-item{display:flex;align-items:center;text-align:left;gap:14px;padding:11px;border:1px solid transparent;background:white;color:#202a37;border-radius:5px;cursor:pointer;font:inherit;min-width:0}
.explorer-item:hover,.explorer-item:focus-visible{background:#eaf4fe;border-color:#9dc5ee}.explorer-item span{min-width:0}.explorer-item strong{font-size:.94rem;overflow-wrap:anywhere}.explorer-item small{display:block;margin-top:3px;color:#506271}
.explorer-icon{position:relative;display:inline-block;flex:0 0 43px;height:28px}
.explorer-icon.drive{background:linear-gradient(#eff4f8 0%,#cdd6df 57%,#667889 58%,#465867 100%);border:1px solid #607282;border-radius:5px;box-shadow:0 2px 2px #26354328}
.explorer-icon.drive:after{content:"";position:absolute;bottom:3px;right:5px;width:5px;height:3px;background:#98f3b4;border-radius:1px}
.explorer-icon.folder{height:27px;background:linear-gradient(#ffe99b,#f8c452);border:1px solid #d2962c;border-radius:2px 4px 4px 4px}
.explorer-icon.folder:before{content:"";position:absolute;top:-6px;left:-1px;width:20px;height:6px;background:#f2bd4f;border:1px solid #d2962c;border-bottom:0;border-radius:4px 5px 0 0}
.explorer-empty{margin:10px 0;color:#475969;font-size:.85rem}.explorer-empty summary{cursor:pointer}.explorer-empty .explorer-grid{margin-top:10px}
.explorer:has(.explorer-locations):not(.explorer-filtered) .explorer-results,.explorer-filtered .explorer-locations{display:none}
.explorer.library-workbench .lib-row,.explorer-columns{display:grid;grid-template-columns:18px 24px 42px minmax(0,1fr) 7rem 5rem 32px;gap:8px;align-items:center;padding:8px 4px}
.explorer-columns{background:#f4f7fa;color:#435467;font-size:.78rem;border-bottom:1px solid #d7dfe5}.explorer-columns span:first-child{grid-column:1/5;padding-left:4px}
.explorer-date,.explorer-size{font-size:.8rem;color:#495c68;font-variant-numeric:tabular-nums}
@container(max-width:640px){.explorer.library-workbench .lib-row,.explorer-columns{grid-template-columns:16px 20px 35px minmax(0,1fr) 32px;gap:4px}.explorer-date,.explorer-size,.explorer-columns span:not(:first-child){display:none}}
@media(prefers-reduced-motion:reduce){.lib-bulk{animation:none}}
`;
document.head.append(libraryStyle);

// =========================================================================

const formatBytes = n =>
  n < 1024 ? n + ' bytes' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const empty = (symbol, title, help) =>
  `<div class="empty-state"><div class="empty-symbol">${symbol}</div><strong>${esc(title)}</strong><span>${esc(help)}</span></div>`;

function recordLink(kind, id) {
  const rows = {task: state.data.tasks, file: state.data.files, note: state.data.notes}[kind];
  const row = rows?.find(r => r.id === id);
  if (!row) return '';
  const label = row.title || row.original_name || notebookMetaTitle(row);
  return `<button type="button" class="tiny-btn" data-record="${kind}" data-record-id="${id}">${esc(label)}</button>`;
}

function relatedNotes(key, id) {
  const rows = state.data.notes.filter(n => n[key] === id || n[key==='source_id'?'source_ids':'task_ids']?.includes(id));
  return rows.length ? `<p><strong>Notebook</strong> ${rows.map(n => recordLink('note',n.id)).join(' ')}</p>` : '';
}

function recordHistory(kind, id) {
  const rows = state.data.activities.filter(a => a.record_kind === kind && a.record_id === id);
  return rows.length ? `<details><summary>Recent activity (${rows.length})</summary>${rows.map(a => `<p>${timeDate(a.created_at)} · ${esc(a.actor_name)} · ${esc(activityTitle(a))}</p>`).join('')}</details>` : '';
}

function recordOptions(rows, field) {
  return '<option value="">None</option>' + rows.map(r => `<option value="${r.id}">${esc(r[field])}</option>`).join('');
}

let draftPage=null, notebookWorkspace=null, citationStyle='APA', rendererPromise;
function newDraft(){return {type:state.page==='writing'?'Writing draft':'Research note',id:0,revision:0,taskId:'',sourceId:'',blocks:[{type:'Text',value:''}]};}
function parseBlocks(body){
  if(!body)return [{type:'Text',value:''}];
  return body.split(/(\x60{3}[^\n]*\n[\s\S]*?\n\x60{3}|\$\$[\s\S]*?\$\$)/g).filter(Boolean).flatMap(part=>{
    if(part.startsWith('\x60\x60\x60'))return [{type:'Code',value:part.slice(part.indexOf('\n')+1,-4)}];
    if(part.startsWith('$$'))return [{type:'Equation',value:part.slice(2,-2).trim()}];
    return part.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean).map(x=>x.split('\n').every(l=>l.startsWith('> '))?{type:'Quote',value:x.replace(/^> /gm,'')} : ({type:x.split('\n').every(l=>l.startsWith('|'))?'Table':'Text',value:x}));
  });
}
function serializeBlocks(blocks){
  return blocks.map(({type,value})=>type==='Quote'?value.split('\n').map(line=>'> '+line).join('\n'):type==='Equation'?'$$\n'+value+'\n$$':type==='Code'?'\x60\x60\x60\n'+value+'\n\x60\x60\x60':value).join('\n\n').trim();
}
function ensureRenderers(){
  if(rendererPromise)return rendererPromise;
  const style=url=>{const el=document.createElement('link');el.rel='stylesheet';el.href=url;document.head.append(el);};
  const script=url=>new Promise((resolve,reject)=>{const el=document.createElement('script');el.src=url;el.onload=resolve;el.onerror=reject;document.head.append(el);});
  style('/vendor/katex/katex.min.css');style('/vendor/highlight.css');
  rendererPromise=Promise.all([script('/vendor/katex/katex.min.js'),script('/vendor/highlight.min.js')]).catch(()=>{});
  return rendererPromise;
}
function decorateNotes(){
  ensureRenderers().then(()=>{
    document.querySelectorAll('[data-equation]').forEach(el=>{
      if(window.katex)window.katex.render(el.dataset.equation,el,{displayMode:true,throwOnError:false,trust:false});
    });
    if(window.hljs)document.querySelectorAll('.rf-note-code:not([data-highlighted])').forEach(el=>window.hljs.highlightElement(el));
  });
}
function inlineWidgets(value){
  return String(value).split(/(\[\[(?:cite|file|task|user):\d+\]\])/g).map(part=>{
    const m=part.match(/^\[\[(cite|file|task|user):(\d+)\]\]$/);if(!m)return esc(part).replace(/(?:[\w.-]+\.(?:inp|csv|py|msg|dat|docx|pdf|log|sta)|\*Controls)\b/gi,token=>'<code>'+token+'</code>');
    const id=Number(m[2]);
    if(m[1]==='task'){const t=taskById(id);return t?recordLink('task',id)+' '+statusPill(t.status):'Archived task';}
    if(m[1]==='user')return '<strong>@'+esc(state.data.members.find(u=>u.id===id)?.name||'Former teammate')+'</strong>';
    const f=state.data.files.find(f=>f.id===id);
    if(f && m[1]==='file' && labSaved(f))return labFileButton(f);
    if(f && m[1]==='file' && / figure [0-9]+\.png$/i.test(f.original_name))return '<img loading="lazy" class="lab-note-figure" alt="'+esc(f.original_name)+'" src="/api/files/'+id+'/preview">';
    return !f?'Unavailable source':m[1]==='file'?'<button class="tiny-btn" data-preview="'+id+'">'+esc(f.original_name)+'</button>':recordLink('file',id);
  }).join('');
}
function tableRows(text){return text.split('\n').filter(Boolean).map(l=>l.replace(/^\||\|$/g,'').split('|').map(c=>c.trim()));}
function citationEntry(file){
  if(citationStyle==='BibTeX')return '<pre>'+esc(buildBibtexFallback(file))+'</pre>';
  const c=file.citation_meta||{},title=c.title||file.original_name,authors=c.authors||'',year=c.year||'n.d.',journal=c.journal||'',doi=c.doi?' https://doi.org/'+c.doi:'';
  if(citationStyle==='Chicago')return [authors&&esc(authors)+'.',journal?'“'+esc(title)+'.”':'<i>'+esc(title)+'</i>.',journal&&'<i>'+esc(journal)+'</i>',journal?'('+esc(year)+').':esc(year)+'.'].filter(Boolean).join(' ')+esc(doi);
  if(citationStyle==='MLA')return [authors&&esc(authors)+'.', '“'+esc(title)+'.”', journal&&'<i>'+esc(journal)+'</i>,',esc(year)+'.'].filter(Boolean).join(' ')+esc(doi);
  return esc([authors, '('+year+').',title+'.',journal].filter(Boolean).join(' ')+doi);
}
function displayNote(n){
  const blocks=parseBlocks(n.body);
  const content=blocks.map(b=>{
    if(b.type==='Quote')return '<blockquote>'+inlineWidgets(b.value)+'</blockquote>';
    if(b.type==='Code')return '<pre><code class="rf-note-code">'+esc(b.value)+'</code></pre>';
    if(b.type==='Equation')return '<div data-equation="'+esc(b.value)+'">'+esc(b.value)+'</div>';
    if(b.type==='Table')return '<div class="task-table-wrap"><table class="task-table">'+tableRows(b.value).map((row,i)=>'<tr>'+row.map(c=>i?'<td>'+inlineWidgets(c)+'</td>':'<th>'+inlineWidgets(c)+'</th>').join('')+'</tr>').join('')+'</table></div>';
    return '<p style="white-space:pre-wrap">'+inlineWidgets(b.value)+'</p>';
  }).join('');
  const ids=new Set(noteSources(n)),sources=state.data.files.filter(f=>ids.has(f.id));
  return content+(sources.length?'<h4>References · '+citationStyle+'</h4>'+sources.map(f=>'<div>'+citationEntry(f)+'</div>').join(''):'');
}
function blockEditor(b,i){
  let input='<textarea class="field" rows="'+(b.type==='Text'?3:4)+'" data-block="'+i+'" aria-label="'+b.type+' block">'+esc(b.value)+'</textarea>';
  if(b.type==='Table'){
    const rows=tableRows(b.value);
    input='<div class="task-table-wrap"><table>'+rows.map((r,ri)=>'<tr>'+r.map((c,ci)=>'<td><input class="field" aria-label="Row '+(ri+1)+' column '+(ci+1)+'" data-grid="'+[i,ri,ci].join(',')+'" value="'+esc(c)+'"></td>').join('')+'</tr>').join('')+'</table></div><button type="button" data-grid-row="'+i+'">Add row</button> <button type="button" data-grid-col="'+i+'">Add column</button>';
  }
  return '<section class="mini-tip" data-block-wrap="'+i+'"><div class="panel-heading">'+b.type+'<button type="button" class="text-link" data-remove-block="'+i+'">Remove</button></div>'+input+'</section>';
}
const notebookTypes=['Research note','Simulation log','Lab run','Experimental protocol','Lab report','Close reading','Archival note','Interview note','Conceptual argument','Writing draft'];
const reviewStates=['Unreviewed','In review','Reviewed','Verified'];
const notebookView={open:false,query:'',type:'',source:'',expanded:new Set()};
const noteOptions=(items,selected)=>items.map(item=>'<option '+(item===selected?'selected':'')+'>'+esc(item)+'</option>').join('');
function unpackNote(body){
  const match=body.match(/^<!-- ResearchFlow notebook (.+) -->\n/);
  if(match){
    try{
      const m=JSON.parse(match[1]);
      if(typeof m.title==='string'&&notebookTypes.includes(m.type)&&reviewStates.includes(m.status))
        return {...m,body:body.slice(match[0].length)};
    }catch{}
  }
  return {body,title:'',type:'Research note',status:'Unreviewed'};
}
function packNote(d){
  const extra=serializeBlocks(d.blocks);
  const isReport=d.type==='Lab report';
  if (isReport && !extra && !Object.values(d.report || {}).some(value => value.trim())) throw Error('Fill in at least one report field before saving.');
  const body=isReport ? [extra,labText(d.report)].filter(Boolean).join('\n\n') : extra;
  if(!body)throw Error('Write something before saving the page.');
  const meta={title:(d.title||'').trim(),type:d.type||notebookTypes[0],status:d.status||reviewStates[0]};
  if (isReport) meta.reportStart=extra.length ? extra.length+2 : 0;
  return '<!-- ResearchFlow notebook '+JSON.stringify(meta).replaceAll('<','\\u003c').replaceAll('>','\\u003e')+' -->\n'+body;
}
function notebookReport(meta) {
  const start = Number.isInteger(meta.reportStart) ? meta.reportStart : 0;
  const report = readReport(meta.body.slice(start));
  return { report:report?.entries || {}, extra:report ? meta.body.slice(0,start).trimEnd() : meta.body };
}
function noteDraft(n,meta) {
  const data = meta.type==='Lab report' ? notebookReport(meta) : {extra:meta.body};
  return {title:meta.title,type:meta.type,status:meta.status,id:n.id,revision:n.revision,
    sourceId:n.source_id||'',taskId:n.task_id||'',report:data.report,blocks:meta.type==='Lab report' && !data.extra ? [] : parseBlocks(data.extra)};
}
function noteSources(n){
  const inline=Array.from(n.body.matchAll(/\[\[(?:cite|file):(\d+)\]\]/g),m=>Number(m[1]));
  return [...new Set([n.source_id,...(n.source_ids||[]),...inline].filter(Boolean))];
}
function noteCard(n){
  const meta=unpackNote(n.body),body=meta.body;
  const lab=meta.type==='Lab report' ? notebookReport(meta) : null;
  const lines=body.split(/\n/).map(line=>line.trim()).filter(Boolean);
  const title=meta.title||(lab && 'Lab report')||lines[0]?.slice(0,95)||'Untitled note';
  const summary=(lab ? Object.values(lab.report).filter(Boolean).join(' ') : meta.title?body:lines.slice(1).join(' ')||body).replace(/\[\[(cite|file):(\d+)\]\]/g,(_,kind,id)=>state.data.files.find(f=>f.id===Number(id))?.original_name||'Source').replace(/\s+/g,' ').slice(0,240);
  const expanded=notebookView.expanded.has(n.id),writable=state.workspace.role!=='viewer';
  const sources=noteSources(n),tasks=[...new Set([n.task_id,...(n.task_ids||[])].filter(Boolean))];
  return `<article class="nb-card" id="note-${n.id}" tabindex="-1">
    <div class="nb-byline"><span class="nb-type">${esc(meta.type)}</span><span>${esc(n.author_name)} · ${timeDate(n.created_at)}</span><span class="nb-status">${esc(meta.status)}</span></div>
    <h2><button data-nb-expand="${n.id}" aria-expanded="${expanded}">${esc(title)}</button></h2>
    ${expanded?'<div class="nb-body">'+(lab ? renderTaskNotes(labText(lab.report))+displayNote({...n,body:lab.extra}) : displayNote({...n,body}))+recordHistory('note',n.id)+'</div>':'<p class="nb-summary">'+esc(summary)+'</p>'}
    <div class="nb-links">${tasks.map(id=>recordLink('task',id)).join(' ')} ${sources.map(id=>recordLink('file',id)).join(' ')}</div>
    <footer><button data-nb-expand="${n.id}" aria-expanded="${expanded}">${expanded?'Collapse':'Expand'}</button>
    ${writable?'<button data-edit-note="'+n.id+'">'+(lab?'Continue report':'Edit')+'</button>':''}<button data-note-ai="${n.id}">Ask agent</button><button data-nb-copy="${n.id}">Copy</button>
    ${writable?'<button class="nb-delete" data-delete-note="'+n.id+'">Delete</button>':''}</footer></article>`;
}
function notebookResults(){
  const {query,type,source}=notebookView,q=query.trim().toLowerCase();
  const notes=state.data.notes.filter(projectNote).filter(n=>{
    const m=unpackNote(n.body),ids=noteSources(n);
    if(state.page==='writing'&&m.type!=='Writing draft')return false;
    return (!type||m.type===type||(type==='Science and engineering'&&notebookTypes.slice(1,5).includes(m.type))||(type==='Humanities and social sciences'&&notebookTypes.slice(5).includes(m.type)))&&(!source||ids.includes(Number(source)))&&
      (!q||[m.title,m.body,m.type,m.status,n.author_name,...state.data.files.filter(f=>ids.includes(f.id)).map(f=>f.original_name)].join(' ').toLowerCase().includes(q));
  }).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)||b.id-a.id);
  return '<div class="nb-count">'+notes.length+' '+(notes.length===1?'entry':'entries')+'</div>'+notes.map(noteCard).join('')+
    (notes.length?'':'<p class="nb-empty">'+(state.data.notes.length?'No entries match these filters.':'Your first notebook page will appear here.')+'</p>');
}
const notebookCSS=document.createElement('style');notebookCSS.textContent=`.nb-work{max-width:1060px;margin:0 auto;color:#203538;container-type:inline-size}
.nb-header,.nb-byline,.nb-card footer,.nb-links,.nb-composer .rf-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.nb-header{justify-content:space-between;margin:6px 0 20px}.nb-header h1{font-size:clamp(1.65rem,3vw,2.2rem);letter-spacing:-.035em;margin:0}
.nb-bar,.nb-meta{display:grid;grid-template-columns:minmax(190px,2fr) repeat(3,minmax(100px,1fr));gap:10px}
.nb-work label{display:grid;gap:5px;font-size:.79rem;color:#415453;font-weight:600}.nb-work .field{font:inherit;font-size:.9rem;font-weight:400;width:100%;min-width:0;background:#fff;color:#213432}
.nb-count{font-size:.82rem;color:#526760;margin:18px 0 8px}.nb-card,.nb-composer,.nb-empty{background:#fff;border:1px solid #d9e2e2;border-radius:10px;padding:clamp(14px,2vw,22px);margin-bottom:12px}
.nb-card h2{font-size:1.13rem;margin:10px 0 5px;line-height:1.35}.nb-card button:not(.tiny-btn){background:transparent;border:0;font:inherit;color:inherit;cursor:pointer}.nb-card h2 button{text-align:left;padding:0;font-weight:650}
.nb-byline{color:#516866;font-size:.78rem}.nb-type,.nb-status{padding:3px 7px;border-radius:4px}.nb-type{background:#e5f2ef;color:#21584d;font-weight:650}.nb-status{margin-left:auto;background:#f1f3f6;color:#424e60}
.nb-summary{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.55;color:#465857;margin:5px 0}
.nb-links{gap:5px}.nb-links button{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,monospace}.nb-links:not(:empty){margin:9px 0}
.nb-card footer{border-top:1px solid #e7eceb;padding-top:8px;margin-top:12px;color:#23594e;font-size:.82rem}.nb-card footer button{padding:4px}.nb-card footer .nb-delete{margin-left:auto;color:#96413f}
.nb-body{max-width:78ch;line-height:1.65;overflow-wrap:anywhere}.nb-body pre,.nb-body [data-equation]{max-width:100%;overflow:auto}.nb-body pre{background:#f1f5f6;padding:10px;border-radius:4px}.nb-body blockquote{margin:12px 0;padding:8px 14px;border-left:3px solid #63978a;background:#f4f8f6;font-family:Georgia,serif;white-space:pre-wrap}
.nb-composer .mini-tip{background:#f8faf9;border:1px solid #dfe7e4;padding:12px;margin:10px 0;border-radius:6px}.nb-composer .panel-heading{margin:0 0 8px}.nb-meta{grid-template-columns:2fr 1fr 1fr}.nb-composer details{margin:10px 0}.nb-composer summary{cursor:pointer;font-size:.86rem;color:#285b50}.nb-composer textarea[aria-label="Code block"],.nb-composer textarea[aria-label="Equation block"],.nb-body code{font-family:ui-monospace,monospace}
.nb-work button:focus-visible,.nb-work summary:focus-visible{outline:2px solid #167260;outline-offset:2px}.nb-work button:hover{text-decoration:underline}
@container(max-width:650px){.nb-bar,.nb-meta{grid-template-columns:1fr 1fr}.nb-meta label:first-child,.nb-search{grid-column:1/-1}.nb-card{padding:14px}.nb-status{margin-left:0}}
@container(max-width:380px){.nb-bar,.nb-meta{grid-template-columns:1fr}.nb-header{gap:8px}.nb-card footer{gap:4px}}
`;document.head.append(notebookCSS);
const notebookDrafts=new Map();
function initializeNotebook(){
  const scope=JSON.stringify([state.user.id,state.workspace.id,projectSpace,state.page==='writing'?'writing':'notes']);
  if(notebookWorkspace!==scope){
    if(notebookWorkspace)notebookDrafts.set(notebookWorkspace,draftPage);
    draftPage=notebookDrafts.get(scope)||newDraft();notebookWorkspace=scope;
    Object.assign(notebookView,{open:false,query:'',type:'',source:'',expanded:new Set()});
  }
 }
function notesPage(){
  initializeNotebook();
  const writable=state.workspace.role!=='viewer',open=writable&&notebookView.open;
  const files=state.data.files.filter(f=>state.data.notes.filter(projectNote).some(n=>noteSources(n).includes(f.id)));
  queueMicrotask(decorateNotes);
  return `<section class="nb-work"><header class="nb-header"><h1>${state.page==='writing'?'Writing drafts':'Research notebook'}</h1>
    <div class="nb-create-actions">${writable && state.page==='notes'?'<button class="button secondary" id="nb-new-report">+ New lab report</button>':''}
    ${writable?'<button class="button solid" id="nb-toggle" aria-expanded="'+open+'">'+(open?'Close editor':draftPage.dirty||draftPage.id||draftPage.title||draftPage.blocks.some(b=>b.value)?'Resume draft':'+ New notebook page')+'</button>':''}</div></header>
    ${open?noteComposer(draftPage):''}
    <div class="nb-bar"><label class="nb-search">Search entries<input class="field" id="nb-query" type="search" placeholder="Title, keyword, author or tag" value="${esc(notebookView.query)}"></label>
    <label>Entry type<select class="field" id="nb-type"><option value="">All types</option>${noteOptions(['Science and engineering','Humanities and social sciences',...notebookTypes],notebookView.type)}</select></label>
    <label>Linked source<select class="field" id="nb-source"><option value="">All sources</option>${files.map(f=>'<option value="'+f.id+'" '+(Number(notebookView.source)===f.id?'selected':'')+'>'+esc(f.original_name)+'</option>').join('')}</select></label>
    <label>References<select class="field" id="citation-style">${noteOptions(['APA','MLA','Chicago','BibTeX'],citationStyle)}</select></label></div>
    <div id="nb-entries">${notebookResults()}</div>${state.page==='notes'?notebookTaskReports():''}</section>`;
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.id==='nb-format-report'){
    const draft=draftPage, input=$('nb-rough-notes'), original=input.value;
    const status=$('nb-format-status'), snapshot=JSON.stringify(draft.report || {});
    if(!original.trim()){status.textContent='Enter notes to format.'; input.focus(); return;}
    if(Object.values(draft.report || {}).some(Boolean) && !confirm('Replace the five report fields with formatted notes?'))return;
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    try {
      const result=await api('/format-lab-report',{method:'POST',body:{notes:original}});
      if(!button.isConnected || draftPage!==draft)return;
      if(input.value!==original || JSON.stringify(draft.report || {})!==snapshot){status.textContent='Your notes changed. Format again to use the latest edits.';return;}
      const parsed=readReport(result.description);
      if(!parsed)throw Error('Unable to organize these notes.');
      draft.report=parsed.entries;draft.roughNotes='';draft.dirty=true;render();
      document.querySelector('#note-form [data-report-entry]')?.focus();
      toast(result.mode==='local'?'Formatted locally. Review before saving.':'Formatted. Review before saving.');
    } catch(error){status.textContent=error.message;}
    finally{button.disabled=false;button.removeAttribute('aria-busy');}
  }
  if(button.id==='nb-new-report'){
    if(draftPage.dirty && !confirm('Discard the unsaved notebook draft and start a lab report?')) return;
    draftPage={...newDraft(),type:'Lab report',report:{},blocks:[]};
    notebookView.open=true;
    render();
    document.querySelector('#note-form [data-report-entry]')?.focus();
    connectLive();
  }
  if(button.id==='nb-toggle'){notebookView.open=!notebookView.open;render();(notebookView.open?document.querySelector('[name="noteTitle"]'):$('nb-toggle'))?.focus();}
  if(button.dataset.nbExpand){
    const id=Number(button.dataset.nbExpand),set=notebookView.expanded;
    if(set.has(id))set.delete(id);else set.add(id);
    render();document.querySelector('#note-'+id+' [data-nb-expand]')?.focus();
  }
  if(button.dataset.nbCopy){
    const n=state.data.notes.find(n=>n.id===Number(button.dataset.nbCopy)),m=unpackNote(n.body);
    try{await navigator.clipboard.writeText([m.title,m.body].filter(Boolean).join('\n\n'));toast('Note copied');}catch{toast('Copy unavailable in this browser.',true);}
  }
});
document.addEventListener('input',event=>{
  const el=event.target;
  if(el.closest('#note-form'))draftPage.dirty=true;
  if(el.id==='nb-find-link'){
    const query=el.value.trim().toLowerCase();
    for(const option of el.closest('details').querySelectorAll('option'))option.hidden=Boolean(option.value&&!option.selected&&!option.textContent.toLowerCase().includes(query));
  }
  const fields={noteTitle:'title',noteType:'type',noteStatus:'status'};
  if(el.closest('#note-form')&&fields[el.name]){
    if(el.name==='noteType' && draftPage.type==='Lab report' && el.value!=='Lab report' && draftPage.report){
      if(Object.values(draftPage.report).some(Boolean)) draftPage.blocks.unshift({type:'Text',value:labText(draftPage.report)});
      delete draftPage.report;
    }
    draftPage[fields[el.name]]=el.value;
    if(el.name==='noteType'){if(el.value==='Lab report' && draftPage.blocks.length===1 && !draftPage.blocks[0].value)draftPage.blocks=[];if(el.value!=='Lab report' && !draftPage.blocks.length)draftPage.blocks=newDraft().blocks;render();document.querySelector('[name="noteType"]')?.focus();}
  }
  if(el.id==='nb-rough-notes')draftPage.roughNotes=el.value;
  if(el.closest('#note-form') && el.dataset.reportEntry){
    (draftPage.report ||= {})[el.dataset.reportEntry]=el.value;
  }
  const filters={'nb-query':'query','nb-type':'type','nb-source':'source'};
  if(filters[el.id]){notebookView[filters[el.id]]=el.value;$('nb-entries').innerHTML=notebookResults();decorateNotes();}
});

function noteComposer(d){return '<section class="nb-composer"><div class="panel-heading">'+(d.id?'Edit notebook page':'New notebook page')+'</div><form id="note-form"><div class="nb-meta"><label>Page title<input name="noteTitle" class="field" maxlength="160" placeholder="Give this page a title" value="'+esc(d.title||'')+'"></label><label>Entry type<select class="field" name="noteType">'+noteOptions(notebookTypes,d.type)+'</select></label><label>Review status<select class="field" name="noteStatus">'+noteOptions(reviewStates,d.status)+'</select></label></div><details><summary>Related task and primary source</summary><label>Find a record<input type="search" class="field" id="nb-find-link" placeholder="Filter by task or filename"></label><div class="form-grid"><label>Related task<select class="field" name="taskId">'+recordOptions(state.data.tasks,'title').replace('value="'+d.taskId+'"','selected value="'+d.taskId+'"')+'</select></label><label>Primary source<select class="field" name="sourceId">'+recordOptions(state.data.files,'original_name').replace('value="'+d.sourceId+'"','selected value="'+d.sourceId+'"')+'</select></label></div></details>'+
    '<div data-peer-view="'+esc(d.id?'Editing notebook page '+d.id:'Research notebook')+'">'+participantBadges(nearby.filter(p=>p.view===(d.id?'Editing notebook page '+d.id:'Research notebook')))+'</div>'+(d.type==='Lab report'?reportFields(d.report)+'<details class="nb-rough"><summary>Auto-format rough notes</summary><label>Notes to organize<textarea id="nb-rough-notes" class="field" rows="3" maxlength="5000">'+esc(d.roughNotes||'')+'</textarea></label><button type="button" class="button small lab-ai" id="nb-format-report">✨ Auto-Format</button> <span role="status" id="nb-format-status"></span></details>':'')+d.blocks.map(blockEditor).join('')+'<div class="rf-tools">'+(notebookTypes.slice(1,5).includes(d.type)?['Text','Equation','Code','Table','Quote']:['Text','Quote','Table','Equation','Code']).map(k=>'<button type="button" class="tiny-btn" data-add-block="'+k+'">＋ '+(k==='Quote'?'Quote / Excerpt':k)+'</button>').join('')+
    '<details><summary>Insert link or citation</summary><label>Insert <select id="inline-record" class="field"><option value="">Mention, task or citation…</option>'+[['user',state.data.members,'name'],['task',state.data.tasks,'title'],['cite',state.data.files,'original_name']].map(([k,rows,field])=>'<optgroup label="'+k+'">'+rows.map(r=>'<option value="'+k+':'+r.id+'">'+esc(r[field])+'</option>').join('')+'</optgroup>').join('')+'</select></label></details></div>'+
    '<p class="small-text muted">Type /code, /math or /table at the start of a text block. Use @, #link or [[cite]] to choose a workspace record.</p><div class="file-drop" id="note-drop"><label>Attach a source or dataset <input type="file" multiple id="note-attachment"></label></div><div aria-live="polite" id="note-upload-status"></div><button type="submit" class="button solid">Save notebook page</button> <button type="button" class="tiny-btn" id="reset-draft">Discard draft</button></form></section>';}
let focusedBlock=0;
document.addEventListener('focusin',e=>{if(e.target.dataset.block!==undefined)focusedBlock=Number(e.target.dataset.block);});
function addBlock(type){
  draftPage.dirty=true;
  const block={type,value:type==='Table'?'| Dimension | Observation |\n|  |  |':''};
  draftPage.blocks.push(block);focusedBlock=draftPage.blocks.length-1;render();document.querySelector('[data-block="'+focusedBlock+'"]')?.focus();
}
function insertWidget(token){
  draftPage.dirty=true;
  let b=draftPage.blocks[focusedBlock];if(!b||!['Text','Quote'].includes(b.type)){draftPage.blocks.push({type:'Text',value:''});focusedBlock=draftPage.blocks.length-1;b=draftPage.blocks[focusedBlock];}
  b.value=b.value.replace(/(?:@|#link|\[\[cite\]\])$/,'')+' [['+token+']] ';render();document.querySelector('[data-block="'+focusedBlock+'"]')?.focus();
}
document.addEventListener('input',e=>{
  const el=e.target;if(!el.closest('#note-form'))return;
  if(el.name==='taskId'||el.name==='sourceId'){draftPage[el.name]=el.value;return;}
  if(el.dataset.grid){
    const [i,r,c]=el.dataset.grid.split(',').map(Number),rows=tableRows(draftPage.blocks[i].value);
    rows[r][c]=el.value.replaceAll('|','¦');draftPage.blocks[i].value=rows.map(row=>'|'+row.join('|')+'|').join('\n');
  }
  if(el.dataset.block===undefined)return;
  const b=draftPage.blocks[Number(el.dataset.block)];b.value=el.value;
  if(!['Text','Quote'].includes(b.type))return;
  const type={'/math':'Equation','/code':'Code','/table':'Table','/quote':'Quote'}[el.value.trim()];
  if(type){b.type=type;b.value=type==='Table'?'| Field | Value |\n|  |  |':'';render();document.querySelector('[data-block="'+focusedBlock+'"]')?.focus();}
  else if(/(?:@|#link|\[\[cite\]\])$/.test(b.value)){const selector=$('inline-record');selector.closest('details').open=true;selector.focus();}
});
document.addEventListener('click',e=>{
  const el=e.target.closest('button');if(!el)return;
  if(el.dataset.addBlock)addBlock(el.dataset.addBlock);
  if(el.dataset.removeBlock!==undefined){draftPage.dirty=true;draftPage.blocks.splice(Number(el.dataset.removeBlock),1);if(!draftPage.blocks.length)draftPage.blocks=newDraft().blocks;render();}
  if(el.dataset.gridRow!==undefined||el.dataset.gridCol!==undefined){
    draftPage.dirty=true;
    const isRow=el.dataset.gridRow!==undefined,b=draftPage.blocks[Number(isRow?el.dataset.gridRow:el.dataset.gridCol)],rows=tableRows(b.value);
    if(isRow)rows.push(Array(rows[0].length).fill(''));else rows.forEach(row=>row.push(''));
    b.value=rows.map(row=>'|'+row.join('|')+'|').join('\n');render();
  }
  if(el.id==='reset-draft'){if((draftPage.title||draftPage.blocks.some(b=>b.value))&&!confirm('Discard this draft?'))return;notebookView.open=true;draftPage=newDraft();render();connectLive();}
  if(el.dataset.editNote){if(draftPage.dirty&&!confirm('Replace your unsaved draft with this entry?'))return;const n=state.data.notes.find(n=>n.id===Number(el.dataset.editNote));const meta=unpackNote(n.body);notebookView.open=true;draftPage=noteDraft(n,meta);render();$('note-form').scrollIntoView();connectLive();}
  if(el.dataset.noteAi){const n=state.data.notes.find(n=>n.id===Number(el.dataset.noteAi));handleAgent('Propose validation or follow-up tasks from notebook page '+n.id+': '+unpackNote(n.body).body.slice(0,2200));}
});
async function attachToNote(files){
  const draft=draftPage,workspace=state.workspace.id,failures=[];
  for(const f of Array.from(files)){
    if(draft!==draftPage||workspace!==state.workspace.id)break;
    try{
      if(f.size>15*1024*1024)throw Error('exceeds 15 MiB');
      const form=new FormData();form.append('file',f);
      const r=await api('/files',{method:'POST',body:form,form:true});
      draft.dirty=true;draft.blocks.push({type:'Text',value:'[[file:'+r.id+']]'});
    }catch(e){failures.push(f.name+' — '+e.message);}
  }
  await reload();if($('note-upload-status'))$('note-upload-status').textContent=failures.join(' · ')||'Attachments added to this draft.';
}
document.addEventListener('change',e=>{
  if(e.target.name==='noteType'){draftPage.type=e.target.value;render();document.querySelector('[name=noteType]')?.focus();}
  if(e.target.id==='citation-style'){citationStyle=e.target.value;render();}
  if(e.target.id==='inline-record'&&e.target.value)insertWidget(e.target.value);
  if(e.target.id==='note-attachment')attachToNote(e.target.files);
});
document.addEventListener('dragover',e=>{if(e.target.closest('#note-drop'))e.preventDefault();});
document.addEventListener('drop',e=>{if(e.target.closest('#note-drop')){e.preventDefault();attachToNote(e.dataTransfer.files);}});

function activityRows(rows) {
  if (!rows.length) return empty('◷', 'No activity yet', 'Task and file changes will appear here.');
  return rows
    .map(
      a =>
        `<div class="timeline-entry"><span class="timeline-avatar">${esc(initials(a.actor_name))}</span><div><strong>${esc(activityTitle(a))}</strong><p>${esc(a.actor_name || 'Workspace')} · ${timeDate(a.created_at)}</p>${recordLink(a.record_kind,a.record_id)}</div></div>`
    )
    .join('');
}

function activityPage() {
  return `${pageHeading('RESEARCH HISTORY', 'Activity timeline', 'See who updated what and when, in chronological order.')}<div class="card panel">${activityRows(state.data.activities)}</div>`;
}

function teamPage() {
  const m = state.data.members;
  const maxSeats = state.data.maxSeats || 10;
  const isOwner = (state.workspace?.role || state.user.role) === 'owner';
  const wsName = state.workspace?.name || 'Research Workspace';

  return `${pageHeading('COLLABORATION', 'Research team', `Manage members for ${wsName}.`)}
 ${isOwner?renameButton('workspace','', 'Rename workspace'):''}<div class="two-col">
   <div class="card panel">
     <div class="panel-heading">Workspace members <span class="meta-tag">${m.length} of ${maxSeats} seats</span></div>
     ${m
       .map(
         u =>
           `<div class="member-row"><div class="avatar">${esc(initials(u.name))}</div><div class="member-info"><strong>${esc(u.name)}</strong><small>${esc(u.email)}</small></div><div class="member-role">${isOwner&&u.role!=='owner'?`<select aria-label="Role for ${esc(u.name)}" data-member-role="${u.id}"><option value="editor" ${u.role!=='viewer'?'selected':''}>Editor</option><option value="viewer" ${u.role==='viewer'?'selected':''}>Viewer</option></select>`:esc(u.role)}</div></div>`
       )
       .join('')}
   </div>
   <div class="card panel">
     <div class="panel-heading">Invite a teammate</div>
     ${
       isOwner && m.length < maxSeats
         ? `<p class="small-text muted">Invite a research colleague to <strong>${esc(wsName)}</strong> using their email address. A private one-time link will be generated for you to share securely.</p>
            <form id="invite-form">
              <input type="email" name="email" class="field" required placeholder="colleague@university.edu" />
              <button class="button solid" style="margin-top:11px" type="submit">Generate invitation link</button>
            </form>
            <div id="invite-result"></div>`
         : m.length >= maxSeats
           ? `<div class="hint">All ${maxSeats} workspace seats are occupied.</div>`
           : `<div class="hint">Ask the workspace owner to generate new teammate invitations.</div>`
     }
   </div>
 </div>`;
}

let pendingTaskFiles = [];
let savingTask = false;


function updateTaskUpload() {
  const section = $('task-report-files');
  if (!section) return;
  const enabled = state.workspace.role !== 'viewer';
  section.hidden = !enabled;
  const queue = $('task-upload-queue');
  queue.innerHTML = pendingTaskFiles.map((file, index) =>
    `<li><span>${esc(file.name)}</span><button type="button" class="text-link" data-drop-pending="${index}" aria-label="Remove ${esc(file.name)}">Remove</button></li>`
  ).join('');
  $('save-task').textContent = enabled && pendingTaskFiles.length ? 'Save task & upload' : 'Save task';
}

let editorGeneration = 0;
function setupLabEditor(form) {
  const generation = ++editorGeneration;
  const field = form.elements.description;
  const format = $('lab-format');
  const status = $('lab-status');
  status.textContent = '';
  format.disabled = false;
  format.removeAttribute('aria-busy');
  const holder = $('task-report-editor');
  const start = $('lab-template');
  const viewer = state.workspace.role === 'viewer';
  holder.replaceChildren();
  const show = (entries = {}, focus = false) => {
    holder.innerHTML = reportFields(entries);
    holder.querySelector('fieldset').disabled = viewer;
    start.hidden = true;
    if (focus) holder.querySelector('textarea').focus();
  };
  const current = readReport(field.value);
  start.hidden = Boolean(current) || viewer;
  format.hidden = viewer;
  if (current) { field.value = current.preamble; show(current.entries); }
  start.onclick = () => {
    if (holder.firstElementChild) {
      if (viewer) holder.scrollIntoView({block:'center'}); else holder.querySelector('textarea').focus();
    } else if (!viewer) show({}, true);
  };
  format.onclick = async () => {
    const notes = taskDescription(form);
    if (!field.value.trim() && ![...holder.querySelectorAll('textarea')].some(el => el.value.trim())) { status.textContent = 'Enter some notes to format.'; field.focus(); return; }
    format.disabled = true;
    format.setAttribute('aria-busy', 'true');
    status.textContent = 'Formatting…';
    try {
      const result = await api('/format-lab-report', { method: 'POST', body: { notes } });
      if (generation !== editorGeneration || !$('task-dialog').open) return;
      if (taskDescription(form) !== notes) { status.textContent = 'Your notes changed. Format again to use the latest edits.'; return; }
      const report = readReport(result.description);
      if (!report) throw Error('Unable to organize these notes.');
      show(report.entries, true);
      status.textContent = result.mode === 'local' ? 'Formatted locally. Review before saving.' : 'Formatted. Review before saving.';
    } catch (error) { if (generation === editorGeneration) status.textContent = error.message; }
    finally {
      if (generation === editorGeneration) { format.disabled = false; format.removeAttribute('aria-busy'); }
    }
  };
}

function taskDescription(form) {
  const notes = form.elements.description.value;
  const fields = form.querySelectorAll('#task-report-editor [data-report-entry]');
  if (!fields.length) return notes;
  const entries = Object.fromEntries([...fields].map(el => [el.dataset.reportEntry, el.value]));
  return [notes.trimEnd(), labText(entries)].filter(Boolean).join('\n\n');
}

function attachTaskEditor(form) {
  setupLabEditor(form);
  pendingTaskFiles = [];
  form.dataset.savedBody = '';
  $('task-report-files')?.remove();
  const grid=form.elements.phase.closest('.form-grid');
  grid.insertAdjacentHTML('afterend', `
    <section id="task-report-files" class="report-files" aria-labelledby="report-files-title">
      <div><h3 id="report-files-title">Task files <small>Optional</small></h3>
      <p>Files are saved to Research Library and linked to this task when you save.</p></div>
      <label class="report-picker">Choose files<input type="file" multiple aria-label="Choose task files" id="report-file-picker"></label>
      <ul id="task-upload-queue"></ul><p id="task-upload-status" role="status"></p>
    </section>`);
  $('report-file-picker').onchange = event => {
    for (const file of event.target.files) {
      if (!pendingTaskFiles.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified))
        pendingTaskFiles.push(file);
    }
    event.target.value = '';
    updateTaskUpload();
  };
  $('task-upload-queue').onclick = event => {
    const remove = event.target.closest('[data-drop-pending]');
    if (remove) { pendingTaskFiles.splice(Number(remove.dataset.dropPending), 1); updateTaskUpload(); }
  };
  form.elements.status.onchange = updateTaskUpload;
  grid.prepend(form.elements.status.closest('label'));
  const links = $('task-links');
  const tools = links.querySelector('.rf-detail');
  if (tools) {
    const details = document.createElement('details');
    details.className = 'task-extra-tools';
    details.innerHTML = '<summary>Discussion, dependencies &amp; research tools</summary>';
    tools.replaceWith(details);
    details.append(tools);
  }
  updateTaskUpload();
}

$('task-dialog').addEventListener('cancel', event => { if (savingTask) event.preventDefault(); });

async function uploadTaskFile(id, file) {
  const body = new FormData();
  body.append('file', file);
  body.append('taskId', id);
  await api('/files', {method:'POST', body, form:true});
}

function openTask(task = null) {
  const dlg = $('task-dialog');
  const f = $('task-form');
  f.reset();
  f.dataset.revision=task?.revision || '';
  $('task-dialog-title').textContent = task && task.id ? 'Edit research task' : 'New research task';
  f.elements.id.value = task?.id || '';
  f.elements.title.value = task?.title || '';
  f.elements.description.value = task?.description || '';
  f.elements.phase.innerHTML = phases.filter(p=>p!=='Other').map(p => `<option>${esc(p)}</option>`).join('');
  f.elements.phase.querySelector('option[value="Other"]')?.remove();
  f.elements.phase.add(new Option('Unspecified (optional)','Other'),0);
  f.elements.phase.value = task?.phase || 'Other';
  $('task-links')?.remove();
  const links = document.createElement('section');
  links.id = 'task-links';
  links.className = 'mini-tip';
  const original = task?.id ? task.source_ids || [] : [];
  const selected = task?.source_ids || [];
  links.innerHTML = `<details><summary>Library sources (${selected.length})</summary>
    <div style="max-height:12rem;overflow:auto">${state.data.files.filter(file=>!projectSpace.project||projectMaterials(file)||original.includes(file.id)).map(file => `<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-source-id="${file.id}" data-original="${original.includes(file.id)}" ${selected.includes(file.id) ? 'checked' : ''}>${esc(file.original_name)}</label>`).join('') || 'Upload a source in the research library.'}</div></details>
    ${selected.map(id => recordLink('file',id)).join(' ')}
    ${task?.id ? relatedNotes('task_id',task.id) + recordHistory('task',task.id) : ''}`;
  f.querySelector('.dialog-actions').before(links);
  f.elements.status.value = task?.status || 'To do';
  f.elements.priority.value = task?.priority || 'Medium';
  f.elements.dueDate.value = task?.due_date ? String(task.due_date).slice(0, 10) : '';
  $('task-assign').innerHTML =
    `<option value="">Unassigned</option>` +
    state.data.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  f.elements.assigneeId.value = task?.assignee_id || '';
  if(task?.id) links.insertAdjacentHTML('afterbegin',taskFileButton(task));
  if(task?.id) links.insertAdjacentHTML('beforeend',detailPanel(task));
  addGroupingFields(f,task);
  attachTaskEditor(f);
  dlg.showModal();
  connectLive();
}

async function createTask(form) {
  const data = Object.fromEntries(new FormData(form));
  const id = data.id;
  const labels=state.data.projectDetails?.find(p=>p.name===data.project)?.labels||{};
  const [base,...path]=String(data.taskGroup||'').split(' / ');
  const group=[Object.keys(labels).find(k=>labels[k]===base)||base,...path].join(' / ');
  const body = {
    sources: {
      add: [...form.querySelectorAll('[data-source-id]:checked')].filter(i => i.dataset.original === 'false').map(i => Number(i.dataset.sourceId)),
      remove: [...form.querySelectorAll('[data-source-id]:not(:checked)')].filter(i => i.dataset.original === 'true').map(i => Number(i.dataset.sourceId))
    },
    revision: id ? Number(form.dataset.revision) : undefined,
    project:data.project||null,taskGroup:group,activityType:data.activityType||'',
    title: data.title,
    description: taskDescription(form),
    phase: data.phase,
    status: data.status,
    priority: data.priority,
    assigneeId: data.assigneeId ? Number(data.assigneeId) : null,
    dueDate: data.dueDate || null
  };
  if (body.description.length > form.elements.description.maxLength) { toast('The description and report together exceed 5,000 characters.', true); return; }
  if (savingTask) return;
  savingTask = true;
  form.inert = true;
  const status = $('task-upload-status');
  try {
    const signature = JSON.stringify({...body, revision:undefined});
    if (form.dataset.savedBody !== signature) {
      const task = await api(id ? '/tasks/' + id : '/tasks', {method:id ? 'PATCH' : 'POST', body});
      form.elements.id.value = task.id;
      form.dataset.revision = task.revision;
      form.dataset.savedBody = signature;
    }
    if (pendingTaskFiles.length) {
      const failures = [];
      for (const file of [...pendingTaskFiles]) {
        status.textContent = 'Uploading ' + file.name + '…';
        try {
          await uploadTaskFile(form.elements.id.value, file);
          pendingTaskFiles.splice(pendingTaskFiles.indexOf(file), 1);
        } catch (error) { failures.push(file.name + ' — ' + error.message); }
      }
      updateTaskUpload();
      if (failures.length) {
        status.textContent = 'Task saved. Retry or remove the remaining files. ' + failures.join(' · ');
        await reload({quiet:true});
        return;
      }
    }
    $('task-dialog').close();
    toast(status.textContent ? 'Task and files saved' : 'Task saved');
    await reload();
  } finally {
    form.inert = false;
    savingTask = false;
  }
}

async function handleAgent(message,fileIds) {
  if (state.busy) return;
  state.busy = true;
  state.pendingActions = [];
  state.messages.push({ role: 'user', text: message });
  goto('agent');
  state.messages.push({ role: 'assistant', text: 'Interpreting your update…' });
  render();
  try {
    const result = await api('/agent/interpret', { method: 'POST', body: { message,fileIds } });
    state.messages.pop();
    state.messages.push({ role: 'assistant', text: result.reply || 'No response.' });
    state.pendingActions = result.actions || [];state.proposalId=result.proposalId||null;
  } catch (e) {
    state.messages.pop();
    state.messages.push({ role: 'assistant', text: 'Unable to process this command: ' + e.message });
  } finally {
    state.busy = false;
    render();
    const chat = $('chat-scroll');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }
}

async function uploadFiles(files) {
  if (uploading) { toast('An upload is in progress. Add more files after it finishes.', true); return; }
  const list = Array.from(files);
  const workspace = state.workspace.id;
  const phase = state.libPhaseFilter;
  const {project,collection}=libraryState();
  const report = {workspace, total:list.length, done:0, current:'', failures:[]};
  uploadReport = report;
  uploading = true;
  function display() {
    const feedback = $('upload-feedback');
    if (feedback) feedback.innerHTML = uploadFeedback();
  }
  try {
    for (const file of list) {
      if (state.workspace?.id !== workspace) { report.failures.push('Workspace switched. Remaining files were skipped.'); break; }
      report.current = file.name;
      display();
      try {
        if (file.size > 15 * 1024 * 1024) throw Error('exceeds the 15 MiB limit');
        if (!/\.(pdf|docx|xlsx|csv|txt|md|json|inp|dat|log|sta|msg|odb|py|png|jpg|jpeg|zip)$/i.test(file.name)) throw Error('unsupported file type');
        const form = new FormData();
        form.append('file', file);
        if(project)form.append('project',project);
        if(collection)form.append('collection',collection);
        if (phase !== 'All') form.append('project_phase', phase);
        await api('/files', {method:'POST', body:form, form:true});
        report.done++;
      } catch (error) {
        report.failures.push(file.name + ' — ' + error.message);
      }
    }
  } finally {
    uploading = false;
    report.current = '';
    display();
    if (state.workspace?.id === workspace) await reload();
  }
}

async function runFileAnalysis(fileId, forceRefresh = false) {
  toast(forceRefresh ? 'Re-analyzing paper…' : 'Extracting structured literature review…');
  const r = await api('/agent/summarize-file/' + fileId, {
    method: 'POST',
    body: { forceRefresh }
  });
  toast(r.cached ? 'Loaded cached literature extraction' : 'Literature review extracted & saved');
  state.activeReviewFileId = Number(fileId);
  await reload({ quiet: true });
}

function buildBibtexFallback(f) {
  const cit = f.citation_meta || {};
  if (cit.bibtex && cit.bibtex.trim()) return cit.bibtex.trim();
  const fields={title:cit.title||f.original_name,author:cit.authors,year:cit.year,journal:cit.journal,doi:cit.doi,abstract:cit.abstract,annote:f.user_notes};
  const entries=Object.entries(fields).filter(([,v])=>v).map(([k,v])=>'  '+k+' = {'+String(v).replace(/[{}]/g,'').trim()+'}');
  return '@'+(cit.journal?'article':'misc')+'{researchflow'+f.id+',\n'+entries.join(',\n')+'\n}';
}

async function boot() {
  try {
    const r = await api('/bootstrap');
    if (!r.authenticated) {
      authView();
      return;
    }
    state.user = r.user;
    state.workspace = r.workspace;
    state.workspaces = r.workspaces || [];
    state.csrf = r.csrf;
    state.aiEnabled = r.aiEnabled;
    showApp();
    $('content').innerHTML='<section class="card panel" role="status" aria-label="Loading workspace"><h2>Loading workspace…</h2><div class="rf-skeleton"></div><div class="rf-skeleton"></div><div class="rf-skeleton"></div></section>';
    await reload();
    setInterval(() => {
      if (
        state.user &&
        !state.busy &&
        $('task-dialog').open === false &&
        document.visibilityState === 'visible' &&
        !document.querySelector('#content input:focus,#content textarea:focus,#content select:focus')
      )
        reload({ quiet: true });
    }, 30000);
  } catch (e) {
    authView();
    toast('Unable to connect: ' + e.message, true);
  }
}

document.addEventListener('input', e => {
  if (e.target.id !== 'find-query') return;
  const term = e.target.value.trim().toLowerCase();
  const groups = [
    ['Tasks','task',state.data.tasks,r => [r.title,r.description,r.phase]],
    ['Library','file',state.data.files,r => [r.original_name,r.user_notes,r.tags,r.citation_meta?.authors]],
    ['Notebook','note',state.data.notes,r => [r.body,r.author_name]]
  ];
  $('find-results').innerHTML = term ? groups.map(([label,kind,records,fields]) => {
    const rows = records.filter(r => fields(r).join(' ').toLowerCase().includes(term)).slice(0,12);
    return rows.length ? `<section><h3>${label}</h3><p>${rows.map(r => recordLink(kind,r.id)).join(' ')}</p></section>` : '';
  }).join('') || '<p>No matching records in the current workspace view.</p>' : '';
});

document.addEventListener('submit', async e => {
  const form = e.target;
  if (
    ![
      'login-form',
      'register-form',
      'accept-invite-form',
      'task-form',
      'note-form',
      'agent-form',
      'quick-form',
      'invite-form',
      'file-notes-form'
    ].includes(form.id)
  )
    return;
  e.preventDefault();
  const btn = form.querySelector('button[type=submit]');
  if (btn) btn.disabled = true;
  try {
    if (form.id === 'login-form') {
      const r = await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      state.user = r.user;
      state.workspace = r.workspace;
      state.workspaces = r.workspaces || [];
      state.csrf = r.csrf;
      const b = await api('/bootstrap');
      state.aiEnabled = b.aiEnabled;
      showApp();
      await reload();
    }
    if (form.id === 'register-form') {
      const r = await api('/auth/register', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      state.user = r.user;
      state.workspace = r.workspace;
      state.workspaces = r.workspaces || [];
      state.csrf = r.csrf;
      const b = await api('/bootstrap');
      state.aiEnabled = b.aiEnabled;
      toast('Workspace created!');
      showApp();
      await reload();
    }
    if (form.id === 'accept-invite-form') {
      const invite = new URLSearchParams(location.search).get('token');
      const data = Object.fromEntries(new FormData(form));
      const r = await api('/auth/accept', { method: 'POST', body: { ...data, token: invite } });
      state.user = r.user;
      state.workspace = r.workspace;
      state.workspaces = r.workspaces || [];
      state.csrf = r.csrf;
      history.replaceState({}, '', '/');
      const b = await api('/bootstrap');
      state.aiEnabled = b.aiEnabled;
      toast('Joined workspace!');
      showApp();
      await reload();
    }
    if (form === $('task-form')) await createTask(form);
    if (form.id === 'note-form') {
      const body=packNote(draftPage);
      if(body.length>10000)throw Error('This page exceeds the 10,000-character storage limit. Shorten the text or split it into two pages.');
      const id=draftPage.id;
      await api(id?'/notes/'+id:'/notes',{method:id?'PATCH':'POST',body:{body,revision:draftPage.revision,sourceId:Number(form.elements.sourceId.value)||null,taskId:Number(form.elements.taskId.value)||null}});
      draftPage=newDraft();notebookView.open=false;
      toast('Research note saved');
      await reload();
    }
    if (form.id === 'file-notes-form') {
      const fileId = form.dataset.fileId;
      const tags = form.elements.tags.value
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);
      const reading_status = form.elements.reading_status.value;
      const project_phase = form.elements.project_phase.value;
      const user_notes = form.elements.user_notes.value;
      await api(`/files/${fileId}/metadata`, {
        method: 'PATCH',
        body: { tags, reading_status, project_phase, user_notes }
      });
      toast('Literature notes & tags saved');
      await reload({ quiet: true });
    }
    if (form.id === 'agent-form' || form.id === 'quick-form') {
      const msg = form.elements.message.value.trim();
      if (msg) await handleAgent(msg);
    }
    if (form.id === 'invite-form') {
      const email = form.elements.email.value;
      const r = await api('/auth/invite', { method: 'POST', body: { email } });
      const url = new URL(r.invitePath, location.origin).href;
      const el = $('invite-result');
      if (el)
        el.innerHTML = `<div class="hint" style="margin-top:13px">Invitation for <strong>${esc(email)}</strong> · expires in ${esc(r.expiresIn)}.<div class="code-box">${esc(url)}</div><button class="button secondary small" id="copy-invite" data-copy="${esc(url)}">Copy invitation link</button><p style="font-size:10px">Anyone with this link can claim the invitation for the specified email. Share it privately.</p></div>`;
      toast('Invitation link generated');
    }
  } catch (error) {
    toast(error.message, true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.addEventListener('click', async e => {
  const el = e.target.closest('button');
  if (!el) return;
  if(el.dataset.fileQuestion){el.closest('dialog')?.close();await handleAgent('Summarize this material and its relevance to the current research.',[Number(el.dataset.fileQuestion)]);return;}
  if (el.id === 'browse-files') { $('file-input').click(); return; }
  if (el.id === 'open-finder') {
    const finder = $('find-records');
    finder.showModal();
    $('find-query').value = '';
    $('find-query').dispatchEvent(new Event('input',{bubbles:true}));
    $('find-query').focus();
    return;
  }
  if (el.dataset.record) {
    const fromSearch=el.closest('dialog')?.id==='find-records';
    const entry=history.state?.researchflow;
    if(entry)writeNavigation('replaceState',workspaceLocation(),openDialogs());
    el.closest('dialog')?.close();
    if ($('task-files').open) $('task-files').close();
    if ($('task-dialog').open) $('task-dialog').close();
    const id = Number(el.dataset.recordId);
    $('find-records')?.close();
    if (el.dataset.record === 'task') {
      const task=taskById(id);
      if(task&&(task.project!==projectSpace.project||(projectSpace.collection&&taskCollection(task)!==projectSpace.collection)))chooseSpace(task.project||'',task.project?taskCollection(task):'');
      goto('tasks');openTask(task);
    } else if (el.dataset.record === 'file') {
      const file=state.data.files.find(f=>f.id===id);
      if(fromSearch&&!projectMaterials(file)){const name=fileOrganization(file).projects?.[0]||'';chooseSpace(name,name?fileCollections(file)[0]||'':'');}
      state.activeReviewFileId = id;
      goto('files');
      libPreview(state.data.files.find(f=>f.id===id));
    } else {
      const note=state.data.notes.find(n=>n.id===id);
      if(fromSearch&&!projectNote(note))chooseSpace(note.project||'',note.collection||'');
      goto('notes');
      if(projectSpace.project){showExplorerNote(note);return;}
      Object.assign(notebookView,{query:'',type:'',source:''});notebookView.expanded.add(id);render();$('note-' + id)?.focus();
    }
    return;
  }
  if (el.hasAttribute('data-auth-mode')) {
    state.authMode = el.dataset.authMode;
    authView();
    return;
  }
  if (el.hasAttribute('data-page')) {
    goto(el.dataset.page);
    return;
  }
  if (el.hasAttribute('data-go')) {
    goto(el.dataset.go);
    return;
  }
  if (el.hasAttribute('data-new-task')) {
    openTask(statuses.includes(el.dataset.newTask)?{status:el.dataset.newTask}:null);
    return;
  }
  if (el.hasAttribute('data-edit')) {
    writeNavigation('replaceState',workspaceLocation(),[]);
    navigationDepth++;writeNavigation('pushState',workspaceLocation(),[['task',Number(el.dataset.edit)]]);
    openTask(state.data.tasks.find(t => t.id === Number(el.dataset.edit)));
    if (el.hasAttribute('data-open-report')) $('lab-template').click();
    return;
  }
  if (el.hasAttribute('data-close-dialog')) {
    $('task-dialog').close();
    return;
  }
  if (el.hasAttribute('data-prompt')) {
    await handleAgent(el.dataset.prompt);
    return;
  }
  if (el.hasAttribute('data-copy')) {
    try {
      await navigator.clipboard.writeText(el.dataset.copy);
      toast('Invitation link copied');
    } catch {
      toast('Copy failed; select the link above', true);
    }
    return;
  }
  if (el.hasAttribute('data-lib-view')) {
    state.libView = el.dataset.libView;
    render();
    return;
  }

  try {
    if (el.id === 'logout') {
      await api('/auth/logout', { method: 'POST' });
      state.user = null;
      state.workspace = null;
      state.workspaces = [];
      state.csrf = null;
      state.messages = [];
      state.pendingActions = [];
      authView();
      return;
    }
    if (el.hasAttribute('data-complete')) {
      openTask({...taskById(el.dataset.complete), status:'Done'});
      return;
    }
    if (el.hasAttribute('data-delete-task')) {
      const task=taskById(el.dataset.deleteTask);
      if(!task||!confirm('Permanently delete “'+task.title+'”?'))return;
      await api('/tasks/' + el.dataset.deleteTask, { method: 'DELETE' });
      selectedTasks.delete(Number(el.dataset.deleteTask));
      toast('Task deleted');
      await reload();
      return;
    }
    if (el.hasAttribute('data-delete-note')) {
      if (!confirm('Delete this research note?')) return;
      await api('/notes/' + el.dataset.deleteNote, { method: 'DELETE' });
      toast('Note deleted');
      await reload();
      return;
    }
    if (el.hasAttribute('data-delete-file')) {
      const file=state.data.files.find(f=>f.id===Number(el.dataset.deleteFile));
      if (!file||!confirm('Permanently delete “'+file.original_name+'” from this workspace?')) return;
      await api('/files/' + el.dataset.deleteFile, { method: 'DELETE' });
      el.closest('dialog')?.close();
      toast('File deleted');
      await reload();
      return;
    }
    if (el.hasAttribute('data-download')) {
      window.location.href = '/api/files/' + encodeURIComponent(el.dataset.download) + '/download';
      return;
    }
    if (el.hasAttribute('data-open-review')) {
      const fileId = Number(el.dataset.openReview);
      const file = state.data.files.find(x => x.id === fileId);
      state.activeReviewFileId = fileId;
      render();
      const slot = $('file-summary');
      if (slot) slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (el.hasAttribute('data-summarize')) {
      el.disabled = true;
      const force = el.dataset.force === '1';
      await runFileAnalysis(el.dataset.summarize, force);
      return;
    }
    if (el.hasAttribute('data-copy-bibtex')) {
      const f = state.data.files.find(x => x.id === Number(el.dataset.copyBibtex));
      if (f) {
        const bib = buildBibtexFallback(f);
        await navigator.clipboard.writeText(bib);
        toast('BibTeX citation copied to clipboard');
      }
      return;
    }
    if (el.hasAttribute('data-send-to-notebook')) {
      const f = state.data.files.find(x => x.id === Number(el.dataset.sendToNotebook));
      if (f) {
        const rev = f.ai_review_data;
        const body = rev
          ? `Literature Review — ${f.original_name}\n\nObjective: ${rev.objective || '—'}\n\nMethodology: ${rev.methodology || '—'}\n\nEvidence & Concepts: ${rev.governing_equations_and_params || '—'}\n\nKey Findings: ${rev.key_findings || '—'}${f.user_notes ? `\n\nNotes: ${f.user_notes}` : ''}`
          : `Literature Notes — ${f.original_name}\n\n${f.user_notes || 'Added from Research Library.'}`;
        await api('/notes', { method: 'POST', body: { body: body.slice(0, 10000), sourceId: f.id } });
        toast('Sent to Research Notebook');
        await reload({ quiet: true });
      }
      return;
    }
    if (el.hasAttribute('data-task-from-file')) {
      const f = state.data.files.find(x => x.id === Number(el.dataset.taskFromFile));
      if (f) {
        openTask({
          title: `Review ${f.original_name}`,
          description: f.ai_review_data?.limitations_and_gaps || '',
          source_ids: [f.id],
          phase: f.project_phase || 'Literature review',
          status: 'To do',
          priority: 'Medium'
        });
      }
      return;
    }
    if (el.id === 'compare-selected-btn') {
      if (state.selectedFiles.length < 2) return;
      if (state.selectedFiles.length > 10) {toast('Select up to 10 files for side-by-side comparison.',true);return;}
      el.disabled = true;
      const res = await api('/files/compare', { method: 'POST', body: { fileIds: state.selectedFiles } });
      state.comparisonPapers = res.papers || [];
      render();
      const panel = $('comparison-panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (el.id === 'clear-selected-btn') {
      state.selectedFiles = [];
      state.comparisonPapers = null;
      render();
      return;
    }
    if (el.id === 'close-comparison') {
      state.comparisonPapers = null;
      render();
      return;
    }
    if (el.id === 'dismiss-summary') {
      state.activeReviewFileId = null;
      render();
      return;
    }
    if (el.id === 'discard-actions') {
      state.pendingActions = [];
      render();
      return;
    }
    if (el.id === 'confirm-actions') {
      if (state.busy) return;
      state.busy = true;
      await api('/agent/apply', { method: 'POST', body: { actions: state.pendingActions, proposalId:state.proposalId } });
      state.messages.push({ role: 'assistant', text: 'Confirmed. Your approved changes were saved to the shared workspace.' });
      state.pendingActions = [];
      state.busy = false;
      toast('Research workspace updated');
      await reload();
      return;
    }
    if (el.id === 'save-task') {
      const form = $('task-form');
      if (!form.reportValidity()) return;
      el.disabled = true;
      try {
        await createTask(form);
      } catch (err) {
        toast(err.message, true);
      } finally {
        el.disabled = false;
      }
      return;
    }
  } catch (error) {
    state.busy = false;
    toast(error.message, true);
    if (el.hasAttribute('data-summarize') || el.id === 'compare-selected-btn') el.disabled = false;
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'task-search') {
    state.search = e.target.value;writeNavigation('replaceState',workspaceLocation(),openDialogs());locationKey=JSON.stringify(workspaceLocation());
    $('task-table-target').innerHTML = boardContent();
    $('task-count').textContent = '(' + filteredTasks().length + ' of ' + state.data.tasks.length + ')';
  }
  if (e.target.id === 'lib-search') {
    state.libSearch = e.target.value;
    e.target.closest('.explorer')?.classList.toggle('explorer-filtered',Boolean(state.libSearch||library.flags.size||library.tag||state.libStatusFilter!=='All'));
    const shown = filteredFiles();
    $('lib-files-target').innerHTML = groupedLibrary(shown);
    $('visual-panel').innerHTML=visualPanel(shown);
    const select=$('lib-select-all');select.disabled=!shown.length;select.checked=shown.length>0&&shown.every(f=>state.selectedFiles.includes(f.id));
    $('lib-active').innerHTML=libActive();libSuggestions();
    $('lib-count').textContent = '(' + shown.length + ' of ' + state.data.files.length + ')';
  }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'workspace-switcher') {
    if (t.value === '__new__') {
      const name = prompt('Enter a name for your new research workspace:');
      if (!name || !name.trim()) {
        renderWorkspaceHeader();
        return;
      }
      try {
        const res = await api('/workspaces', { method: 'POST', body: { name: name.trim() } });
        state.workspace = res.workspace;
        state.workspaces = res.workspaces;
        state.activeReviewFileId = null;
        state.selectedFiles = [];
        state.comparisonPapers = null;
        toast(`Switched to "${res.workspace.name}"`);
        showApp();
        await reload();
      } catch (err) {
        toast(err.message, true);
        renderWorkspaceHeader();
      }
      return;
    }
    try {
      const res = await api('/workspaces/switch', { method: 'POST', body: { workspaceId: Number(t.value) } });
      state.workspace = res.workspace;
      state.workspaces = res.workspaces;
      state.activeReviewFileId = null;
      state.selectedFiles = [];
      state.comparisonPapers = null;
      toast(`Switched to "${res.workspace.name}"`);
      showApp();
      await reload();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }
  if (t.id === 'status-filter') {
    state.filter = t.value;
    render();
    return;
  }
  if (t.id === 'phase-filter') {
    state.phaseFilter = t.value;
    render();
    return;
  }
  if (t.id === 'lib-status-filter') {
    state.libStatusFilter = t.value;
    render();
    return;
  }
  if (t.id === 'lib-phase-filter') {
    state.libPhaseFilter = t.value;
    render();
    return;
  }
  if (t.id === 'file-input' && t.files?.length) {
    const files = Array.from(t.files);
    t.value = '';
    uploadFiles(files);
    return;
  }
  if(t.id==='lib-select-all'){
    const visible=filteredFiles().map(f=>f.id);
    state.selectedFiles=t.checked?[...new Set([...state.selectedFiles,...visible])]:state.selectedFiles.filter(id=>!visible.includes(id));
    render();return;
  }
  if (t.hasAttribute('data-select-group')) {
    const ids = Array.from(t.closest('table').querySelectorAll('[data-select-file]'),x=>Number(x.dataset.selectFile));
    state.selectedFiles = t.checked ? [...new Set([...state.selectedFiles,...ids])] : state.selectedFiles.filter(id=>!ids.includes(id));
    render();
    return;
  }
  if (t.hasAttribute('data-select-file')) {
    const id = Number(t.dataset.selectFile);
    if (t.checked) {
      if (!state.selectedFiles.includes(id)) state.selectedFiles.push(id);
    } else {
      state.selectedFiles = state.selectedFiles.filter(x => x !== id);
    }
    render();
    return;
  }
  if (t.hasAttribute('data-file-status')) {
    const id = t.dataset.fileStatus;
    try {
      await api(`/files/${id}/metadata`, { method: 'PATCH', body: { reading_status: t.value } });
      toast(`Status updated to ${t.value}`);
      await reload({ quiet: true });
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }
  if (t.hasAttribute('data-file-phase')) {
    const id = t.dataset.filePhase;
    try {
      await api(`/files/${id}/metadata`, { method: 'PATCH', body: { project_phase: t.value } });
      toast(`Assigned to ${t.value} phase`);
      await reload({ quiet: true });
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }
});

const drop = $('workspace');
drop.addEventListener('dragover', e => {
  const target = e.target.closest('#drop-zone');
  if (target) {
    e.preventDefault();
    target.classList.add('dragover');
  }
});
drop.addEventListener('dragleave', e => {
  const target = e.target.closest('#drop-zone');
  if (target) target.classList.remove('dragover');
});
drop.addEventListener('drop', e => {
  const target = e.target.closest('#drop-zone');
  if (target) {
    e.preventDefault();
    target.classList.remove('dragover');
    if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
  }
});


let reportView = false;
let boardView='List', selectedTasks=new Set(), undoStack=[],redoStack=[],activeWorkspace=null;
let live=null, liveKey='', liveTimer, busyMutation=false;
const taskById=id=>state.data.tasks.find(t=>t.id===Number(id));
const localDay=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const today=()=>localDay(new Date());
const dayMs=86400000;
const shiftDate=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*dayMs).toISOString().slice(0,10);
const options=vals=>vals.map(v=>'<option>'+esc(v)+'</option>').join('');
function closeLive(){live?.close();nearby=[];document.querySelectorAll('.rf-cursor').forEach(el=>el.remove());live=null;liveKey='';clearTimeout(liveTimer);$('presence')?.replaceChildren();}
function connectLive(){
  if(!state.user||!state.workspace) return;
  const w=state.workspace.id;
  if(activeWorkspace!==w){
    activeWorkspace=w; dependencyStart=null;selectedTasks.clear(); undoStack=[];redoStack=[];state.messages=[];state.pendingActions=[];
  }
  const task=$('task-dialog').open && taskById($('task-form').elements.id.value);
  const view=task?'Editing '+task.title:state.page==='notes'&&notebookView.open&&draftPage?.id?'Editing notebook page '+draftPage.id:({home:'Home',projects:'Projects',project:projectSpace.project,mine:'My work',writing:'Writing',qualitative:'Qualitative analysis',tasks:'Tasks',notes:'Research notebook',files:'Research library',analysis:'Data analysis',activity:'Activity timeline',agent:'AI agent',overview:'Overview',team:'Team'}[state.page]);
  const key=w+'|'+view;
  if(key===liveKey){showPresence(nearby);return;}
  closeLive();liveKey=key;
  live=new EventSource('/api/live?'+new URLSearchParams({workspace:w,view,tab:tabIdentity}));
  live.addEventListener('presence',e=>{
    const peers=JSON.parse(e.data);
    showPresence(peers);
  });
  live.addEventListener('cursor',e=>showCursor(JSON.parse(e.data)));
  live.onerror=()=>{$('presence').textContent='Reconnecting…';};
  live.addEventListener('change',()=>{
    clearTimeout(liveTimer);
    liveTimer=setTimeout(()=>{
      if(!busyMutation&&!state.busy&&!$('task-dialog').open&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)&&['tasks','overview','activity','team','notes','files'].includes(state.page)&&!document.querySelector('dialog[open]')&&!state.activeReviewFileId&&!uploading)reload({quiet:true});
    },250);
  });
}
$('task-dialog').addEventListener('close',connectLive);
function pick(t){return '<input type="checkbox" aria-label="Select '+esc(t.title)+'" data-pick="'+t.id+'" '+(selectedTasks.has(t.id)?'checked':'')+'>';}
function taskFileButton(task) {
  return `<button type="button" class="tiny-btn" data-task-files="${task.id}">Task files (${task.attachment_ids?.length || 0})</button>`;
}

function showTaskFiles(task) {
  const dialog = $('task-files');
  dialog.dataset.taskId = task.id;
  $('task-files-title').textContent = task.title;
  const writable = state.workspace.role !== 'viewer';
  $('task-upload-label').hidden = !writable;
  const ids = new Set(task.attachment_ids || []);
  $('task-file-list').innerHTML = state.data.files.filter(file => ids.has(file.id)).map(file =>
    `<p>${recordLink('file',file.id)} <a href="/api/files/${file.id}/download">Download</a>
      ${writable ? `<button type="button" class="tiny-btn danger" data-delete-task-file="${file.id}" aria-label="Delete ${esc(file.original_name)}">Delete</button>` : ''}</p>`
  ).join('') || '<p>No files uploaded for this task.</p>';
}

document.addEventListener('click', event => {
  const opener = event.target.closest('[data-task-files]');
  if (!opener) return;
  const task = taskById(opener.dataset.taskFiles);
  if (!task) return;
  showTaskFiles(task);
  $('task-file-message').textContent = '';
  $('task-files').showModal();
});

$('task-files-close').onclick = () => $('task-files').close();
$('task-files').addEventListener('cancel', event => {
  if ($('task-upload').disabled) event.preventDefault();
});

async function changeTaskFiles(action) {
  const input = $('task-upload');
  if (input.disabled) return;
  const id = $('task-files').dataset.taskId;
  input.disabled = $('task-files-close').disabled = true;
  try {
    $('task-file-message').textContent = 'Saving…';
    $('task-file-message').textContent = await action(id);
    await reload({quiet:true});
    const task = taskById(id);
    if (task) showTaskFiles(task);
    else $('task-files').close();
  } catch (error) {
    $('task-file-message').textContent = error.message;
  } finally {
    input.disabled = $('task-files-close').disabled = false;
    input.value = '';
  }
}

$('task-upload').onchange = event => {
  const files = Array.from(event.target.files);
  if (!files.length) return;
  changeTaskFiles(async id => {
    const failures = [];
    for (const file of files) {
      try { await uploadTaskFile(id, file); }
      catch (error) { failures.push(file.name + ' — ' + error.message); }
    }
    return [`${files.length - failures.length} of ${files.length} saved to Research Library.`, ...failures].join(' ');
  });
};

$('task-file-list').onclick = event => {
  const button = event.target.closest('[data-delete-task-file]');
  if (!button || $('task-upload').disabled) return;
  const file = state.data.files.find(f => f.id === Number(button.dataset.deleteTaskFile));
  if (!file || !confirm(`Delete “${file.original_name}” from Research Library and all linked records?`)) return;
  changeTaskFiles(async id => {
    await api('/files/' + file.id + '?taskId=' + id, {method:'DELETE'});
    return 'File deleted from Research Library.';
  });
};

function projectFilter(){return projectSpace.project;}
function projectOptions(value,empty){
  return '<option value="">'+empty+'</option>'+(state.data.libraryProjects||[]).map(p=>'<option '+(p===value?'selected':'')+'>'+esc(p)+'</option>').join('');
}
function taskPath(task){
  return (task.task_group||'').split('/').map(s=>s.trim()).filter(Boolean);
}
function treeRows(rows) {
  if(!rows.length)return '<p class="tb-empty">No tasks match these filters.</p>';
  const roots=new Map();
  for(const t of rows){
    const labels=[...(projectFilter()?[]:[t.project||'Unfiled tasks']),...taskPath(t)];
    if(!taskPath(t).length) labels.push('Ungrouped');
    let branch=roots,node;
    for(const name of labels){
      if(!branch.has(name))branch.set(name,{tasks:[],children:new Map(),leaves:[]});
      node=branch.get(name);node.tasks.push(t);branch=node.children;
    }
    node.leaves.push(t);
  }
  const prefs=readPersonal('task-folds',{});
  function folder(name,items,key,defaultOpen,body) {
    const done=items.filter(t=>t.status==='Done').length;
    const blocked=items.filter(t=>t.status==='Blocked').length;
    return '<details class="task-folder" data-folder="'+esc(key)+'" '+((prefs[key]??defaultOpen)?'open':'')+'><summary><strong>'+esc(name)+'</strong><span class="folder-meta">'+(blocked?blocked+' blocked · ':'')+done+'/'+items.length+' done</span><progress value="'+done+'" max="'+items.length+'" aria-label="Completed tasks"></progress></summary><div class="folder-body">'+body+'</div></details>';
  }
  function branches(map,path){
    return [...map].sort(([a],[b])=>a.localeCompare(b)).map(([name,node])=>{
      const trail=[...path,name],key=JSON.stringify(trail);
      let body=branches(node.children,trail);
      for(const status of ['Active','Blocked','Done']){
        const tasks=node.leaves.filter(t=>status==='Active'?!['Done','Blocked'].includes(t.status):t.status===status);
        if(!tasks.length)continue;
        const cards=tasks.map(t=>'<div class="folder-task">'+pick(t)+'<button class="text-link" data-edit="'+t.id+'">'+esc(t.title)+'</button>'+statusPill(t.status)+'<span>'+esc(t.assignee_name||'Unassigned')+'</span><time>'+esc(t.due_date?shortDate(t.due_date+'T12:00:00'):'')+'</time></div>').join('');
        body+=status==='Active'?cards:folder(status,tasks,JSON.stringify([...trail,null,status]),false,cards);
      }
      return folder(name,node.tasks,key,!!state.search,body);
    }).join('');
  }
  return '<div class="folder-tree">'+branches(roots,[projectFilter()])+'</div>';
}
function matrixRows(rows){
  const groups=new Map(),stages=new Set();
  for(const t of rows){
    const label=[projectFilter()?'':t.project,t.task_group||'Ungrouped'].filter(Boolean).join(' / ');
    if(!groups.has(label))groups.set(label,new Map());
    const stage=t.activity_type||'Other work',cells=groups.get(label);
    stages.add(stage);if(!cells.has(stage))cells.set(stage,[]);cells.get(stage).push(t);
  }
  if(!rows.length)return '<p class="tb-empty">No tasks match these filters.</p>';
  const columns=[...new Set(['Simulation','Run record','Curves',...stages])].filter(s=>stages.has(s));
  return '<div class="task-table-wrap"><table class="task-table case-matrix"><thead><tr><th>Task group</th>'+columns.map(s=>'<th>'+esc(s)+'</th>').join('')+'</tr></thead><tbody>'+[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([label,cells])=>'<tr><th>'+esc(label)+'</th>'+columns.map(s=>'<td>'+(cells.get(s)||[]).map(t=>'<button class="matrix-task" data-edit="'+t.id+'" title="'+esc(t.title)+'">'+esc(t.title)+statusPill(t.status)+'</button>').join('')+(!cells.has(s)?'—':'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
document.addEventListener('toggle',e=>{
  const key=e.target.dataset?.folder;
  if(!key||!e.target.isConnected)return;
  const folds=readPersonal('task-folds',{});folds[key]=e.target.open;writePersonal('task-folds',folds);
},true);
function addGroupingFields(form,task){
  form.querySelector('.grouping-fields')?.remove();
  const field=document.createElement('section');
  field.className='grouping-fields form-grid';
  field.innerHTML='<label>Project<select name="project" class="field">'+projectOptions(task?.id?task.project:projectFilter(),'Unfiled')+'</select></label><label>Collection<input class="field" name="taskGroup" list="known-task-groups" maxlength="160" placeholder="Select or enter a collection"></label><datalist id="known-task-groups">'+options(projectCollections(task?.project||projectSpace.project))+'</datalist><label>Matrix activity<input name="activityType" class="field" maxlength="80" placeholder="e.g. Simulation"></label><div class="similar-tasks" aria-live="polite"></div>';
  form.elements.description.closest('label').before(field);
  const groupName=task?.id?task.task_group:projectSpace.collection;
  const labelFor=name=>{const [base,...path]=String(name||'').split(' / ');return [collectionLabel(base),...path].join(' / ');};
  form.elements.taskGroup.value=labelFor(groupName);
  field.querySelector('datalist').innerHTML=options(projectCollections(form.elements.project.value).map(labelFor));
  form.elements.activityType.value=task?.activity_type||'';
  function related(){
    const words=form.elements.title.value.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
    const matches=state.data.tasks.filter(t=>t.id!==task?.id&&(t.project||'')===form.elements.project.value&&words.some(w=>t.title.toLocaleLowerCase().includes(w))).slice(0,3);
    field.querySelector('.similar-tasks').textContent=matches.length?'Related tasks: '+matches.map(t=>t.title+' ('+t.status+')').join(' · '):'';
  }
  form.elements.title.oninput=related;form.elements.project.onchange=related;
}
function openGroupDialog(template,chooseTasks=false){
  const dialog=document.createElement('dialog');dialog.className='dialog';
  const builtins=[{name:'Numerical investigation',steps:['Simulation','Run record','Curves']},{name:'Interview study',steps:['Interview','Transcription','Analysis']}];
  const saved=readPersonal('task-templates',[]);
  const all=[...builtins,...saved];
  dialog.innerHTML='<form class="dialog-inner"><h2>'+(template?'Apply a task template':chooseTasks?'New task group':'Move selected tasks')+'</h2><label>Project<select class="field" name="project">'+projectOptions(projectFilter(),'Unfiled')+'</select></label><label>Group name<input class="field" name="group" maxlength="160" required placeholder="e.g. Fieldwork / Interviews"></label>'+(template?'<label>Template<select class="field" name="preset">'+all.map((x,i)=>'<option value="'+i+'">'+esc(x.name)+'</option>').join('')+'</select></label><label>Activities, one per line<textarea class="field" name="steps" rows="4"></textarea></label><label>Save as a reusable template (optional)<input name="saveName" class="field" maxlength="80"></label>':'')+'<p role="status"></p><div class="dialog-actions"><button type="button" class="button secondary">Cancel</button><button class="button solid">'+(template?'Create subtasks':chooseTasks?'Create group':'Move tasks')+'</button></div></form>';
  document.body.append(dialog);const form=dialog.querySelector('form'),f=form.elements;
  if(chooseTasks){
    const picker=document.createElement('fieldset');
    picker.className='group-task-picker';
    form.querySelector('[role=status]').before(picker);
    const showTasks=()=>{
      const tasks=state.data.tasks.filter(t=>(t.project||'')===f.project.value);
      picker.innerHTML='<legend>Choose existing tasks</legend>'+tasks.map(t=>
        '<label><input type="checkbox" name="member" value="'+t.id+'"><span><strong>'+esc(t.title)+'</strong><small>'+esc([t.task_group,t.activity_type,t.status].filter(Boolean).join(' · '))+'</small></span></label>'
      ).join('')+(tasks.length?'':'<p>This drive has no existing tasks.</p>');
    };
    f.project.onchange=showTasks;showTasks();
    f.group.placeholder='e.g. Sensitivity analysis';
    f.group.closest('label').insertAdjacentHTML('afterend','<small>Use a slash for a subgroup, e.g. Numerical Investigation / Sensitivity analysis.</small>');
  }
  if(template){f.steps.value=all[0].steps.join('\n');f.preset.onchange=()=>{f.steps.value=all[Number(f.preset.value)].steps.join('\n');};}
  dialog.querySelector('[type=button]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  form.onsubmit=async e=>{
    e.preventDefault();if(form.inert)return;form.inert=true;
    try{
      const group=f.group.value.trim(),project=f.project.value||null;
      if(!group)throw Error('Enter a group name.');
      if(template){
        const steps=f.steps.value.split('\n').map(s=>s.trim()).filter(Boolean);
        await api('/board/template',{method:'POST',body:{group,project,steps}});
        const name=f.saveName.value.trim();if(name)writePersonal('task-templates',[...saved.filter(x=>x.name!==name),{name,steps}]);
        await reload({quiet:true});toast('Template applied');
      }else{
        const ids=chooseTasks?new Set(new FormData(form).getAll('member').map(Number)):selectedTasks;
        if(!ids.size)throw Error('Choose at least one task for this group.');
        const moved=await batch(state.data.tasks.filter(t=>ids.has(t.id)).map(t=>changeItem(t,{project,taskGroup:group})));
        if(!moved)throw Error('Tasks could not be moved. Check the board and retry.');
        selectedTasks.clear();render();
      }
      dialog.close();
    }catch(error){dialog.querySelector('[role=status]').textContent=error.message;}finally{form.inert=false;}
  };dialog.showModal();
}
document.addEventListener('change',e=>{
  if(e.target.id==='board-project'){writePersonal('task-project',e.target.value);selectedTasks.clear();render();}
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-group-tasks],[data-task-template],[data-new-group]');
  if(b&&state.workspace.role!=='viewer')openGroupDialog(b.hasAttribute('data-task-template'),b.hasAttribute('data-new-group'));
});

function boardTools(){
  const views=['List','Hierarchy','Board','Matrix','Table','Schedule'].map(v=>'<button aria-pressed="'+(boardView===v)+'" data-board="'+v+'">'+v+'</button>').join('');
  return '<div class="tb-toolbar"><details class="lib-menu"><summary>View · '+esc(boardView)+'</summary><div>'+views+'</div></details><details class="lib-menu"><summary aria-label="Board actions">⋯</summary><div>'+(state.workspace.role!=='viewer'?'<button data-new-group>Group tasks</button><button data-task-template>Apply task template</button>':'')+'<button data-history="undo"  '+(!undoStack.length?'disabled':'')+'>Undo</button><button data-history="redo" '+(!redoStack.length?'disabled':'')+'>Redo</button><button data-export="CSV">Export CSV</button></div></details></div><div id="bulk-tools">'+bulkTools()+'</div>';
}
function bulkTools(){
  if(!selectedTasks.size)return '';
  return '<div class="rf-tools"><strong>'+selectedTasks.size+' selected</strong>'+(state.workspace.role!=='viewer'?'<button class="tiny-btn" data-group-tasks>Move to group</button>':'')+'<label>Action <select id="batch-kind">'+options(['Set status','Assign','Research phase','Shift dates'])+'</select></label><span id="batch-options">'+bulkOptions('Set status')+'</span><button class="button solid" data-batch>Apply</button><button class="tiny-btn" data-clear-picks>Clear</button></div>';
}
function bulkOptions(kind){
  if(kind==='Shift dates')return '<input id="batch-value" aria-label="Shift by days" type="number" value="1" min="-3650" max="3650">';
  return '<select aria-label="New value" id="batch-value">'+(kind==='Assign'?recordOptions(state.data.members,'name'):options(kind==='Research phase'?phases:statuses))+'</select>';
}
function foldedLanes(){return new Set(readPersonal('folded-task-groups',['Done']));}
function taskBoardRow(t){
  const writable=state.workspace.role!=='viewer';

  const due=t.due_date||'',late=due&&due<today()&&t.status!=='Done';
  const concurrent=due&&t.status!=='Done'?state.data.tasks.filter(x=>x.status!=='Done'&&x.due_date===due).length:0;

  const menu=writable?'<details class="lib-menu"><summary aria-label="Actions for '+esc(t.title)+'">⋯</summary><div><button data-edit="'+t.id+'">Edit task</button><label>Move to<select class="field" data-card-status="'+t.id+'">'+statuses.map(v=>'<option '+(t.status===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><button class="danger" data-delete-task="'+t.id+'">Delete task</button></div></details>':'';
  return '<article class="tb-row" draggable="'+writable+'" data-drag="'+t.id+'">'+pick(t)+'<div class="tb-name"><button class="text-link" data-edit="'+t.id+'">'+esc(t.title)+'</button>'+renderTaskNotes(t.description)+taskReportAction(t)+'</div><span class="tb-owner">'+esc(t.assignee_name||'Unassigned')+'</span>'+statusPill(t.status)+'<span class="tb-date '+(late?'late':'')+'" title="'+(concurrent>1?concurrent+' tasks due on this date':esc(due))+'">'+(late?'Overdue · ':'')+esc(due?shortDate(due+'T12:00:00'):'No due date')+'</span>'+menu+'</article>';
}
function boardContent(){
  const rows=filteredTasks();
  if(!rows.length){
    const filtered=state.search||state.filter!=='All'||state.phaseFilter!=='All'||state.quickFilter||dueFilter||openOnly||assigneeFilter!==null;
    return filtered?'<p>No tasks match these filters. <button class="text-link" data-reset-board>Clear filters</button></p>':'<p class="tb-empty">No tasks here yet.</p>';
  }
  if(boardView==='List'){
    const groups=new Map();
    for(const t of rows){const key=[projectSpace.project?'':t.project,collectionLabel(taskCollection(t))||'Uncollected'].filter(Boolean).join(' / ');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);}
    return [...groups].map(([name,items])=>'<section class="tb-group"><h3>'+esc(name)+'</h3>'+items.map(taskBoardRow).join('')+'</section>').join('');
  }
  if(boardView==='Hierarchy')return treeRows(rows);
  if(boardView==='Matrix')return matrixRows(rows);
  if(boardView==='Table')return table(rows);
  if(boardView==='Schedule')return schedule(rows);
  const folded=foldedLanes(),write=state.workspace.role!=='viewer';
  return '<div class="tb-groups">'+statuses.map((status,i)=>{
    const cards=rows.filter(t=>t.status===status),open=!folded.has(status),limit=state.data.limits?.find(l=>l.status===status)?.capacity;
    const actions=write?'<button class="tb-add" data-new-task="'+status+'" aria-label="Add task to '+status+'">+ Add task</button><details class="lib-menu"><summary aria-label="'+status+' group settings">⋯</summary><div><button data-limit="'+status+'">Set task limit</button></div></details>':'';
    return '<section class="tb-group tone-'+i+'" data-lane="'+status+'"><header><button class="tb-toggle" data-fold-lane="'+status+'" aria-expanded="'+open+'" aria-controls="tb-items-'+i+'"><span aria-hidden="true">'+(open?'▾':'▸')+'</span><i></i>'+status+' <small>'+cards.length+(limit?' / '+limit:'')+'</small></button>'+actions+'</header><div id="tb-items-'+i+'" '+(open?'':'hidden')+'>'+cards.map(taskBoardRow).join('')+(cards.length?'':'<p class="tb-empty">No matching tasks</p>')+'</div></section>';
  }).join('')+'</div>';
}
function schedule(rows){
  const dates=rows.flatMap(t=>[t.start_date,t.due_date]).filter(Boolean).sort();
  const first=dates[0]||today(), last=dates.at(-1)||first;
  const days=Math.max(7,Math.round((Date.parse(last)-Date.parse(first))/dayMs)+3);
  queueMicrotask(dependencyLines);
  return '<p>'+first+' — '+shiftDate(first,days-1)+'</p><div id="schedule-grid" style="position:relative">'+rows.map(t=>{
    const start=t.start_date||t.due_date,end=t.due_date||start;
    const left=start?100*(Date.parse(start)-Date.parse(first))/dayMs/days:0;
    const width=start?100*((Date.parse(end)-Date.parse(start))/dayMs+1)/days:0;
    return '<div class="rf-schedule" data-schedule-task="'+t.id+'">'+pick(t)+'<button class="text-link" data-edit="'+t.id+'">'+esc(t.title)+'</button><div class="rf-track" data-days="'+days+'">'+(start?'<button class="rf-bar" data-bar="'+t.id+'" title="'+start+' to '+end+'" style="left:'+left+'%;width:'+width+'%"><span data-edge="start">‹</span><span data-edge="end">›</span></button>':'Unscheduled')+'</div><button class="tiny-btn" data-dates="'+t.id+'">Dates</button><button class="tiny-btn" draggable="true" data-wire="'+t.id+'" title="Connect to a successor task">Link</button></div>';
  }).join('')+'</div>';
}
function detailPanel(t){
  const deps=state.data.dependencies||[], comments=(state.data.comments||[]).filter(c=>c.task_id===t.id), runs=(state.data.runs||[]).filter(r=>r.task_id===t.id);
  const remove=(kind,id)=>libWritable()?'<button type="button" class="tiny-btn danger" data-detail="delete-'+kind+'" data-item="'+id+'">Delete '+kind+'</button>':'';
  const text=(label,key)=>'<label>'+label+'<input class="field" data-run-field="'+key+'"></label>';
  return '<section class="rf-detail"><div data-peer-view="'+esc('Editing '+t.title)+'"></div><h3>Dependencies</h3>'+deps.filter(d=>d.successor===t.id).map(d=>'Blocked by '+recordLink('task',d.predecessor)+' <button type="button" data-unlink="'+d.predecessor+'">Remove</button>').join(' ')+deps.filter(d=>d.predecessor===t.id).map(d=>' Blocks '+recordLink('task',d.successor)).join(' ')+
    '<label>Preceding task<select class="field" id="predecessor">'+recordOptions(state.data.tasks.filter(x=>x.id!==t.id),'title')+'</select></label><button type="button" class="tiny-btn" data-detail="dependency">Link dependency</button><h3>Discussion</h3>'+comments.map(c=>'<p><b>'+esc(c.name)+'</b> '+esc(c.body)+' '+remove('comment',c.id)+'</p>').join('')+'<textarea aria-label="Comment" class="field" id="new-comment"></textarea><button type="button" class="tiny-btn" data-detail="comment">Post comment</button>'+
    (['Analytical','Numerical'].includes(t.phase)?'<details><summary>Experiment runs ('+runs.length+')</summary><div class="task-table-wrap"><table class="task-table"><tr>'+['Run','Parameters','Mesh','Time step','Solver','Convergence','Output'].map(x=>'<th>'+x+'</th>').join('')+'</tr>'+runs.map((r,i)=>'<tr>'+['label','parameters','mesh','time_step','solver_status','convergence'].map(k=>'<td class="'+(i&&runs[i-1][k]!==r[k]?'rf-diff':'')+'">'+esc(r[k])+'</td>').join('')+'<td>'+recordLink('file',r.output_id)+' '+remove('run',r.id)+'</td></tr>').join('')+'</table></div><div class="form-grid">'+[['Run name','label'],['Parameters','parameters'],['Mesh','mesh'],['Time step','timeStep'],['Solver status','status'],['Convergence','convergence']].map(a=>text(...a)).join('')+'<label>Output<select id="run-output">'+recordOptions(state.data.files,'original_name')+'</select></label></div><button type="button" class="tiny-btn" data-detail="run">Log run</button></details>':'')+
    '<h3>Ask the research agent</h3>'+['Propose subtasks','Summarize discussion','Draft a literature review paragraph','Detect conflicting findings'].map(a=>'<button type="button" class="tiny-btn" data-task-ai="'+esc(a)+'">'+esc(a)+'</button>').join(' ')+'</section>';
}
async function batch(items,history='normal'){
  if(busyMutation||!items.length)return;
  busyMutation=true;
  const inverse=[], keys={taskGroup:'task_group',activityType:'activity_type',dueDate:'due_date',startDate:'start_date',assigneeId:'assignee_id'};
  try {
    for(const i of items){
      const t=taskById(i.id);
      if(!t||t.revision!==i.revision)throw Error('Task changed. Review its current version.');
      const before={};
      for(const [field,value] of Object.entries(i.changes)){
        const key=keys[field]||field;
        before[field]=t[key]??null;t[key]=value;
      }
      inverse.push({id:t.id,changes:before});
    }
    render();
    const saved=await api('/board/batch',{method:'POST',body:{items}});
    inverse.forEach((i,n)=>i.revision=saved[n].revision);
    // Rebase the next local history entry only after a successful revision check.
    const pending=history==='undo'?undoStack.slice(0,-1):history==='redo'?redoStack.slice(0,-1):[];
    for(const row of saved){
      const next=pending.flat().findLast(entry=>entry.id===row.id);
      if(next)next.revision=row.revision;
    }
    if(history==='undo'){undoStack.pop();redoStack.push(inverse);}
    else {if(history==='redo')redoStack.pop();else redoStack=[];undoStack.push(inverse);}
    toast(history==='undo'?'Change undone':'Changes saved');
    const restore=document.createElement('button');restore.className='tiny-btn';restore.dataset.history=history==='undo'?'redo':'undo';restore.textContent=history==='undo'?'Redo':'Undo';$('toast').append(' ',restore);
    return true;
  }catch(e){
    for(const i of inverse)for(const [k,v] of Object.entries(i.changes))taskById(i.id)[keys[k]||k]=v;
    toast(e.message,true);
  }finally{render();await reload({quiet:true});busyMutation=false;}
}
const changeItem=(t,changes)=>({id:t.id,revision:t.revision,changes});
document.addEventListener('dragstart',e=>{const card=e.target.closest('[data-drag]');if(card)e.dataTransfer.setData('text/task',card.dataset.drag);});
document.addEventListener('dragover',e=>{if(e.target.closest('[data-lane]'))e.preventDefault();});
document.addEventListener('drop',e=>{
  const lane=e.target.closest('[data-lane]');if(!lane)return;
  e.preventDefault();const t=taskById(e.dataTransfer.getData('text/task'));
  if(t&&t.status!==lane.dataset.lane)batch([changeItem(t,{status:lane.dataset.lane})]);
});
document.addEventListener('pointerdown',e=>{
  const bar=e.target.closest('[data-bar]');if(!bar)return;
  const x=e.clientX,track=bar.parentElement,edge=e.target.dataset.edge,t=taskById(bar.dataset.bar);
  bar.setPointerCapture(e.pointerId);
  bar.onpointermove=ev=>{bar.style.transform='translateX('+(ev.clientX-x)+'px)';};
  bar.onpointercancel=()=>{bar.style.transform='';bar.onpointermove=null;};
  bar.onpointerup=ev=>{
    bar.onpointermove=null;bar.style.transform='';
    const days=Math.round((ev.clientX-x)/track.clientWidth*Number(track.dataset.days));
    if(!days)return;
    const start=t.start_date||t.due_date,end=t.due_date||start;
    batch([changeItem(t,{startDate:shiftDate(start,edge==='end'?0:days),dueDate:shiftDate(end,edge==='start'?0:days)})]);
  };
});
function downloadText(filename,body,type){
  const url=URL.createObjectURL(new Blob([body],{type}));
  const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportReport(format){
  const rows=['tasks','mine'].includes(state.page)?filteredTasks().filter(t=>!selectedTasks.size||selectedTasks.has(t.id)):state.data.tasks;
  if(format==='PDF'){window.print();return;}
  if(format==='BibTeX'){downloadText('references.bib',state.data.files.map(buildBibtexFallback).join('\n\n'),'text/plain');return;}
  if(format==='Markdown'){downloadText('research-report.md','# '+state.workspace.name+'\n\n'+rows.map(t=>'- ['+(t.status==='Done'?'x':' ')+'] '+t.title+' — '+t.phase+' · '+t.status+' · '+(t.due_date||'Unscheduled')).join('\n'),'text/markdown');return;}
  const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
  downloadText('research-tasks.csv',[['Title','Phase','Status','Assignee','Due'],...rows.map(t=>[t.title,t.phase,t.status,t.assignee_name,t.due_date])].map(row=>row.map(cell).join(',')).join('\r\n'),'text/csv');
}
function overviewAnalytics(){
  const rows=state.data.tasks;
  const bar=(label,list,attr)=>'<button class="rf-metric" '+attr+'><b>'+esc(label)+'</b><span class="rf-stack">'+statuses.map((s,i)=>'<i class="lane-'+i+'" style="width:'+(100*list.filter(t=>t.status===s).length/list.length)+'%"></i>').join('')+'</span><span>'+list.filter(t=>t.status==='Done').length+'/'+list.length+' done</span></button>';
  return '<section class="card panel section-spacer"><h2>Progress by phase</h2>'+phases.filter(p=>rows.some(t=>t.phase===p)).map(p=>bar(p,rows.filter(t=>t.phase===p),'data-phase-drill="'+esc(p)+'"')).join('')+'<h3>Team workload</h3>'+state.data.members.map(m=>'<button class="tiny-btn" data-workload="'+m.id+'">'+esc(m.name)+' · '+rows.filter(t=>t.assignee_id===m.id&&t.status!=='Done').length+' open</button>').join(' ')+boardInsights()+focusedGraph()+'<div class="rf-tools">'+['Markdown','CSV','PDF','BibTeX'].map(f=>'<button class="tiny-btn" data-export="'+f+'">'+f+'</button>').join('')+'</div></section>';
}
function graphView(){
  const {tasks,files,notes,runs=[],dependencies=[]}=state.data;
  const groups=[tasks.map(t=>['task',t.id,t.title]),files.map(f=>['file',f.id,f.original_name]),notes.map(n=>['note',n.id,n.body]),runs.map(r=>['run',r.id,r.label,r.task_id])];
  const points=new Map(),edges=[];
  groups.forEach((nodes,i)=>nodes.forEach(([kind,id],j)=>points.set(kind+id,[95+i*190,30+j*56])));
  function edge(a,b){const from=points.get(a),to=points.get(b);if(from&&to)edges.push('<path d="M'+from.join(' ')+' Q'+(from[0]+50)+' '+((from[1]+to[1])/2)+' '+to.join(' ')+'"/>');}
  tasks.forEach(t=>t.source_ids?.forEach(id=>edge('task'+t.id,'file'+id)));
  notes.forEach(n=>{for(const id of n.task_ids||[n.task_id])edge('note'+n.id,'task'+id);for(const id of n.source_ids||[n.source_id])edge('note'+n.id,'file'+id);});
  runs.forEach(r=>{edge('run'+r.id,'task'+r.task_id);edge('run'+r.id,'file'+r.output_id);});
  dependencies.forEach(d=>edge('task'+d.predecessor,'task'+d.successor));
  const h=Math.max(1,...groups.map(g=>g.length))*56+12;
  return '<div class="rf-graph"><div style="width:760px;height:'+h+'px"><svg aria-hidden="true" width="760" height="'+h+'">'+edges.join('')+'</svg>'+groups.flat().map(([kind,id,label,parent])=>{
    const [x,y]=points.get(kind+id);
    return '<button class="tiny-btn" data-record="'+(parent?'task':kind)+'" data-record-id="'+(parent||id)+'" title="'+esc(label)+'" style="left:'+(x-73)+'px;top:'+(y-15)+'px">'+kind+' · '+esc(label.slice(0,40))+'</button>';
  }).join('')+'</div></div>';
}
document.addEventListener('change',e=>{
  if(e.target.dataset.cardStatus){const t=taskById(e.target.dataset.cardStatus);if(t){const status=e.target.value;if(['Done','Blocked'].includes(status)){e.target.value=t.status;openTask({...t,status});}else batch([changeItem(t,{status})]);}}
  if(e.target.dataset.pick){const id=Number(e.target.dataset.pick);if(e.target.checked)selectedTasks.add(id);else selectedTasks.delete(id);$('bulk-tools').innerHTML=bulkTools();}
  if(e.target.id==='batch-kind')$('batch-options').innerHTML=bulkOptions(e.target.value);
});
document.addEventListener('click',async e=>{
  const el=e.target.closest('button');if(!el)return;
  const d=el.dataset;
  try{
    if(d.quickTask){state.quickFilter=state.quickFilter===d.quickTask?'':d.quickTask;render();}
    if(d.foldLane){
      const collapsed=foldedLanes(),status=d.foldLane;
      if(collapsed.has(status))collapsed.delete(status);else collapsed.add(status);
      writePersonal('folded-task-groups',[...collapsed]);render();
      document.querySelector('[data-fold-lane="'+status+'"]')?.focus();
    }
    if(d.board){boardView=d.board;writePersonal('board-layout',d.board);render();}
    if(d.export)exportReport(d.export);
    if(d.clearPicks!==undefined){selectedTasks.clear();render();}
    if(d.limit){const input=prompt('Maximum tasks in '+d.limit+' (0 for unlimited)',state.data.limits.find(l=>l.status===d.limit)?.capacity||0);if(input!==null){await api('/board/limit',{method:'POST',body:{status:d.limit,capacity:Number(input)}});await reload();}}
    if(d.batch!==undefined){
      const kind=$('batch-kind').value,val=$('batch-value').value;
      const items=state.data.tasks.filter(t=>selectedTasks.has(t.id)).map(t=>{
        if(kind==='Shift dates'){
          if(!Number.isInteger(Number(val))||Math.abs(val)>3650)throw Error('Enter a whole number of days within 3650');
          if(!t.due_date)throw Error('Set a due date for '+t.title+' before shifting it');
          return changeItem(t,{dueDate:shiftDate(t.due_date,Number(val)),startDate:t.start_date?shiftDate(t.start_date,Number(val)):null});
        }
        return changeItem(t,kind==='Assign'?{assigneeId:Number(val)||null}:kind==='Research phase'?{phase:val}:{status:val});
      });await batch(items);
    }
    if(d.history){const items=(d.history==='undo'?undoStack:redoStack).at(-1);if(items)await batch(items,d.history);}
    if(d.dates){const t=taskById(d.dates),start=prompt('Start date (YYYY-MM-DD)',t.start_date||t.due_date||today());if(!start)return;const end=prompt('Due date (YYYY-MM-DD)',t.due_date||start);if(end)await batch([changeItem(t,{startDate:start,dueDate:end})]);}
    if(d.detail||d.unlink){
      const id=Number($('task-form').elements.id.value),kind=d.detail||'unlink',body={kind};
      if(kind==='delete-comment'||kind==='delete-run'){if(!confirm('Delete this '+kind.slice(7)+'?'))return;body.id=Number(d.item);}
      if(kind==='dependency'||kind==='unlink')body.predecessor=Number(d.unlink||$('predecessor').value);
      if(kind==='comment')body.body=$('new-comment').value;
      if(kind==='run'){document.querySelectorAll('[data-run-field]').forEach(f=>body[f.dataset.runField]=f.value);body.outputId=Number($('run-output').value)||null;}
      await api('/tasks/'+id+'/detail',{method:'POST',body});await reload();
      document.querySelector('.rf-detail').outerHTML=detailPanel(taskById(id));toast('Saved');
    }
    if(d.taskAi){const t=taskById($('task-form').elements.id.value);$('task-dialog').close();goto('agent');await handleAgent(d.taskAi+' for task '+t.id+' “'+t.title+'” using its linked records.');}
    if(d.phaseDrill||d.workload){resetBoardFilters();state.phaseFilter=d.phaseDrill||'All';if(d.workload){assigneeFilter=Number(d.workload);openOnly=true;}goto('tasks');}
    if(d.command){$('find-records').close();if(d.command==='create')openTask();else goto(d.command);}
  }catch(error){toast(error.message,true);}
});
document.addEventListener('input',e=>{
  if(e.target.id!=='find-query')return;
  const term=e.target.value.toLowerCase();
  const commands={projects:'Projects',mine:'My work',home:'Home',create:'Create a task',overview:'Overview',tasks:'Task board',files:'Research library',notes:'Research notebook',agent:'Ask the AI research agent',analysis:'Data analysis',activity:'Activity timeline',team:'Team'};
  $('find-results').insertAdjacentHTML('afterbegin',Object.entries(commands).filter(([,v])=>v.toLowerCase().includes(term)).map(([k,v])=>'<button class="tiny-btn" data-command="'+k+'">'+v+'</button>').join(' '));
});
document.addEventListener('input',e=>{
  if(e.target.id!=='find-query')return;
  const term=e.target.value.trim().toLowerCase();
  const matches=(state.data.libraryProjects||[]).filter(p=>term&&p.toLowerCase().includes(term)).map(p=>spaceButton('open',p,p));
  const workspaceButtons=state.workspaces.filter(w=>w.id!==state.workspace.id&&('switch '+w.name).toLowerCase().includes(term)).map(w=>'<button class="tiny-btn" data-switch-workspace="'+w.id+'">Switch to '+esc(w.name)+'</button>');
  const assignments=term.startsWith('assign')?state.data.tasks.filter(t=>t.title.toLowerCase().includes(term.slice(6).trim())).slice(0,10).map(t=>'<button class="tiny-btn" data-assign-task="'+t.id+'">Assign '+esc(t.title)+'</button>'):[];
  $('find-results').insertAdjacentHTML('beforeend',matches.concat(workspaceButtons,assignments,term?['<button class="tiny-btn" data-agent-query>Ask research agent</button>']:[]).join(' '));
});
document.addEventListener('keydown',e=>{
  if(!state.user)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if($('find-records').open)$('find-records').close();else $('open-finder').click();}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!document.querySelector('dialog[open]')&&!e.target.closest('input,select,textarea,[contenteditable]')){
    const items=(e.shiftKey?redoStack:undoStack).at(-1);
    if(items){e.preventDefault();batch(items,e.shiftKey?'redo':'undo');}
  }
  if($('find-records').open&&['ArrowDown','ArrowUp','Enter'].includes(e.key)){
    const list=[...$('find-results').querySelectorAll('button')];if(!list.length)return;
    const idx=list.indexOf(document.activeElement);
    if(e.key==='Enter'&&idx===-1){e.preventDefault();list[0].click();}
    if(e.key!=='Enter'){e.preventDefault();list[(idx+(e.key==='ArrowDown'?1:-1)+list.length)%list.length].focus();}
  }
});
const matrixFields=['Methodology','Governing equations','Boundary conditions','Key findings','Limitations'];
function dimensions(){return [...new Set([...matrixFields,...state.data.files.flatMap(f=>Object.keys(f.citation_meta?.dimensions||{}))])];}
function previewDialog(){
  let dlg=$('source-reader');
  if(dlg)return dlg;
  dlg=document.createElement('dialog');dlg.id='source-reader';dlg.className='dialog';dlg.setAttribute('aria-label','Source reader');
  dlg.style.cssText='width:min(960px,96vw);max-width:96vw;max-height:92dvh;overflow:auto';document.body.append(dlg);return dlg;
}
function imageSource(file){return /\.(png|jpe?g|gif|webp)$/i.test(file.original_name);}
async function readSource(id){
  const file=state.data.files.find(f=>f.id===id);if(!file)return;
  const dlg=previewDialog();dlg.dataset.id=id;dlg.innerHTML='<div class="dialog-inner"><div class="dialog-top"><h2>'+esc(file.original_name)+'</h2><form method="dialog"><button class="tiny-btn">Close</button></form></div><section id="reader-body" aria-live="polite">Opening source…</section></div>';
  dlg.showModal();const body=$('reader-body');
  if(imageSource(file)){
    const other=state.data.files.filter(f=>f.id!==id&&imageSource(f));
    body.innerHTML='<label>Compare with <select id="compare-image">'+recordOptions(other,'original_name')+'</select></label><div style="display:flex;overflow:auto;gap:10px"><img data-lightbox src="/api/files/'+id+'/preview" alt="'+esc(file.original_name)+'" style="max-width:100%;min-width:0;object-fit:contain"><img id="second-image" hidden alt="Comparison image" style="max-width:50%;min-width:0;object-fit:contain"></div><button class="tiny-btn" id="zoom-plot">Zoom image</button>';
    return;
  }
  try {
    const result=await api('/files/'+id+'/preview');
    body.innerHTML='<p>Select a passage, then save it with its source.</p><div class="inline-actions"><button data-quote="task">Create follow-up task</button><button data-quote="note">Save notebook quote</button></div><pre id="source-text" tabindex="0" style="white-space:pre-wrap;line-height:1.6;user-select:text"></pre>';
    body.querySelector('pre').textContent=result.text||'No selectable text was extracted.';
  }catch(e){body.textContent=e.message;}
}
document.addEventListener('selectionchange',()=>{
  const box=$('source-text'),sel=window.getSelection();
  if(box&&sel&&!sel.isCollapsed&&box.contains(sel.anchorNode)&&box.contains(sel.focusNode))box.dataset.quote=sel.toString().slice(0,4500);
});
document.addEventListener('change',e=>{
  if(e.target.id==='compare-image'){
    const img=$('second-image');img.hidden=!e.target.value;if(!img.hidden)img.src='/api/files/'+Number(e.target.value)+'/preview';
    document.querySelector('[data-lightbox]').style.maxWidth=img.hidden?'100%':'50%';
  }
});
document.addEventListener('click',async e=>{
  const btn=e.target.closest('button');if(!btn)return;
  try{
    if(btn.id==='import-reference'){
      const identifier=$('source-identifier').value.trim();if(!identifier)return;
      btn.disabled=true;
      try{const r=await api('/files/import',{method:'POST',body:{identifier}});
        if(projectSpace.project)await libPatch(r.id,{library:{addProject:projectSpace.project,...(projectSpace.collection?{add:projectSpace.collection}:{})}});state.activeReviewFileId=r.id;await reload();toast('Reference imported');}finally{btn.disabled=false;}
    }
    if(btn.dataset.preview)await readSource(Number(btn.dataset.preview));
    if(btn.id==='zoom-plot'){
      const img=document.querySelector('[data-lightbox]');img.style.maxWidth=img.style.maxWidth==='none'?'100%':'none';
    }
    if(btn.dataset.quote){
      const quote=$('source-text')?.dataset.quote;
      if(!quote)throw Error('Select a passage in the source first.');
      const dialog=previewDialog(),id=Number(dialog.dataset.id),f=state.data.files.find(row=>row.id===id);
      if(btn.dataset.quote==='task'){dialog.close();openTask({title:'Follow up on '+f.original_name.slice(0,150),description:quote,source_ids:[id]});}
      else{await api('/notes',{method:'POST',body:{sourceId:id,body:quote}});dialog.close();await reload();toast('Quote saved with its source');}
    }
    if(btn.dataset.dimension||btn.dataset.newDimension){
      const f=state.data.files.find(row=>row.id===Number(btn.dataset.dimension||btn.dataset.newDimension));
      const key=(btn.dataset.key||prompt('Research dimension, e.g. Archive or Boundary conditions')||'').trim().slice(0,72);
      if(!key||['__proto__','prototype','constructor'].includes(key))return;
      const current=f.citation_meta||{},value=prompt(key,current.dimensions?.[key]||'');if(value===null)return;
      await api('/files/'+f.id+'/metadata',{method:'PATCH',body:{citation_meta:{...current,dimensions:{...current.dimensions,[key]:value.slice(0,4000)}}}});
      await reload();
    }
  }catch(error){toast(error.message,true);}
});

const tabIdentity=window.crypto.randomUUID();
let nearby=[],lastPointer=0,pointerInFlight=false,assigneeFilter=null,dueFilter=false,openOnly=false;
function participantBadges(peers){
  const unique=[...new Map(peers.map(p=>[p.user+'|'+p.view,p])).values()];
  return unique.map(p=>'<span style="display:inline-flex;align-items:center;gap:4px;margin-inline-end:7px" title="'+esc(p.name+' · '+p.view)+'"><b class="avatar small" aria-hidden="true">'+esc(initials(p.name))+'</b><span>'+esc(p.name)+' · '+esc(p.view)+'</span></span>').join('');
}
function showPresence(peers){
  nearby=peers;
  $('presence').innerHTML=participantBadges(peers);
  const scopes=document.querySelectorAll('[data-peer-view]');
  scopes.forEach(el=>{el.innerHTML=participantBadges(peers.filter(p=>p.view===el.dataset.peerView));});
}
function cursorSurface(){return $('task-dialog').open?$('task-dialog'):$('content');}
document.addEventListener('pointermove',async e=>{
  if(!live||nearby.length<2||performance.now()-lastPointer<300||pointerInFlight)return;
  const surface=cursorSurface();
  if(!surface.contains(e.target))return;
  const b=surface.getBoundingClientRect();if(!b.width||!b.height)return;
  lastPointer=performance.now();pointerInFlight=true;
  try{await api('/live/cursor',{method:'POST',body:{tab:tabIdentity,x:(e.clientX-b.left)/b.width,y:(e.clientY-b.top)/b.height}});}
  catch{}finally{pointerInFlight=false;}
});
function showCursor(p){
  if(!p.tab||p.tab===tabIdentity)return;
  let marker=[...document.querySelectorAll('.rf-cursor')].find(el=>el.dataset.peer===p.tab);
  if(!marker){marker=document.createElement('span');marker.className='rf-cursor';marker.dataset.peer=p.tab;cursorSurface().append(marker);}
  const b=cursorSurface().getBoundingClientRect();
  marker.textContent='↖ '+p.name;marker.style.cssText='pointer-events:none;position:fixed;z-index:40;color:white;background:#286d65;border-radius:6px;padding:2px 5px;font-size:11px;left:'+(b.left+p.x*b.width)+'px;top:'+(b.top+p.y*b.height)+'px';
  clearTimeout(marker.expiry);marker.expiry=setTimeout(()=>marker.remove(),1800);
}
function boardInsights(){
  const rows=state.data.tasks,deps=state.data.dependencies||[],workers=[...state.data.members,{id:0,name:'Unassigned'}];
  const overdue=rows.filter(t=>t.status!=='Done'&&t.due_date&&t.due_date<today());
  const grid=workers.map(m=>{
    const assigned=rows.filter(t=>(t.assignee_id||0)===m.id);
    return '<tr><th>'+esc(m.name)+'</th>'+statuses.map(s=>{
      const count=assigned.filter(t=>t.status===s).length;
      return '<td><button class="tiny-btn" style="background:rgba(50,145,120,'+Math.min(.5,.04+count*.07)+')" data-heat-user="'+m.id+'" data-heat-status="'+s+'" aria-label="'+esc(m.name+', '+s+', '+count+' tasks')+'">'+count+'</button></td>';
    }).join('')+'</tr>';
  }).join('');
  const blocked=rows.filter(t=>t.status==='Blocked'||deps.some(d=>d.successor===t.id&&taskById(d.predecessor)?.status!=='Done'));
  function chain(id,path=[],depth=0){
    if(depth>10||path.includes(id))return '';
    const parents=deps.filter(d=>d.successor===id&&taskById(d.predecessor)?.status!=='Done').slice(0,6);
    return parents.map(d=>chain(d.predecessor,[...path,id],depth+1)).filter(Boolean).join(' / ')+(parents.length?' → ':'')+recordLink('task',id);
  }
  return '<div class="two-col section-spacer"><section><h3>Workload by status</h3><div class="task-table-wrap"><table class="task-table"><tr><th>Teammate</th>'+statuses.map(s=>'<th>'+s+'</th>').join('')+'</tr>'+grid+'</table></div></section><section><h3>Last 7 days</h3>'+((state.data.velocity||[]).map(v=>'<p>'+esc(v.phase)+' · '+v.completed+' completed</p>').join('')||'<p>No recorded completions in this period.</p>')+'<button class="tiny-btn" data-overdue>Overdue · '+overdue.length+'</button><h3>Blocked work</h3>'+ (blocked.map(t=>'<p>'+chain(t.id)+'</p>').join('')||'<p>No blocked tasks.</p>')+'</section></div>';
}
let dependencyStart=null;
function dependencyLines(){
  const root=$('schedule-grid');if(!root)return;
  root.querySelector('.rf-arrows')?.remove();
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','rf-arrows');svg.setAttribute('aria-hidden','true');
  svg.style.cssText='position:absolute;inset:0;height:100%;width:100%;pointer-events:none;overflow:visible';
  const rect=root.getBoundingClientRect();
  svg.innerHTML='<defs><marker id="dep-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8" fill="#557f7a"/></marker></defs>';
  for(const d of state.data.dependencies||[]){
    const a=root.querySelector('[data-bar="'+d.predecessor+'"]'),b=root.querySelector('[data-bar="'+d.successor+'"]');if(!a||!b)continue;
    const from=a.getBoundingClientRect(),to=b.getBoundingClientRect();
    const x=from.right-rect.left,y=from.top+from.height/2-rect.top,ex=to.left-rect.left,ey=to.top+to.height/2-rect.top;
    const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M'+x+' '+y+' C'+(x+20)+' '+y+' '+(ex-20)+' '+ey+' '+ex+' '+ey);
    path.setAttribute('fill','none');path.setAttribute('stroke','#557f7a');path.setAttribute('marker-end','url(#dep-arrow)');svg.append(path);
  }
  root.append(svg);
}
window.addEventListener('resize',dependencyLines);
async function connectDependency(from,to){
  if(!from||!to||from===to)return;
  try{await api('/tasks/'+to+'/detail',{method:'POST',body:{kind:'dependency',predecessor:from}});await reload();toast('Dependency saved');}catch(e){toast(e.message,true);}
}
document.addEventListener('dragstart',e=>{
  const el=e.target.closest('[data-wire]');if(el)e.dataTransfer.setData('application/x-task-dependency',el.dataset.wire);
});
document.addEventListener('dragover',e=>{if(e.target.closest('[data-schedule-task]')&&e.dataTransfer.types.includes('application/x-task-dependency'))e.preventDefault();});
document.addEventListener('drop',e=>{const row=e.target.closest('[data-schedule-task]');if(!row)return;const source=Number(e.dataTransfer.getData('application/x-task-dependency'));if(source){e.preventDefault();connectDependency(source,Number(row.dataset.scheduleTask));}});
document.addEventListener('click',async e=>{
  const el=e.target.closest('button');if(!el)return;
  if(el.dataset.wire){const id=Number(el.dataset.wire);if(dependencyStart){const from=dependencyStart;dependencyStart=null;await connectDependency(from,id);}else{dependencyStart=id;toast('Choose the successor task’s Link button');}}
  if(el.hasAttribute('data-overdue')||el.hasAttribute('data-heat-user')){
    resetBoardFilters();dueFilter=el.hasAttribute('data-overdue');
    if(!dueFilter){assigneeFilter=Number(el.dataset.heatUser);state.filter=el.dataset.heatStatus;}goto('tasks');
  }
  if(el.hasAttribute('data-reset-board')){resetBoardFilters();render();}
  if(el.dataset.switchWorkspace){$('find-records').close();const sw=$('workspace-switcher');sw.value=el.dataset.switchWorkspace;sw.dispatchEvent(new Event('change',{bubbles:true}));}
  if(el.dataset.assignTask){$('find-records').close();if($('task-dialog').open)$('task-dialog').close();openTask(taskById(el.dataset.assignTask));$('task-assign').focus();}
  if(el.hasAttribute('data-agent-query')){const msg=$('find-query').value.trim();$('find-records').close();await handleAgent(msg);}
});
function resetBoardFilters(){state.quickFilter='';state.search='';state.phaseFilter='All';state.filter='All';dueFilter=false;assigneeFilter=null;openOnly=false;}
document.addEventListener('change',async e=>{
  if(!e.target.dataset.memberRole)return;
  try{await api('/members/'+e.target.dataset.memberRole,{method:'PATCH',body:{role:e.target.value}});toast('Workspace role updated');}catch(err){toast(err.message,true);}await reload();
});

const boardStyles=document.createElement('style');
boardStyles.textContent=".rf-tools,.rf-lane header,.rf-schedule,.rf-metric{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}.rf-tools{margin:0 0 1rem}.rf-tools [aria-pressed=true]{background:#243c38;color:white}.rf-board{display:grid;grid-template-columns:repeat(4,minmax(165px,1fr));gap:12px;overflow:auto;padding-bottom:8px}.rf-lane{background:#f5f7f6;border-radius:10px;border-top:3px solid var(--lane);padding:10px;min-height:180px}.lane-0{--lane:#8793a5}.lane-1{--lane:#c88b3c}.lane-2{--lane:#c16a6a}.lane-3{--lane:#389480}.rf-lane header{justify-content:space-between;margin-bottom:12px}.rf-card{display:grid;gap:10px;background:white;border:1px solid #d8dfdb;border-radius:8px;padding:12px;margin:8px 0;cursor:grab}.rf-card button{text-align:left}.rf-card small,.rf-presence{color:#47665c}.rf-presence{max-width:23vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.75rem}.rf-detail{display:grid;gap:8px}.rf-detail h3{margin:12px 0 0}.rf-diff{background:#fcf1cb}.rf-schedule{flex-wrap:nowrap;padding:8px;border-bottom:1px solid #ddd}.rf-schedule>.text-link{width:20%;text-align:left}.rf-track{position:relative;height:32px;flex:1;background:#edf2ef;border-radius:5px}.rf-bar{position:absolute;top:3px;height:26px;min-width:20px;border:0;border-radius:5px;background:#35776c;color:white;display:flex;justify-content:space-between;align-items:center;touch-action:none;cursor:grab}.rf-bar span{cursor:ew-resize}.rf-metric{width:100%;background:none;border:0;padding:8px;text-align:left}.rf-metric b{width:130px}.rf-stack{display:flex;flex:1;height:10px;overflow:hidden;border-radius:5px}.rf-stack i{background:var(--lane)}.rf-graph{overflow:auto;max-height:480px}.rf-graph>div{position:relative}.rf-graph svg{position:absolute;inset:0;stroke:#89a89c;fill:none}.rf-graph button{position:absolute;width:146px;height:30px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:white}.rf-detail table{font-size:.8rem}#task-dialog{max-height:94dvh;overflow:auto}button:focus-visible,input:focus-visible{outline:3px solid #24847a;outline-offset:2px}@media print{.sidebar,.topbar,.mobile-nav,.rf-tools,.agent-feature{display:none!important}.app-area{margin:0!important}}@media(max-width:700px){.rf-presence{max-width:22vw}.rf-board{grid-template-columns:repeat(4,75vw)}#task-dialog{width:100%;max-width:100%;margin:auto 0 0;max-height:95dvh}}\n";
boardStyles.textContent+=' .rf-skeleton{height:1rem;background:#e2ebe7;margin:.8rem 0;border-radius:.3rem;width:90%}.rf-skeleton:nth-child(3){width:60%}.rf-presence{display:flex;align-items:center}.rf-detail button{min-height:28px}';
boardStyles.textContent+=`
#workspace-back{white-space:nowrap;margin-right:6px}.tb-panel{container-type:inline-size}.tb-toolbar,.tb-views,.tb-filters,.tb-group header,.tb-toggle{display:flex;align-items:center;gap:8px}.tb-toolbar{flex-wrap:wrap;justify-content:space-between;margin-bottom:14px}.tb-views{gap:2px;padding:3px;background:#eef2f4;border-radius:7px}.tb-views button,.tb-toggle,.tb-add{font:inherit;border:0;cursor:pointer;background:none;color:#294142}.tb-views button{padding:6px 12px;border-radius:5px;font-size:.85rem}.tb-views [aria-pressed=true]{background:#fff;color:#084f48;box-shadow:0 1px 4px #18372f20;font-weight:650}.tb-filters{flex-wrap:wrap}.tb-filters [aria-pressed=true]{background:#ddf2ed;color:#075349}
.tb-group{border:1px solid #d9e2e4;border-radius:8px;margin-bottom:10px}.tb-group header{padding:6px 12px;background:#f4f7f8;border-radius:8px}.tb-toggle{flex:1;text-align:left;padding:6px 0;font-weight:650}.tb-toggle small{color:#536866}.tb-toggle i{width:8px;height:8px;border-radius:50%;background:var(--dot,#82929f)}.tone-1{--dot:#3374b0}.tone-2{--dot:#bd6143}.tone-3{--dot:#24846e}.tb-add,.tb-empty{font-size:.8rem;color:#526664}.tb-empty{padding:0 12px}
.tb-row{padding:10px 12px;display:grid;grid-template-columns:18px minmax(0,1fr) minmax(70px,.32fr) 80px 120px 28px;gap:9px;align-items:center;border-top:1px solid #e6ebed}.tb-row .pill{justify-self:start}.tb-name{min-width:0;overflow-wrap:anywhere}.tb-name>button{text-align:left;font-weight:650;color:#203737}.tb-name small,.tb-name details,.tb-owner,.tb-date{display:block;font-size:.78rem;color:#516164}.tb-name .tb-blocker,.tb-date.late{color:#983f29}.tb-name details{margin-top:4px}.tb-group summary{cursor:pointer}.tb-group .lib-menu label{display:grid;padding:6px;font-size:.8rem}.tb-panel .lib-menu[open]{z-index:4}
@container(max-width:650px){.tb-row{grid-template-columns:16px minmax(0,1fr) auto 24px}.tb-owner,.tb-date{grid-column:2}.tb-row>.pill{grid-column:3;grid-row:1}.tb-row>.lib-menu{grid-column:4;grid-row:1}.tb-owner,.tb-date{font-size:.73rem}.tb-filters{order:3;width:100%}}
`;
document.head.append(boardStyles);
const presenceLabel=document.createElement('span');
presenceLabel.id='presence';presenceLabel.className='rf-presence';
$('sync-status').before(presenceLabel);
function readDelimited(text,delimiter) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n');
  const firstLine=clean.split('\n')[0].replace(/"(?:[^"]|"")*"/g,'');
  const delim=delimiter??(firstLine.includes('\t')?'\t':',');
  const rows = [];
  let row=[], field='', quoted=false;
  for (let i=0; i<clean.length; i++) {
    const c=clean[i];
    if (c==='"') {
      if (quoted && clean[i+1]==='"') { field+='"'; i++; }
      else quoted=!quoted;
    } else if (!quoted && c===delim) { row.push(field); field=''; }
    else if (!quoted && c==='\n') { row.push(field); rows.push(row); row=[]; field=''; }
    else field+=c;
  }
  if(quoted) throw Error('Close the quoted field before applying the data.');
  row.push(field); if(row.length>1||field||clean.endsWith('"'))rows.push(row);
  return rows;
}
function analysisRows(text){
  const rows=readDelimited(text).map(row=>row.map(s=>s.trim())).filter(row=>row.some(Boolean));
  const headers=rows.shift();
  if(!headers?.length || !rows.length) throw Error('Include column headings and at least one data row.');
  if(rows.some(r=>r.length!==headers.length)) throw Error('Check the number of fields in each row. Quote values containing commas.');
  if(rows.length>25000) throw Error('Use up to 25,000 rows per figure.');
  return {headers,rows};
}
const labDrafts = new Map();
const labPalette = ['#167478','#bb5934','#4f64a1','#8a577e','#688040','#93692d'];
const labModes = ['Fit a trend','Compare measured and predicted','Compare groups','Test an association','Describe a distribution','Explore coded texts'];
const labMethods = ['Linear','Quadratic','Cubic','Logarithmic','Exponential','Power'];
const labNum = s => String(s??'').trim()!=='' && Number.isFinite(Number(s)) ? Number(s) : NaN;
const labFmt = n => Number.isFinite(n)?String(+n.toPrecision(5)):'—';
const labMean = a => a.reduce((s,x)=>s+x,0)/a.length;
const labSum = a => a.reduce((s,x)=>s+x,0);
const labCsv = rows => rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n');
function labDefault(){
  return {sheetSummaryList:'[]',formulaCSV:'',csv:'Load (kN),Measured (mm),Predicted (mm)\n10,0.72,0.68\n20,1.46,1.38\n30,2.04,2.12\n40,2.93,2.81\n50,3.35,3.51\n60,4.28,4.21',name:'Load–displacement study',source:'Example dataset',sourceId:0,
    mode:labModes[0],method:'Linear',type:'Scatter',x:0,y:1,more:[],group:-1,word:-1,category:0,frequency:'Counts',title:'Load–displacement response',xlabel:'',ylabel:'',font:'Arial',size:11,width:170,height:105,xmin:'',xmax:'',ymin:'',ymax:'',xtick:'',ytick:'',logx:false,logy:false,grid:true,gray:false,fit:true,error:'95% CI',styles:{},types:{},units:{},caption:'',versionNote:'',groupA:'',groupB:''};
}
function analysisDraft(){
  const key=labScopeKey();
  if(!labDrafts.has(key)){
    const a=labDefault();labDrafts.set(key,a);
    try{const raw=localStorage.getItem('rf.analysis.draft.'+key);if(raw){const item=JSON.parse(raw);analysisRows(item.settings.csv);Object.assign(a,item.settings);labStatus.set(a,item.status);labHasLocal.add(a);}}catch{}
  }
  return labDrafts.get(key);
}
function labSummary(values){
  const a=values.slice().sort((x,y)=>x-y),mean=labMean(a);
  const q=p=>{const t=(a.length-1)*p,i=Math.floor(t);return a[i]+(t-i)*((a[i+1]??a[i])-a[i]);};
  const variance=a.length>1?labSum(a.map(v=>(v-mean)**2))/(a.length-1):NaN;
  return {n:a.length,mean,sd:Math.sqrt(variance),se:Math.sqrt(variance/a.length),median:q(.5),q1:q(.25),q3:q(.75),min:a[0],max:a.at(-1)};
}
// Student t probabilities via the regularized incomplete beta continued fraction.
function labLogGamma(z){
  const p=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.61502916214059,12.507343278686905,-.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];
  if(z<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-labLogGamma(1-z);
  z--;let x=.9999999999998099;p.forEach((v,i)=>x+=v/(z+i+1));const t=z+7.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x);
}
function labBeta(a,b,x){
  if(x<=0)return 0;if(x>=1)return 1;
  if(x>(a+1)/(a+b+2))return 1-labBeta(b,a,1-x);
  const safe=x=>Math.abs(x)<1e-30?1e-30:x;
  let c=1,d=1/safe(1-(a+b)*x/(a+1)),h=d;
  for(let m=1;m<=150;m++){
    let k=m*(b-m)*x/((a+2*m-1)*(a+2*m));d=1/safe(1+k*d);c=safe(1+k/c);h*=c*d;
    k=-(a+m)*(a+b+m)*x/((a+2*m)*(a+2*m+1));d=1/safe(1+k*d);c=safe(1+k/c);const delta=c*d;h*=delta;if(Math.abs(delta-1)<1e-13)break;
  }
  return Math.exp(labLogGamma(a+b)-labLogGamma(a)-labLogGamma(b)+a*Math.log(x)+b*Math.log1p(-x))*h/a;
}
function labTCrit(df){
  if(!(df>0))return NaN;
  let lo=0,hi=16;for(let i=0;i<40;i++){const t=(lo+hi)/2;if(labBeta(df/2,.5,df/(df+t*t))>.05)lo=t;else hi=t;}return (lo+hi)/2;
}
function labRank(a){
  const s=a.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v),out=[];
  for(let i=0;i<s.length;){let j=i+1;while(j<s.length&&s[j].v===s[i].v)j++;for(let k=i;k<j;k++)out[s[k].i]=(i+j+1)/2;i=j;}return out;
}
function labCorrelation(x,y){
  const mx=labMean(x),my=labMean(y),dx=x.map(v=>v-mx),dy=y.map(v=>v-my);
  const r=labSum(dx.map((v,i)=>v*dy[i]))/Math.sqrt(labSum(dx.map(v=>v*v))*labSum(dy.map(v=>v*v)));
  return Math.max(-1,Math.min(1,r));
}
function labRegression(points,method){
  const logX=['Logarithmic','Power'].includes(method), logY=['Exponential','Power'].includes(method);
  const p=points.filter(([x,y])=>(!logX||x>0)&&(!logY||y>0));
  const degree=method==='Cubic'?3:method==='Quadratic'?2:1, k=degree+1;
  if(p.length<k)throw Error(method+' requires at least '+k+' eligible pairs.');
  const x=p.map(v=>logX?Math.log(v[0]):v[0]),y=p.map(v=>logY?Math.log(v[1]):v[1]);
  const center=labMean(x),scale=Math.max(...x.map(v=>Math.abs(v-center)));
  if(!scale)throw Error('X must vary to estimate a trend.');
  const u=x.map(v=>(v-center)/scale), q=[],r=Array.from({length:k},()=>Array(k).fill(0));
  for(let j=0;j<k;j++){
    let col=u.map(v=>v**j);
    for(let i=0;i<j;i++){r[i][j]=labSum(col.map((v,n)=>v*q[i][n]));col=col.map((v,n)=>v-r[i][j]*q[i][n]);}
    r[j][j]=Math.sqrt(labSum(col.map(v=>v*v)));
    if(r[j][j]<1e-10*Math.sqrt(p.length))throw Error('Too few distinct X values for this model.');
    q[j]=col.map(v=>v/r[j][j]);
  }
  const back=b=>{const v=b.slice();for(let i=k-1;i>=0;i--){for(let j=i+1;j<k;j++)v[i]-=r[i][j]*v[j];v[i]/=r[i][i];}return v;};
  const c=back(q.map(col=>labSum(col.map((v,i)=>v*y[i]))));
  const linear=u=>c.reduceRight((s,v)=>s*u+v,0);
  const predict=x=>{const z=linear(((logX?Math.log(x):x)-center)/scale);return logY?Math.exp(z):z;};
  const residual=p.map(([x,y])=>[x,y-predict(x)]),sse=labSum(residual.map(t=>t[1]**2)),avg=labMean(p.map(v=>v[1])),sst=labSum(p.map(v=>(v[1]-avg)**2));
  const df=p.length-k,noise=labSum(y.map((v,i)=>(v-linear(u[i]))**2))/df,t=labTCrit(df);
  const inv=Array.from({length:k},(_,j)=>back(Array.from({length:k},(_,i)=>+(i===j))));
  const stats=[['Model',method],['Eligible pairs',p.length],['Domain exclusions',points.length-p.length],['R² (original Y)',labFmt(sst?1-sse/sst:NaN)],['RMSE',labFmt(Math.sqrt(sse/p.length))],['MAE',labFmt(labMean(residual.map(t=>Math.abs(t[1]))))]];
  // Convert coefficients and covariance from the centred basis to powers of x or ln(x).
  const choose=[[1],[1,1],[1,2,1],[1,3,3,1]];
  for(let i=0;i<k;i++){
    const weights=c.map((_,j)=>j<i?0:choose[j][i]*(-center)**(j-i)/scale**j);
    const estimate=labSum(c.map((v,j)=>v*weights[j]));
    const se=Math.sqrt(noise*labSum(inv.map(col=>labSum(col.map((v,j)=>v*weights[j]))**2)));
    const ci=Number.isFinite(t*se)?' ['+labFmt(estimate-t*se)+', '+labFmt(estimate+t*se)+']':'';
    stats.push([['Intercept','Slope','Quadratic coefficient','Cubic coefficient'][i],labFmt(estimate)+ci]);
  }
  const coefficients=c.map((_,i)=>labSum(c.map((v,j)=>j<i?0:v*choose[j][i]*(-center)**(j-i)/scale**j)));
  const predictor=logX?'ln(X)':'X';
  const equation=(logY?'ln(Y)':'Y')+' = '+labFmt(coefficients[0])+coefficients.slice(1).map((v,i)=>(v<0?' − ':' + ')+labFmt(Math.abs(v))+'·'+predictor+(['','²','³'][i]||'')).join('');
  return {p,predict,residual,stats,equation};
}
function labCompute(a,d){
  const info={highlights:[],used:new Set(),series:[],results:[],issues:[],message:'',categorical:false,labels:[],xname:d.headers[a.x],yname:d.headers[a.y]};
  const numeric=(row,c)=>{if(a.types[c]==='Text')return NaN;const s=String(row[c]??'').trim();return labNum(a.types[c]==='Number (grouped)'&&/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)?s.replaceAll(',',''):s);};
  const add=(key,rows)=>info.results.push(...rows.map(([metric,value])=>[key,metric,value]));
  const issue=(i,s)=>info.issues.push([i+2,s]);
  if(a.mode===labModes[5]){
    info.categorical=true;info.xname=d.headers[a.category];info.yname=a.frequency;
    const counts=new Map(),totals=new Map(),denoms=new Map(),invalid=new Set(),cats=new Set();
    d.rows.forEach((r,i)=>{
      const g=+a.group>=0?r[a.group]:'Corpus',c=r[a.category];
      if(!c||!g){issue(i,'Missing category or group');return;}
      if(!counts.has(g))counts.set(g,new Map());
      cats.add(c);const m=counts.get(g);m.set(c,(m.get(c)||0)+1);totals.set(g,(totals.get(g)||0)+1);
      if(a.frequency==='Per 10,000 words'){const w=numeric(r,a.word);if(!(w>0)||denoms.has(g)&&denoms.get(g)!==w){invalid.add(g);issue(i,'Invalid or inconsistent word total for this group');}denoms.set(g,w);}
    });
    d.rows.forEach((r,i)=>{const g=+a.group>=0?r[a.group]:'Corpus';if(!g||!r[a.category])return;
      if(invalid.has(g))issue(i,'Word rate unavailable for this text: check its repeated word total');else info.used.add(i);
    });
    info.labels=[...cats];for(const [g,m] of counts){
      const den=a.frequency==='Per 10,000 words'?denoms.get(g):totals.get(g);
      const points=[];
      info.labels.forEach((c,i)=>{const n=m.get(c)||0;const v=a.frequency==='Counts'?n:a.frequency==='Within-group %'?100*n/den:invalid.has(g)?NaN:10000*n/den;
        if(n&&Number.isFinite(v))info.highlights.push(c+' in '+g+' occurs '+n+' '+(n===1?'time':'times')+(a.frequency==='Per 10,000 words'?' in '+den.toLocaleString()+' words, or '+labFmt(v)+' per 10,000 words.':a.frequency==='Within-group %'?' among '+den+' coded occurrences ('+labFmt(v)+'%).':' among '+den+' coded occurrences.'));
        add(g,[[c,labFmt(v)+' · count '+n+' / '+den+(a.frequency==='Per 10,000 words'?' words':' coded rows')]]);if(Number.isFinite(v))points.push([i,v]);});
      info.series.push({key:g,points,kind:'bar'});
    }
    info.message='One row represents one coded occurrence. Percentages use all included codes within each group. For word rates, repeat the same full text word count on every row of that group.';
    return info;
  }
  const groups=new Map(),measurements=[...new Set([+a.y,...(a.mode===labModes[0]?a.more.map(Number):[])])];
  d.rows.forEach((r,i)=>{
    const x=numeric(r,a.x),g=+a.group>=0?r[a.group]:'';
    if(+a.group>=0&&!g){issue(i,'Missing group');return;}
    for(const j of measurements){
      const y=numeric(r,j),needsX=![labModes[2],labModes[4]].includes(a.mode);
      if(!Number.isFinite(y)||needsX&&!Number.isFinite(x)){issue(i,'Missing or nonnumeric '+(!Number.isFinite(y)?d.headers[j]:d.headers[a.x]));continue;}
      const key=g?(measurements.length>1?g+' · '+d.headers[j]:g):d.headers[j];
      if(a.mode!==labModes[0])info.used.add(i);
      if(!groups.has(key))groups.set(key,[]);groups.get(key).push([x,y,i]);
    }
  });
  const summaries=new Map();
  if(a.mode===labModes[4]){
    const all=[...groups.values()].flat().map(p=>p[1]);if(!all.length)return info;
    const min=Math.min(...all),max=Math.max(...all),bins=Math.min(40,Math.ceil(Math.sqrt(all.length))),step=(max-min||1)/bins;
    info.xname=d.headers[a.y];info.yname='Frequency';info.categorical=true;
    info.labels=Array.from({length:bins},(_,i)=>labFmt(min+i*step)+'–'+labFmt(min+(i+1)*step));
    for(const [key,p] of groups){const v=p.map(r=>r[1]),s=labSummary(v),counts=Array(bins).fill(0);v.forEach(z=>counts[Math.min(bins-1,Math.floor((z-min)/step))]++);
      info.highlights.push(key+' · median = '+labFmt(s.median)+' · interquartile range '+labFmt(s.q1)+' to '+labFmt(s.q3)+' · n = '+s.n);info.series.push({key,kind:'bar',points:counts.map((n,i)=>[i,n])});add(key,[['N',s.n],['Mean',s.mean],['Sample SD',s.sd],['Median',s.median],['Q1',s.q1],['Q3',s.q3],['Minimum',s.min],['Maximum',s.max]].map(([k,v])=>[k,labFmt(v)]));}
    return info;
  }
  for(const [key,p] of groups){
    if(a.mode===labModes[2]){
      const s=labSummary(p.map(t=>t[1])),err=a.error==='SD'?s.sd:a.error==='SE'?s.se:labTCrit(s.n-1)*s.se;
      info.highlights.push(key+' · mean = '+labFmt(s.mean)+' across '+s.n+' observations.');summaries.set(key,s);info.categorical=true;info.xname=+a.group>=0?d.headers[a.group]:'Group';
      info.series.push({key,kind:'mean',points:[[info.labels.length,s.mean]],error:err});info.labels.push(key);
      add(key,[['N',s.n],['Mean',labFmt(s.mean)],[a.error,labFmt(err)]]);continue;
    }
    if(a.mode===labModes[1]){
      const delta=p.map(([measured,pred])=>pred-measured);
      info.highlights.push(key+' · '+p.length+' matched observations · RMSE = '+labFmt(Math.sqrt(labMean(delta.map(v=>v*v))))+' · MAE = '+labFmt(labMean(delta.map(Math.abs))));
      add(key,[['Matched rows',p.length],['RMSE',labFmt(Math.sqrt(labMean(delta.map(v=>v*v))))],['MAE',labFmt(labMean(delta.map(Math.abs)))],['Mean bias (prediction − measurement)',labFmt(labMean(delta))]]);
      info.series.push({key,points:p,kind:'Scatter',identity:true});info.message='Each row must contain a matched measurement (X) and prediction (Y). The dashed diagonal marks exact agreement.';continue;
    }
    if(a.mode===labModes[3]){
      const x=p.map(t=>t[0]),y=p.map(t=>t[1]),r=labCorrelation(x,y),z=Math.atanh(r),delta=1.96/Math.sqrt(p.length-3);
      info.highlights.push(key+' · Pearson r = '+labFmt(r)+' across '+p.length+' complete pairs.');
      add(key,[['Complete pairs',p.length],['Pearson r',labFmt(r)],['Pearson 95% CI (Fisher z)',p.length>3?labFmt(Math.tanh(z-delta))+' to '+labFmt(Math.tanh(z+delta)):'—'],['Spearman ρ (average ranks)',labFmt(labCorrelation(labRank(x),labRank(y)))]]);
      info.series.push({key,points:p,kind:'Scatter'});info.message='Pearson measures linear association. Spearman measures monotonic association. The Pearson interval assumes independent pairs and approximate bivariate normality.';continue;
    }
    const series={key,points:p,kind:a.type};info.series.push(series);
    try{
      const model=labRegression(p,a.method);add(key,model.stats);const report=Object.fromEntries(model.stats);info.highlights.push(key+' · '+model.equation+' · n = '+model.p.length+' · R² = '+report['R² (original Y)']+' · RMSE = '+report.RMSE);
      model.p.forEach(t=>info.used.add(t[2]));const eligible=new Set(model.p);p.forEach(t=>{if(!eligible.has(t))issue(t[2],'Outside '+a.method+' model domain');});
      if(a.type==='Residuals'){series.points=model.residual;info.yname='Residual (observed − fitted)';}
      else if(a.fit){const xs=model.p.map(t=>t[0]),lo=Math.min(...xs),hi=Math.max(...xs);series.curve=Array.from({length:101},(_,i)=>{const x=lo+(hi-lo)*i/100;return [x,model.predict(x)];});}
    }catch(e){p.forEach(t=>issue(t[2],key+': '+e.message));add(key,[['Model unavailable',e.message]]);if(a.type==='Residuals')series.points=[];}
    info.message='Coefficients include pointwise 95% t intervals when residual degrees of freedom permit. Inference assumes independent errors with constant variance and approximate normality on the fitted scale. '+({Exponential:'Model: ln(Y) = b₀ + b₁X; Y must be positive.',Power:'Model: ln(Y) = b₀ + b₁ln(X); both variables must be positive.',Logarithmic:'Model: Y = b₀ + b₁ln(X); X must be positive.'}[a.method]||'Polynomial terms use the original X units.');
  }
  if(a.mode===labModes[2]){
    const keys=[...summaries.keys()],g1=keys.includes(a.groupA)?a.groupA:keys[0],g2=keys.includes(a.groupB)?a.groupB:keys[1],s=summaries.get(g1),t=summaries.get(g2);
    info.groupKeys=keys;info.message='Error bars show '+a.error+'. Welch’s comparison assumes independent observations in two groups. The difference is first group minus second group.';
    if(s&&t&&g1!==g2&&s.n>1&&t.n>1){const v=s.se**2,w=t.se**2,df=(v+w)**2/(v*v/(s.n-1)+w*w/(t.n-1)),se=Math.sqrt(v+w),diff=s.mean-t.mean,T=diff/se,margin=labTCrit(df)*se;
      add(g1+' − '+g2,[['Mean difference',labFmt(diff)],['95% Welch CI',labFmt(diff-margin)+' to '+labFmt(diff+margin)],['Welch t',labFmt(T)],['Degrees of freedom',labFmt(df)],['Two-sided p',labFmt(labBeta(df/2,.5,df/(df+T*T)))]]);}
  }
  return info;
}
function labStyle(a,key,i){
  const s=a.styles[key]||{};
  return {geometry:s.geometry||'Use chart setting',label:s.label||key,color:a.gray?['#202020','#656565','#444444','#888888'][i%4]:/^#[0-9a-f]{6}$/i.test(s.color)?s.color:labPalette[i%labPalette.length],dash:s.dash||['Solid','Dashed','Dotted'][i%3],marker:s.marker||['Circle','Square','Triangle','Diamond'][i%4],weight:Math.max(.4,Math.min(6,Number(s.weight)||1.6))};
}
function labFigure(a,m){
  const W=Math.round(a.width*96/25.4),H=Math.round(a.height*96/25.4),fs=+a.size*96/72;
  const cat=m.categorical, logX=!cat&&a.logx,logY=a.logy, ncat=Math.min(30,m.labels.length);
  const visible=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&(!logX||x>0)&&(!logY||y>0)&&(!cat||x<ncat);
  const all=m.series.flatMap(s=>[...s.points,...(s.curve||[]),...(Number.isFinite(s.error)?s.points.flatMap(([x,y])=>[[x,y-s.error],[x,y+s.error]]):[])]).filter(([x,y])=>visible(x,y));
  if(!all.length)throw Error('No plottable observations. Check the column choices and axis scales.');
  let xl=Infinity,xh=-Infinity,yl=Infinity,yh=-Infinity;
  for(const [x,y] of all){xl=Math.min(xl,x);xh=Math.max(xh,x);yl=Math.min(yl,y);yh=Math.max(yh,y);}
  if(cat){xl=-.5;xh=ncat-.5;if(!logY){yl=Math.min(yl,0);yh=Math.max(yh,0);}}
  const bounds=(lo,hi,vmin,vmax,log,categorical=false)=>{
    const tr=log?Math.log10:x=>x, un=log?x=>10**x:x=>x;
    let l=tr(lo),h=tr(hi),pad=(h-l)*.055||.5;
    if(!categorical){l-=pad;h+=pad;}
    if(vmin!=='')l=tr(+vmin);if(vmax!=='')h=tr(+vmax);
    if(!Number.isFinite(l+h)||h<=l)throw Error('Axis limits must increase. Logarithmic limits must be positive.');
    return [l,h,un,tr];
  };
  const [x0,x1,ux,tx]=bounds(xl,xh,cat?'':a.xmin,cat?'':a.xmax,logX,cat);
  const [y0,y1,uy,ty]=bounds(yl,yh,a.ymin,a.ymax,logY);
  const left=fs*5.1,right=W-fs*1.3,top=fs*3.7,bottom=H-fs*(cat?7.3:4.8)-Math.ceil(m.series.length/3)*fs*1.5;
  if(right-left<65||bottom-top<45)throw Error('Increase figure dimensions or reduce the font size for this legend.');
  const X=x=>left+(tx(x)-x0)/(x1-x0)*(right-left),Y=y=>bottom-(ty(y)-y0)/(y1-y0)*(bottom-top);
  const line=(x,y,x2,y2,attrs)=>'<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" '+attrs+'/>';
  const txt=(x,y,s,attrs='')=>'<text x="'+x+'" y="'+y+'" '+attrs+'>'+esc(s)+'</text>';
  const mark=(x,y,style)=>{
    const r=fs*.25,c='fill="'+style.color+'"';
    if(style.marker==='None')return '';
    if(style.marker==='Square')return '<rect x="'+(x-r)+'" y="'+(y-r)+'" width="'+2*r+'" height="'+2*r+'" '+c+'/>';
    if(style.marker==='Circle')return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" '+c+'/>';
    const p=style.marker==='Triangle'?[[0,-r],[r,r],[-r,r]]:[[0,-r],[r,0],[0,r],[-r,0]];
    return '<polygon points="'+p.map(([u,v])=>[x+u,y+v].join(',')).join(' ')+'" '+c+'/>';
  };
  const ticks=(l,h,step,un)=>{
    if(step==='')return Array.from({length:6},(_,i)=>un(l+(h-l)*i/5));
    const s=+step,start=Math.ceil(l/s)*s;if(!(s>0)||((h-start)/s)>100)throw Error('Choose a positive tick interval producing at most 100 ticks.');
    return Array.from({length:Math.max(0,Math.floor((h-start)/s+1e-9)+1)},(_,i)=>un(start+i*s));
  };
  let content=txt(W/2,fs*1.85,a.title,'data-axis-edit="title" text-anchor="middle" font-weight="bold" font-size="'+fs*1.25+'"');
  for(const y of ticks(y0,y1,a.ytick,uy)){const py=Y(y);if(a.grid)content+=line(left,py,right,py,'stroke="#dce4e4"');content+=txt(left-6,py+fs*.32,labFmt(y),'text-anchor="end"');}
  for(const x of cat?Array.from({length:ncat},(_,i)=>i):ticks(x0,x1,a.xtick,ux)){
    const px=X(x),py=bottom+fs*1.2,label=cat?m.labels[x]:labFmt(x);
    content+=txt(px,py,cat&&label.length>14?label.slice(0,13)+'…':label,cat?'transform="rotate(-35 '+px+' '+py+')" text-anchor="end"':'text-anchor="middle"');
  }
  content+=line(left,bottom,right,bottom,'stroke="#485858"')+line(left,top,left,bottom,'stroke="#485858"');
  let ink='';const dash={Solid:'',Dashed:'7 4',Dotted:'2 3'};
  function path(points,stroke,pattern,w){let d='',start=true;for(const [x,y] of points){if(!visible(x,y)){start=true;continue;}d+=(start?'M':'L')+X(x).toFixed(2)+' '+Y(y).toFixed(2)+' ';start=false;}return '<path d="'+d+'" fill="none" stroke="'+stroke+'" stroke-width="'+w+'" stroke-dasharray="'+pattern+'"/>';}
  m.series.forEach((s,i)=>{
    const st=labStyle(a,s.key,i),pts=s.points.filter(([x,y])=>visible(x,y));
    if((['Line only','Line and markers'].includes(st.geometry)||(st.geometry==='Use chart setting'&&s.kind==='Line'))&&!cat)ink+=path(s.points,st.color,dash[st.dash],st.weight);
    if(s.identity)ink+=path([[ux(x0),ux(x0)],[ux(x1),ux(x1)]],'#777','5 4',1);
    if(s.curve)ink+=path(s.curve,st.color,dash[st.dash]||'7 4',st.weight);
    for(const [x,y] of pts){const px=X(x),py=Y(y);
      if(s.kind==='bar'){const width=(right-left)/ncat*.8/m.series.length,base=logY?bottom:Y(0);ink+='<rect x="'+(px-width*m.series.length/2+i*width)+'" y="'+Math.min(py,base)+'" width="'+width+'" height="'+Math.abs(base-py)+'" fill="'+st.color+'"/>';}
      else {if(st.geometry!=='Line only'||cat)ink+=mark(px,py,st);if(s.kind==='mean'&&Number.isFinite(s.error)&&(!logY||y-s.error>0)){const y1=Y(y-s.error),y2=Y(y+s.error),attr='stroke="'+st.color+'"';ink+=line(px,y1,px,y2,attr)+line(px-4,y1,px+4,y1,attr)+line(px-4,y2,px+4,y2,attr);}}
    }
    const lx=left+(i%3)*(right-left)/3,ly=H-fs*(.8+1.5*(Math.ceil(m.series.length/3)-1-Math.floor(i/3)));
    content+=line(lx,ly-3,lx+18,ly-3,'stroke="'+st.color+'" stroke-width="'+st.weight+'" stroke-dasharray="'+dash[st.dash]+'"')+mark(lx+9,ly-3,st)+txt(lx+22,ly,st.label,'data-legend-edit="'+esc(s.key)+'"');
  });
  const axis=(s,col)=>s+(a.units[col]?' ('+a.units[col]+')':'');
  content+=txt((left+right)/2,bottom+fs*(cat?5.9:3.2),a.xlabel||axis(m.xname||'',a.mode===labModes[4]?a.y:a.x),'data-axis-edit="xlabel" text-anchor="middle"')+
    txt(0,0,a.ylabel||(cat&&a.mode!==labModes[2]?m.yname:axis(m.yname||'',a.y)),'data-axis-edit="ylabel" transform="translate('+fs+' '+((top+bottom)/2)+') rotate(-90)" text-anchor="middle"');
  return '<svg id="analysis-svg" role="img" aria-label="'+esc(a.title)+'" xmlns="http://www.w3.org/2000/svg" width="'+a.width+'mm" height="'+a.height+'mm" viewBox="0 0 '+W+' '+H+'" font-family="'+esc(a.font)+'" font-size="'+fs+'" fill="#273738"><rect width="100%" height="100%" fill="white"/><defs><clipPath id="lab-clip"><rect x="'+left+'" y="'+top+'" width="'+(right-left)+'" height="'+(bottom-top)+'"/></clipPath></defs>'+content+'<g clip-path="url(#lab-clip)">'+ink+'</g></svg>';
}
function labOptions(items,current){
  return items.map(item=>{const [v,t]=Array.isArray(item)?item:[item,item];return '<option value="'+esc(v)+'" '+(String(current)===String(v)?'selected':'')+'>'+esc(t)+'</option>';}).join('');
}
function labTable(headers,rows){
  return '<div class="lab-scroll"><table class="task-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
const labSaved=f=>/\.analysis\.txt$/i.test(f.original_name);
const labSource=f=>/\.(csv|tsv|xlsx)$/i.test(f.original_name);
function labFileButton(f){return labSource(f)||labSaved(f)?'<button class="tiny-btn" data-lab-file="'+Number(f.id)+'">Open in Data analysis</button>':'';}
let labWorkbook=null;
const labStatus=new WeakMap(),labHasLocal=new WeakSet(),labTimers=new WeakMap();
const labScopeKey=()=>JSON.stringify([state.user.id,state.workspace?.id,...(projectSpace.project?[projectSpace.project,projectSpace.collection]:[]),...(state.page==='qualitative'?['coded-texts']:[])]);
const labLocalKey=()=> 'rf.analysis.draft.'+labScopeKey();
function labShowStatus(a,status){
  labStatus.set(a,status);
  if(state.user&&analysisDraft()===a&&$('lab-save-status'))$('lab-save-status').textContent=status;
}
function labPersist(a,status='Draft saved on this device',key=labLocalKey()){
  clearTimeout(labTimers.get(a));
  try{localStorage.setItem(key,JSON.stringify({settings:a,status}));labHasLocal.add(a);labShowStatus(a,status);}
  catch{labShowStatus(a,status.startsWith('Version saved')?status:'Unsaved changes · device storage unavailable');}
}
function labDirty(a){
  const key=labLocalKey();labShowStatus(a,'Unsaved changes');clearTimeout(labTimers.get(a));
  labTimers.set(a,setTimeout(()=>labPersist(a,'Draft saved on this device',key),350));
}
function labVersionOptions(){
  const groups=new Map(),labels=new Map();
  for(const f of state.data.files.filter(projectMaterials).filter(labSaved).slice().sort((a,b)=>Number(a.id)-Number(b.id))){
    const stem=f.original_name.replace(/\.analysis\.txt$/i,''),match=stem.match(/^(.*?) (\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z(?: -- (.*))?$/);
    const title=match?match[1]:stem,n=(groups.get(title)||0)+1;groups.set(title,n);
    const time=match?new Date(match[2]+'T'+match[3]+':'+match[4]+':'+match[5]+'Z'):new Date(f.created_at);
    labels.set(f.id,title+' · Version '+n+(isNaN(time)?'':' · '+time.toLocaleString(undefined,{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}))+(match?.[7]?' · '+match[7]:''));
  }
  return [...labels].reverse();
}
const labEntry = new WeakMap();
function labStart(a){
  const path=labEntry.get(a)||'home';
  const btn=(key,label)=>'<button class="button secondary" data-start="'+key+'">'+label+'</button>';
  const opts=(list,first)=>labOptions([['',first],...list.map(f=>[f.id,f.original_name])],'');
  let panel=labEntry.has(a)?btn('work','Return to current analysis'):'';
  if(path==='open')panel+='<section class="card panel"><h2>Open dataset</h2><div class="lab-fields"><label>From the research library<select class="field" id="lab-source">'+opts(state.data.files.filter(projectMaterials).filter(labSource),'Choose a dataset…')+'</select></label><label>Upload CSV, TSV or Excel<input type="file" id="lab-upload" accept=".csv,.tsv,.xlsx,.txt"></label></div><details><summary>Paste data</summary><textarea class="field" id="lab-csv" rows="6" aria-label="Delimited dataset">'+esc(a.pending||'')+'</textarea><button class="button solid" data-lab-action="apply">Use pasted data</button></details></section>';
  if(labHasLocal.has(a))panel+=btn('work','Continue device draft')+'<button class="tiny-btn danger" data-lab-action="delete-draft">Delete device draft</button>';
  if(path==='resume')panel+='<section class="card panel"><h2>Resume analysis</h2><label>Saved analyses<select class="field" id="lab-saved">'+labOptions([['','Choose a saved version…'],...labVersionOptions()],'')+'</select></label></section>';
  if(path==='resume'&&libWritable()&&labVersionOptions().length)panel+='<details><summary>Manage saved versions</summary>'+labVersionOptions().map(([id,label])=>'<p>'+esc(label)+' <button class="tiny-btn danger" data-delete-file="'+id+'">Delete version</button></p>').join('')+'</details>';
  if(path==='examples')panel+='<section class="card panel"><h2>Choose an example</h2><div class="rf-tools">'+btn('numeric','Numerical research')+'<button class="button secondary" data-lab-action="human">Humanities research</button></div></section>';
  return pageHeading('RESEARCH METHODS','Data analysis','Choose a dataset or continue an existing analysis.')+'<div id="analysis-lab"><section class="card panel"><div class="rf-tools">'+btn('open','Open dataset')+btn('resume','Resume analysis')+btn('examples','Try an example')+'</div></section>'+panel+'</div>';
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-start]');if(!b)return;
  const a=analysisDraft(),choice=b.dataset.start;
  if(choice==='numeric'){Object.assign(a,labDefault());labDirty(a);delete a.pending;labWorkbook=null;}
  labEntry.set(a,choice==='numeric'?'work':choice);render();
});
function analysisPage(){
  if(labEntry.get(analysisDraft())!=='work')return labStart(analysisDraft());
  const a=analysisDraft(),d=analysisRows(a.csv),cols=d.headers.map((h,i)=>[i,h||'Column '+(i+1)]);
  const select=(key,label,items)=>'<label>'+label+'<select class="field" data-lab="'+key+'">'+labOptions(items,a[key])+'</select></label>';
  const input=(key,label,type='text',limits='')=>'<label>'+label+'<input class="field" data-lab="'+key+'" type="'+type+'" '+limits+' value="'+esc(a[key])+'"></label>';
  const check=(key,label)=>'<label><input type="checkbox" data-lab="'+key+'" '+(a[key]?'checked':'')+'> '+label+'</label>';
  const button=(key,label)=>'<button type="button" class="tiny-btn" data-lab-action="'+key+'">'+label+'</button>';
  const files=state.data.files, saved=files.filter(labSaved),source=files.filter(labSource),write=state.workspace?.role!=='viewer',human=a.mode===labModes[5],trend=a.mode===labModes[0];
  const questions=['Fit a curve','Compare measurements with a model','Compare groups','Test an association','Describe a distribution','Compare themes across texts'];
  const guidance=[
    'Choose a predictor and a response, then select the curve to fit.',
    'Match the measured and predicted values on each row. For example, at the same load, enter 2.4 mm measured and 2.6 mm predicted.',
    'Choose a measurement and the column identifying the independent groups.',
    'Choose two variables measured on the same observation.',
    'Choose the numeric values whose distribution you want to see.',
    'Use one row per coded occurrence. For word-normalised rates, repeat each text’s full word total on every row for that text.'
  ][labModes.indexOf(a.mode)];
  const uniqueGroups=+a.group>=0?[...new Set(d.rows.map(r=>r[a.group]).filter(Boolean))]:[];
  return pageHeading('RESEARCH METHODS','Data analysis','Prepare a dataset, compare evidence, and save reproducible figures.')+
    '<div id="analysis-lab" class="lab-editor" data-pane="'+(labPanes.get(a)||'Figure')+'"><nav aria-label="Analysis panels" class="lab-tabs">'+['Data','Figure','Results'].map(v=>'<button class="tiny-btn" data-pane-choice="'+v+'">'+v+'</button>').join('')+'</nav><section class="card panel lab-data"><div class="lab-head"><h2>Analysis workspace</h2><span>'+esc(a.source)+' · '+d.rows.length+' rows</span></div><div class="lab-fields">'+input('name','Analysis name')+'<span id="lab-save-status" role="status">'+esc(labStatus.get(a)||'Unsaved changes')+'</span>'+input('versionNote','Version note (optional)')+
    '</div><div class="rf-tools"><button class="tiny-btn" data-start="open">Change dataset</button><button class="tiny-btn" data-start="resume">Open saved version</button>'+(write?button('save','Save version'):'')+button('duplicate','Duplicate analysis')+button('delete-draft','Delete device draft')+
    (a.sourceId?'<button class="tiny-btn" data-preview="'+Number(a.sourceId)+'">View source record</button>':'')+'</div>'+sheetEditor(a)+
    (labWorkbook?.owner===a?'<div class="lab-fields"><label>Excel sheet<select id="lab-sheet" class="field">'+labOptions(labWorkbook.sheets.map((s,i)=>[i,s.name]),labWorkbook.index)+'</select></label><label>Header row<input class="field" id="lab-header" type="number" min="1" value="'+labWorkbook.header+'"></label>'+button('sheet','Use sheet and header')+'</div>':'')+
    '</section><details class="card panel lab-quality"><summary>Data preview and quality checks</summary><div id="lab-quality"></div></details>'+
    '<section class="card panel lab-question"><h2>Research question</h2><div class="lab-fields">'+select('mode','What do you want to find out?',labModes.map((v,i)=>[v,questions[i]]))+
    (trend?select('method','Regression model',labMethods)+select('type','Display',['Scatter','Line','Residuals']):'')+
    (human?select('category','Theme',cols)+select('frequency','Frequency measure',['Counts','Within-group %','Per 10,000 words'])+(a.frequency==='Per 10,000 words'?select('word','Total words in each text',[[-1,'Select word totals'],...cols]):''):
    (![labModes[2],labModes[4]].includes(a.mode)?select('x',a.mode===labModes[1]?'Measured value':trend?'Predictor (X)':'First variable',cols):'')+select('y',a.mode===labModes[1]?'Predicted value':trend?'Response (Y)':a.mode===labModes[3]?'Second variable':'Measurement',cols))+
    select('group',human?'Text':'Group series by',[[-1,'All rows'],...cols])+
    (a.mode===labModes[2]?select('error','Error bars',['95% CI','SD','SE'])+(uniqueGroups.length>1?select('groupA','First group',[['','First available'],...uniqueGroups])+select('groupB','Second group',[['','Second available'],...uniqueGroups]):''):'')+'</div>'+
    '<p class="small-text">'+esc(guidance)+'</p>'+(trend?'<details><summary>Additional Y series</summary>'+cols.filter(([i])=>i!==+a.y).map(([i,h])=>'<label class="lab-inline"><input type="checkbox" data-lab-more="'+i+'" '+(a.more.includes(i)?'checked':'')+'> '+esc(h)+'</label>').join('')+'</details>':'')+'</section>'+
    '<section class="card panel lab-chart"><h2>Figure</h2><div id="lab-plot"></div><div id="lab-coverage" class="small-text"></div><div class="rf-tools"><details class="lab-export"><summary class="tiny-btn">Export figure</summary><p id="lab-export-spec"></p><div class="rf-tools">'+button('svg','Editable SVG')+button('png300','PNG · 300 DPI')+button('png600','PNG · 600 DPI')+button('pdf','Print / PDF')+'</div></details>'+(write?'<button class="tiny-btn" data-note-preview>Add to notebook</button>':'')+'</div><p id="lab-method" class="small-text"></p></section>'+
    '<details class="card panel lab-settings"><summary>Publication settings and series styles</summary><div class="lab-fields">'+input('title','Figure title')+input('xlabel','X axis label')+input('ylabel','Y axis label')+select('font','Typeface',['Arial','Georgia','Verdana'])+input('size','Font (pt)','number','min="6" max="24"')+input('width','Width (mm)','number','min="60" max="400"')+input('height','Height (mm)','number','min="50" max="400"')+
    ['xmin','xmax','ymin','ymax','xtick','ytick'].map((k,i)=>input(k,['X minimum','X maximum','Y minimum','Y maximum','X tick interval','Y tick interval'][i],'number','step="any" placeholder="Automatic"')).join('')+check('logx','Log X')+check('logy','Log Y')+check('gray','Grayscale')+check('grid','Gridlines')+(trend?check('fit','Show fitted curves'):'')+'</div><p class="small-text">Log tick intervals are in powers of ten. Category axes use the dataset order.</p><div id="lab-styles"></div></details>'+
    '<section class="card panel lab-output"><div class="lab-head"><h2>Results</h2>'+button('results','Download results CSV')+'</div><div id="lab-headline" aria-live="polite"></div><details><summary>Detailed results and coefficients</summary><div id="lab-results"></div></details></section>'+
    '<dialog class="dialog" id="lab-note-preview" aria-labelledby="lab-preview-heading"><div class="dialog-inner"><h2 id="lab-preview-heading">Preview notebook entry</h2><div id="lab-preview-figure"></div>'+input('caption','Figure caption')+'<h3>Results</h3><div id="lab-preview-results"></div><div class="rf-tools"><button class="tiny-btn" data-preview-close>Cancel</button>'+button('notebook','Save to notebook')+'</div></div></dialog></div>';
}
function labQuality(a,d,m){
  const found=new Set();let dup=0;for(const r of d.rows){const k=JSON.stringify(r);if(found.has(k))dup++;found.add(k);}
  const types=['Auto','Numeric','Number (grouped)','Text'];
  return '<p>'+dup+' repeated rows (retained)'+(a.mode===labModes[5]?' · Identical text–theme entries may represent separate coded occurrences.':'')+' · '+new Set(m.issues.map(i=>i[0])).size+' rows flagged for the selected analysis.</p><div class="lab-scroll"><table class="task-table"><tr><th>Column</th><th>Detected</th><th>Blank</th><th>Interpret as</th><th>Unit</th></tr>'+d.headers.map((h,i)=>{
    const filled=d.rows.map(r=>r[i]).filter(Boolean),n=filled.filter(s=>Number.isFinite(labNum(s))).length;
    return '<tr><td>'+esc(h)+'</td><td>'+(n===0?'Text':n===filled.length?'Numeric':'Mixed')+'</td><td>'+(d.rows.length-filled.length)+'</td><td><select data-lab-type="'+i+'" aria-label="Type for '+esc(h)+'">'+labOptions(types,a.types[i]||'Auto')+'</select></td><td><input data-lab-unit="'+i+'" aria-label="Units for '+esc(h)+'" value="'+esc(a.units[i]||'')+'"></td></tr>';}).join('')+'</table></div><h3>First '+Math.min(20,d.rows.length)+' rows</h3>'+labTable(d.headers,d.rows.slice(0,20))+(m.issues.length?'<h3 tabindex="-1" id="lab-flagged">Flagged rows</h3>'+labTable(['Spreadsheet row','Reason',...d.headers],m.issues.slice(0,100).map(([n,why])=>[n,why,...d.rows[n-2]]))+(m.issues.length>100?'<button class="tiny-btn" data-lab-action="issues">Download all flagged rows</button>':''):'');
}
function drawAnalysis(){
  if(!$('lab-plot'))return;
  const a=analysisDraft(),d=analysisRows(a.csv),m=labCompute(a,d);
  try{$('lab-plot').innerHTML=labFigure(a,m);}catch(e){$('lab-plot').textContent=e.message;}
  labChoosePane(labPanes.get(a)||'Figure');
  $('lab-plot').querySelectorAll('[data-axis-edit],[data-legend-edit]').forEach(t=>{t.setAttribute('tabindex','0');t.setAttribute('role','button');t.setAttribute('aria-label','Edit '+(t.dataset.axisEdit||'legend')+' · '+t.textContent);});
  $('lab-export-spec').textContent=a.width+' × '+a.height+' mm · '+a.font+' '+a.size+' pt · 300 DPI: '+Math.round(a.width*300/25.4)+' × '+Math.round(a.height*300/25.4)+' pixels · 600 DPI: '+Math.round(a.width*600/25.4)+' × '+Math.round(a.height*600/25.4)+' pixels';
  $('lab-method').textContent=m.message+(m.labels.length>30?' Figure displays the first 30 categories. All categories are in the results export.':'')+(a.logx||a.logy?' Log axes display positive values only.':'');
  $('lab-headline').innerHTML=m.highlights.length?'<p><strong>'+esc(m.highlights[0])+'</strong></p>'+(m.highlights.length>1?'<details><summary>More results</summary>'+m.highlights.slice(1,30).map(v=>'<p>'+esc(v)+'</p>').join('')+'</details>':''):'<p>See the detailed results and row checks for this selection.</p>';
  $('lab-results').innerHTML=labTable(['Series / group','Measure','Result'],m.results.slice(0,250))+(m.results.length>250?'<p>First 250 entries shown. Download the full table above.</p>':'');
  const excluded=d.rows.length-m.used.size;
  const warnings=new Set(m.issues.map(r=>r[0]));
  $('lab-coverage').innerHTML=m.used.size+' of '+d.rows.length+' rows used in '+(a.mode===labModes[0]?'fitted models':'the analysis')+' · '+excluded+' fully excluded'+(warnings.size?' · <button class="text-link" data-review-rows>Review '+warnings.size+' flagged '+(warnings.size===1?'row':'rows')+'</button>':'');
  $('lab-quality').innerHTML=labQuality(a,d,m);
  $('lab-styles').innerHTML=m.series.slice(0,60).map((s,i)=>{const st=labStyle(a,s.key,i),attr=' data-series="'+esc(s.key)+'" ';return '<fieldset><legend>'+esc(s.key)+'</legend><div class="lab-fields"><label>Legend label<input class="field"'+attr+'data-style="label" value="'+esc(st.label)+'"></label><label>Colour<input type="color"'+attr+'data-style="color" value="'+st.color+'"></label><label>Series display<select'+attr+'data-style="geometry">'+labOptions(['Use chart setting','Markers only','Line only','Line and markers'],st.geometry)+'</select></label><label>Stroke<select'+attr+'data-style="dash">'+labOptions(['Solid','Dashed','Dotted'],st.dash)+'</select></label><label>Marker<select'+attr+'data-style="marker">'+labOptions(['Circle','Square','Triangle','Diamond','None'],st.marker)+'</select></label><label>Line width<input type="number" min=".4" max="6" step=".2"'+attr+'data-style="weight" value="'+st.weight+'"></label></div></fieldset>';}).join('');
}
async function labReadExcel(file){
  const buf=await file.arrayBuffer(),v=new DataView(buf),bytes=new Uint8Array(buf),decode=new TextDecoder();
  let end=buf.byteLength-22;while(end>=Math.max(0,buf.byteLength-65557)&&v.getUint32(end,true)!==0x06054b50)end--;
  if(end<0||v.getUint32(end,true)!==0x06054b50)throw Error('Choose a valid .xlsx workbook.');
  let ptr=v.getUint32(end+16,true);const entries=new Map();
  for(let i=0;i<v.getUint16(end+10,true);i++){
    if(v.getUint32(ptr,true)!==0x02014b50)throw Error('Invalid workbook directory.');
    const n=v.getUint16(ptr+28,true),name=decode.decode(bytes.subarray(ptr+46,ptr+46+n));
    entries.set(name,[v.getUint32(ptr+42,true),v.getUint32(ptr+20,true),v.getUint32(ptr+24,true),v.getUint16(ptr+10,true)]);
    ptr+=46+n+v.getUint16(ptr+30,true)+v.getUint16(ptr+32,true);
  }
  async function xml(name){
    const e=entries.get(name);if(!e)throw Error('Workbook entry unavailable: '+name);
    const [offset,len,size,method]=e;if(size>16e6||![0,8].includes(method))throw Error('Workbook sheet is too large or uses unsupported compression.');
    const start=offset+30+v.getUint16(offset+26,true)+v.getUint16(offset+28,true);
    let stream=new Blob([bytes.subarray(start,start+len)]).stream();if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const reader=stream.getReader(),parts=[];let count=0;
    for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;if(count>16e6){await reader.cancel();throw Error('Workbook XML exceeds 16 MB.');}parts.push(value);}
    const doc=new DOMParser().parseFromString(await new Blob(parts).text(),'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('Invalid workbook XML.');return doc;
  }
  const tags=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
  const workbook=await xml('xl/workbook.xml'),rels=tags(await xml('xl/_rels/workbook.xml.rels'),'Relationship');
  const sheets=tags(workbook,'sheet').map(s=>{const id=s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'),r=rels.find(r=>r.getAttribute('Id')===id),target=r?.getAttribute('Target')||'';
    return {name:s.getAttribute('name'),path:target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'')};}).filter(s=>entries.has(s.path));
  if(!sheets.length)throw Error('No worksheets found.');
  const strings=entries.has('xl/sharedStrings.xml')?tags(await xml('xl/sharedStrings.xml'),'si').map(si=>tags(si,'t').map(n=>n.textContent).join('')):[];
  return {sheets,async read(i,header){
    const rows=tags(await xml(sheets[i].path),'row'),data=[];let columns=0;
    if(!Number.isInteger(header)||header<1||!rows.some(r=>Number(r.getAttribute('r'))===header))throw Error('Select a populated header row.');
    for(const row of rows){if(+row.getAttribute('r')<header)continue;const arr=[];
      for(const c of tags(row,'c')){const letters=(c.getAttribute('r')||'').match(/^[A-Z]+/)?.[0]||'A';let index=0;for(const l of letters)index=index*26+l.charCodeAt(0)-64;
        if(index>512)throw Error('Select a sheet with at most 512 columns.');
        const type=c.getAttribute('t'),raw=tags(c,'v')[0]?.textContent??'';arr[index-1]=type==='s'?strings[+raw]??'':type==='inlineStr'?tags(c,'t').map(n=>n.textContent).join(''):raw;
      }if(arr.some(v=>String(v).trim())){columns=Math.max(columns,arr.length);data.push(arr);}
    }
    if(data.length*columns>1e6)throw Error('Choose a smaller worksheet.');
    return labCsv(data.map(r=>Array.from({length:columns},(_,i)=>r[i]??'')));
  }};
}
const sheetViews=new WeakMap();
const sheetPageRows=40,sheetPageCols=12;
function sheetLetter(index){
  let name='';
  for(let n=index+1;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;
  return name;
}
const sheetOps=[
  ['+','Add'],['-','Subtract'],['*','Multiply'],['/','Divide'],['^','Power'],
  ['SUM','Sum'],['AVERAGE','Average'],['MIN','Minimum'],['MAX','Maximum'],['COUNT','Count'],['STDEV.S','Sample standard deviation']
];
const sheetUnary={SQRT:['Square root',Math.sqrt],ABS:['Absolute value',Math.abs],LN:['Natural logarithm',Math.log],LOG10:['Base-10 logarithm',Math.log10],EXP:['Exponential',Math.exp],SIN:['Sine (radians)',Math.sin],COS:['Cosine (radians)',Math.cos]};
const sheetExtra=[['MEDIAN','Median'],['VAR.S','Sample variance'],['RMS','Root mean square']];
const sheetPairs=[['RMSE','Root mean square error'],['MAE','Mean absolute error'],['CORREL','Pearson correlation'],['SLOPE','Regression slope (Y on X)']];
const rowOp=op=>op.length===1||Object.hasOwn(sheetUnary,op);
const pairOp=op=>op.length===1||sheetPairs.some(([k])=>k===op);
function sheetStatistic(op,nums){
  if(op==='COUNT')return nums.length;
  const sum=nums.reduce((a,b)=>a+b,0);
  if(op==='SUM')return sum;
  if(!nums.length)throw Error('No numeric observations');
  if(op==='AVERAGE')return sum/nums.length;
  if(op==='MIN')return nums.reduce((a,b)=>Math.min(a,b));
  if(op==='MAX')return nums.reduce((a,b)=>Math.max(a,b));
  if(op==='MEDIAN'){const sorted=nums.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;}
  if(op==='RMS')return Math.sqrt(nums.reduce((a,n)=>a+n*n,0)/nums.length);
  if(nums.length<2)throw Error('At least two numeric observations required');
  const mean=sum/nums.length,variance=nums.reduce((a,n)=>a+(n-mean)**2,0)/(nums.length-1);
  return op==='VAR.S'?variance:Math.sqrt(variance);
}
function sheetSummaryValue(spec,rows){
  const paired=pairOp(spec.op),xs=[],ys=[];
  for(const row of rows.slice(1)){
    const x=labNum(row[spec.left]),y=labNum(row[spec.right]);
    if(Number.isFinite(x)&&(!paired||Number.isFinite(y))){xs.push(x);if(paired)ys.push(y);}
  }
  if(!paired)return sheetStatistic(spec.op,xs);
  if(!xs.length)throw Error('No matched numeric observations');
  if(spec.op==='MAE')return xs.reduce((s,x,i)=>s+Math.abs(ys[i]-x),0)/xs.length;
  if(spec.op==='RMSE')return Math.sqrt(xs.reduce((s,x,i)=>s+(ys[i]-x)**2,0)/xs.length);
  const mx=labMean(xs),my=labMean(ys);let xx=0,yy=0,xy=0;
  xs.forEach((x,i)=>{const dx=x-mx,dy=ys[i]-my;xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;});
  if(!xx||(spec.op==='CORREL'&&!yy))throw Error('Requires variation in the selected columns');
  return spec.op==='SLOPE'?xy/xx:xy/Math.sqrt(xx*yy);
}
function sheetSummaries(a){
  try{const list=JSON.parse(a.sheetSummaryList||'[]');return Array.isArray(list)?list:[];}catch{return [];}
}
function sheetFooter(a,span){
  const list=sheetSummaries(a);if(!list.length)return '';
  const rows=readDelimited(a.csv);
  return '<tfoot>'+list.map((spec,i)=>{
    let value;try{const n=sheetSummaryValue(spec,rows);value=Number.isFinite(n)?labFmt(n):'Outside numeric range';}catch(e){value=e.message;}
    return '<tr><th scope="row">Σ</th><td colspan="'+span+'"><strong>'+esc(spec.name)+'</strong> <output>'+esc(value)+'</output> <small>'+esc([rows[0][spec.left],...(pairOp(spec.op)?[rows[0][spec.right]]:[])].join(' · '))+'</small> <button type="button" data-sheet-remove="'+i+'" aria-label="Remove '+esc(spec.name)+' summary">×</button></td></tr>';
  }).join('')+'</tfoot>';
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-sheet-remove]');if(!button)return;
  const a=analysisDraft(),list=sheetSummaries(a);list.splice(Number(button.dataset.sheetRemove),1);a.sheetSummaryList=JSON.stringify(list);labDirty(a);render();
});
function sheetAddress(ref){
  const match=/^([A-Z]+)([1-9]\d*)$/i.exec(ref);
  if(!match)throw Error('Invalid cell address '+ref);
  const c=[...match[1].toUpperCase()].reduce((v,x)=>v*26+x.charCodeAt(0)-64,0)-1;
  return [+match[2]-1,c];
}
function sheetCalculate(cells){
  const cache=new Map(),active=new Set();
  let work=0;
  function value(r,c){
    if(!cells[r]||c<0||c>=cells[r].length)throw Error('Reference outside the sheet');
    const raw=cells[r][c];
    if(!r||!raw.trimStart().startsWith('='))return raw;
    const addr=sheetLetter(c)+(r+1);
    if(cache.has(addr))return cache.get(addr);
    if(active.has(addr))throw Error('Circular reference to '+addr);
    active.add(addr);
    try{
      const result=formula(raw.trimStart().slice(1));
      if(!Number.isFinite(result))throw Error('Result is not a finite number');
      cache.set(addr,result);return result;
    }catch(error){
      if(!error.sheetAddress){error.message=addr+' — '+error.message;error.sheetAddress=addr;}
      throw error;
    }finally{active.delete(addr);}
  }
  function numeric(v){
    if(!Number.isFinite(Number(v)))throw Error('Expected a numeric cell');
    return Number(v);
  }
  function formula(text){
    const scan=/\s*(\d*\.?\d+(?:[eE][+-]?\d+)?|[A-Za-z]+(?:\.[A-Za-z]+)?\d*|[+*/^(),:\-])/y;
    let at=0,t='';
    function next(){
      if(++work>5000000)throw Error('Calculation is too large');
      while(at<text.length&&/\s/.test(text[at]))at++;
      if(at===text.length){t='';return;}
      scan.lastIndex=at;const m=scan.exec(text);if(!m)throw Error('Unexpected symbol near '+text.slice(at,at+10));
      at=scan.lastIndex;t=m[1].toUpperCase();
    }
    function take(token){if(t!==token)return false;next();return true;}
    function need(token){if(!take(token))throw Error('Expected '+token);}
    function expr(){
      let v=term();while(t==='+'||t==='-'){const op=t;next();const n=term();v=op==='+'?v+n:v-n;}return v;
    }
    function term(){
      let v=signed();while(t==='*'||t==='/'){const op=t;next();const n=signed();if(op==='/'&&n===0)throw Error('Division by zero');v=op==='*'?v*n:v/n;}return v;
    }
    function signed(){if(take('-'))return -signed();if(take('+'))return signed();const v=atom();return take('^')?v**signed():v;}
    function atom(){
      if(take('(')){const v=expr();need(')');return v;}
      const token=t;
      if(/^\d|^\./.test(token)){next();return Number(token);}
      if(/^[A-Z]+\d+$/.test(token)&&!(Object.hasOwn(sheetUnary,token)&&/^\s*\(/.test(text.slice(at)))){next();return numeric(value(...sheetAddress(token)));}
      if(Object.hasOwn(sheetUnary,token)){next();need('(');const n=expr();need(')');const y=sheetUnary[token][1](n);if(!Number.isFinite(y))throw Error('Invalid input for '+token);return y;}
      if(![...sheetExtra,...sheetOps].some(([k])=>k===token&&k.length>1))throw Error('Expected a number, cell or supported function');
      next();need('(');
      const nums=[];
      do{
        const range=/^\s*:\s*([A-Za-z]+[1-9]\d*)/.exec(text.slice(at));
        if(/^[A-Z]+\d+$/.test(t)&&range){
          const [r,c]=sheetAddress(t),[end,col]=sheetAddress(range[1]);at+=range[0].length;next();
          if(Math.max(r,end)>=cells.length||Math.max(c,col)>=cells[0].length)throw Error('Range outside the sheet');
          for(let i=Math.min(r,end);i<=Math.max(r,end);i++)for(let j=Math.min(c,col);j<=Math.max(c,col);j++){
            if(++work>5000000)throw Error('Calculation is too large');
            const x=value(i,j);if(String(x).trim()&&Number.isFinite(Number(x)))nums.push(Number(x));
          }
        }else nums.push(expr());
      }while(take(','));
      need(')');
      return sheetStatistic(token,nums);
    }
    next();const result=expr();if(t)throw Error('Unexpected '+t);return result;
  }
  return cells.map((row,r)=>row.map((_,c)=>String(value(r,c))));
}
function sheetMath(v){
  const options=(label,items)=>'<optgroup label="'+label+'">'+items.map(([k,name])=>'<option value="'+k+'">'+name+'</option>').join('')+'</optgroup>';
  const columns=(selected)=>v.cells[0].map((name,i)=>'<option value="'+i+'" '+(i===selected?'selected':'')+'>'+sheetLetter(i)+' · '+esc(name)+'</option>').join('');
  return '<section class="sheet-math"><h3>Mathematical operations</h3><div class="sheet-bar"><label>Operation<select id="sheet-op">'+
    options('Column summaries',[sheetOps.find(([k])=>k==='AVERAGE'),...sheetOps.filter(([k])=>k.length>1&&k!=='AVERAGE'),...sheetExtra])+options('Compare two columns',sheetPairs)+options('Calculate each row',[...sheetOps.filter(([k])=>k.length===1),...Object.entries(sheetUnary).map(([k,[name]])=>[k,name])])+
    '</select></label><label><span id="sheet-first-label">Column</span><select id="sheet-first">'+columns(0)+'</select></label><label id="sheet-second-label" hidden><span>Second column (Y)</span><select id="sheet-second">'+columns(1)+'</select></label><label>Result name<input id="sheet-result-name" placeholder="Optional"></label>'+sheetButton('calculate','Add summary row')+'</div><p id="sheet-help">The result appears below the observations. Apply changes to update it after editing data.</p></section>';
}
document.addEventListener('change',e=>{
  if(e.target.id==='sheet-op'){
    const op=e.target.value;
    $('sheet-second-label').hidden=!pairOp(op);
    $('sheet-first-label').textContent=pairOp(op)?'First column (X)':'Column';
    document.querySelector('[data-sheet-action="calculate"]').textContent=rowOp(op)?'Add result column':'Add summary row';
    $('sheet-help').textContent=rowOp(op)?'Creates a calculated column with one result per observation.':pairOp(op)?'Uses rows with two numeric values and puts the result below the observations.':'Uses numeric values in this column and puts the result below the observations.';
  }
  if(e.target.matches('[data-cell-row="0"]'))refreshMathColumns(sheetState(analysisDraft()));
});
function refreshMathColumns(v){
  for(const id of ['sheet-first','sheet-second']){
    const select=$(id);if(!select)continue;
    const previous=select.value;
    select.replaceChildren(...v.cells[0].map((name,i)=>new Option(sheetLetter(i)+' · '+name,String(i))));
    select.value=previous||'0';
  }
}
function sheetState(a){
  let view=sheetViews.get(a);
  const source=a.pending??(a.formulaCSV||a.csv);
  if(view&&view.source===source)return view;
  const cells=readDelimited(source);
  if(!cells.length)cells.push(['']);
  const width=cells.reduce((max,row)=>Math.max(max,row.length),1);
  for(const row of cells)while(row.length<width)row.push('');
  view={source,cells,row:0,col:0,width,open:view?.open??false};
  sheetViews.set(a,view);return view;
}
function sheetCells(v){
  const last=Math.min(v.width,v.col+sheetPageCols);
  const a=analysisDraft(), applied=a.formulaCSV&&!('pending' in a)?readDelimited(a.csv):null;
  const rowHTML=r=>'<tr><th scope="row">'+(r+1)+'</th>'+Array.from({length:last-v.col},(_,i)=>{
    const c=i+v.col,ref=sheetLetter(c)+(r+1);
    return '<td><textarea rows="1" spellcheck="false" data-cell-row="'+r+'" data-cell-col="'+c+'" aria-label="Cell '+ref+'">'+esc(v.cells[r]?.[c]??'')+'</textarea>'+(r&&applied&&v.cells[r][c].trimStart().startsWith('=')?'<output aria-label="Calculated value">'+esc(applied[r]?.[c]??'')+'</output>':'')+'</td>';
  }).join('')+'</tr>';
  const end=Math.min(v.cells.length,v.row+1+sheetPageRows);
  return '<div class="sheet-scroll"><table aria-label="Editable analysis data"><thead><tr><th scope="col">#</th>'+
    Array.from({length:last-v.col},(_,i)=>'<th scope="col">'+sheetLetter(i+v.col)+'</th>').join('')+'</tr>'+rowHTML(0)+'</thead><tbody>'+
    Array.from({length:end-v.row-1},(_,i)=>rowHTML(v.row+i+1)).join('')+'</tbody>'+sheetFooter(a,last-v.col)+'</table></div>'+
    '<div class="sheet-paging">'+sheetButton('prevRows','Previous rows',!v.row)+'<span>Rows '+(end>1?v.row+2:1)+'–'+end+' of '+v.cells.length+'</span>'+sheetButton('nextRows','Next rows',end>=v.cells.length)+
    (v.width>sheetPageCols?sheetButton('prevCols','Previous columns',!v.col)+sheetButton('nextCols','Next columns',last>=v.width):'')+'</div>';
}
function sheetButton(action,label,disabled=false){
  return '<button type="button" class="tiny-btn" data-sheet-action="'+action+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
}
function sheetEditor(a){
  let v;
  try{v=sheetState(a);}catch{return '<details open><summary>Edit delimited data</summary><textarea class="field" id="lab-csv" aria-label="Delimited dataset">'+esc(a.pending??a.csv)+'</textarea>'+sheetButton('repair','Apply data')+'</details>';}
  return '<details class="sheet-editor" '+(v.open?'open':'')+'><summary>Edit data</summary><div class="sheet-bar">'+sheetButton('addRow','+ Row')+sheetButton('addCol','+ Column')+sheetButton('apply','Apply changes')+'</div><p>Row 1 contains the column names. Paste a range from a spreadsheet, then apply your changes.</p><div id="sheet-grid">'+(v.open?sheetCells(v):'')+'</div>'+sheetMath(v)+'</details>';
}
function sheetChange(a,v){
  if(!('pending' in a))document.querySelectorAll('#sheet-grid output').forEach(el=>el.remove());
  const text=labCsv(v.cells);
  v.source=a.pending=text;labDirty(a);
}
function sheetFocus(v,r,c){
  const holder=$('sheet-grid');
  if(!holder)return;
  v.row=r===0?v.row:Math.floor((r-1)/sheetPageRows)*sheetPageRows;
  v.col=Math.floor(c/sheetPageCols)*sheetPageCols;
  holder.innerHTML=sheetCells(v);refreshMathColumns(v);
  const input=holder.querySelector('[data-cell-row="'+r+'"][data-cell-col="'+c+'"]');
  input?.focus();input?.select();
}
document.addEventListener('toggle',e=>{
  if(!e.target.matches?.('.sheet-editor'))return;
  const v=sheetState(analysisDraft());v.open=e.target.open;
  const holder=e.target.querySelector('#sheet-grid');
  if(v.open&&!holder.children.length)holder.innerHTML=sheetCells(v);
},true);
document.addEventListener('input',e=>{
  if(!e.target.matches('[data-cell-row]'))return;
  const a=analysisDraft(),v=sheetState(a);
  v.cells[+e.target.dataset.cellRow][+e.target.dataset.cellCol]=e.target.value;
  sheetChange(a,v);
});
document.addEventListener('paste',e=>{
  const cell=e.target.closest('[data-cell-row]');if(!cell)return;
  const text=e.clipboardData.getData('text/plain');if(!/[\t\r\n]/.test(text))return;
  e.preventDefault();
  try{
    const pasted=readDelimited(text,'\t'),r=Number(cell.dataset.cellRow),c=Number(cell.dataset.cellCol);
    if(!pasted.length)return;
    const a=analysisDraft(),v=sheetState(a),width=Math.max(v.width,c+pasted.reduce((n,row)=>Math.max(n,row.length),0));
    const height=Math.max(v.cells.length,r+pasted.length);
    if(height>25001||height*width>1e6)throw Error('Paste up to 25,000 data rows and one million cells.');
    while(v.cells.length<height)v.cells.push([]);
    for(const row of v.cells)while(row.length<width)row.push('');
    pasted.forEach((row,i)=>row.forEach((value,j)=>{v.cells[r+i][c+j]=value;}));
    v.width=width;sheetChange(a,v);sheetFocus(v,r,c);
  }catch(err){toast(err.message,true);}
});
document.addEventListener('keydown',e=>{
  const cell=e.target.closest('[data-cell-row]');if(!cell||e.altKey||e.ctrlKey||e.metaKey)return;
  const a=analysisDraft(),v=sheetState(a),r=+cell.dataset.cellRow,c=+cell.dataset.cellCol;
  let nr=r,nc=c;
  if(e.key==='Tab'){nc+=e.shiftKey?-1:1;if(nc>=v.width){nc=0;nr++;}else if(nc<0){nc=v.width-1;nr--;}}
  else if(e.key==='Enter')nr+=e.shiftKey?-1:1;
  else if(e.key==='ArrowDown')nr++;
  else if(e.key==='ArrowUp')nr--;
  else if(e.key==='ArrowLeft'&&cell.selectionStart===0&&cell.selectionEnd===0)nc--;
  else if(e.key==='ArrowRight'&&cell.selectionStart===cell.value.length)nc++;
  else return;
  if(nr<0||nr>=v.cells.length||nc<0||nc>=v.width)return;
  e.preventDefault();
  const next=$('sheet-grid').querySelector('[data-cell-row="'+nr+'"][data-cell-col="'+nc+'"]');
  if(next){next.focus();next.select();}else sheetFocus(v,nr,nc);
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-sheet-action]');if(!b)return;
  const a=analysisDraft(),act=b.dataset.sheetAction;
  try{
    if(act==='apply'||act==='repair'){
      const raw=act==='repair'?$('lab-csv').value:(a.pending??(a.formulaCSV||a.csv));
      if(raw.length>8e6)throw Error('Use a dataset under 8 MB.');
      const rows=readDelimited(raw),hasFormulas=rows.some((row,i)=>i&&row.some(x=>x.trimStart().startsWith('=')));
      const text=hasFormulas?labCsv(sheetCalculate(rows)):raw;
      if(text.length>8e6)throw Error('Use a dataset under 8 MB.');
      const d=analysisRows(text);a.csv=text;a.formulaCSV=hasFormulas?raw:'';delete a.pending;
      if(a.x>=d.headers.length)a.x=0;
      if(a.y>=d.headers.length)a.y=Math.min(1,d.headers.length-1);
      labDirty(a);render();toast('Data applied to the analysis');return;
    }
    const v=sheetState(a);
    if(act==='calculate'){
      const op=$('sheet-op').value,left=sheetLetter(Number($('sheet-first').value)),right=sheetLetter(Number($('sheet-second').value));
      const label=[...sheetOps,...sheetExtra,...sheetPairs].find(([k])=>k===op)?.[1]||sheetUnary[op]?.[0];
      const name=$('sheet-result-name').value.trim()||label;
      if(!rowOp(op)){
        const spec={op,name,left:Number($('sheet-first').value),right:Number($('sheet-second').value)};
        const raw=labCsv(v.cells),calculated=sheetCalculate(v.cells),csv=labCsv(calculated);
        if(raw.length>8e6||csv.length>8e6)throw Error('Use a dataset under 8 MB.');
        analysisRows(csv);
        if(!Number.isFinite(sheetSummaryValue(spec,calculated)))throw Error('Result outside numeric range');
        const list=sheetSummaries(a);list.push(spec);a.sheetSummaryList=JSON.stringify(list);
        a.csv=csv;a.formulaCSV=v.cells.some((row,i)=>i&&row.some(x=>x.trimStart().startsWith('=')))?raw:'';delete a.pending;
        v.source=a.formulaCSV||a.csv;v.open=true;labDirty(a);render();
        document.querySelector('.sheet-scroll tfoot tr:last-child')?.scrollIntoView({block:'nearest'});return;
      }
      if((v.width+1)*v.cells.length>1e6)throw Error('Use up to one million cells.');
      const rows=v.cells.map((row,r)=>[...row,r===0?name:Object.hasOwn(sheetUnary,op)?'='+op+'('+left+(r+1)+')':'='+left+(r+1)+op+right+(r+1)]);
      const raw=labCsv(rows);if(raw.length>8e6)throw Error('Use a dataset under 8 MB.');
      const calculated=labCsv(sheetCalculate(rows));analysisRows(calculated);
      if(calculated.length>8e6)throw Error('Use a dataset under 8 MB.');
      a.csv=calculated;a.formulaCSV=raw;delete a.pending;v.cells=rows;v.width++;v.source=raw;v.open=true;
      labDirty(a);render();sheetFocus(v,1,v.width-1);toast('Result column added');return;
    }
    if(act==='addRow'||act==='addCol'){
      const height=v.cells.length+(act==='addRow'?1:0),width=v.width+(act==='addCol'?1:0);
      if(height>25001||height*width>1e6)throw Error('Use up to 25,000 data rows and one million cells.');
      if(act==='addRow')v.cells.push(Array(v.width).fill(''));
      else{v.width=width;for(const row of v.cells)row.push('');v.cells[0][width-1]='Column '+sheetLetter(width-1);}
      sheetChange(a,v);sheetFocus(v,act==='addRow'?height-1:0,act==='addRow'?v.col:width-1);return;
    }
    if(act==='prevRows')v.row-=sheetPageRows;
    if(act==='nextRows')v.row+=sheetPageRows;
    if(act==='prevCols')v.col-=sheetPageCols;
    if(act==='nextCols')v.col+=sheetPageCols;
    $('sheet-grid').innerHTML=sheetCells(v);
  }catch(err){toast(err.message,true);}
});
function labLoadData(text,name,sourceId=0,open=false){
  if(text.length>8e6)throw Error('Select a dataset under 8 MB.');
  const d=analysisRows(text),a=analysisDraft();Object.assign(a,labDefault(),{csv:text,name,source:name,sourceId,title:name,y:Math.min(1,d.headers.length-1)});
  delete a.pending;labDirty(a);labEntry.set(a,'work');if(open)goto('analysis');else render();
}
function labRestore(obj){
  if(obj?.format!=='ResearchFlow analysis v2'||typeof obj.settings?.csv!=='string')throw Error('Unrecognised analysis snapshot.');
  const s=obj.settings,d=analysisRows(s.csv),a=labDefault();
  for(const key of Object.keys(a)){
    if(typeof a[key]==='string'&&typeof s[key]==='string')a[key]=['formulaCSV','csv','sheetSummaryList'].includes(key)?s[key]:s[key].slice(0,2000);
    if(typeof a[key]==='boolean'&&typeof s[key]==='boolean')a[key]=s[key];
  }
  const idx=(v,def)=>Number.isInteger(+v)&&+v>=0&&+v<d.headers.length?+v:def;
  for(const k of ['x','y','category','group','word'])a[k]=idx(s[k],['group','word'].includes(k)?-1:0);
  a.more=Array.isArray(s.more)?s.more.map(x=>idx(x,-1)).filter(x=>x>=0):[];
  for(const [k,lo,hi] of [['width',60,400],['height',50,400],['size',6,24]])a[k]=Math.max(lo,Math.min(hi,labNum(s[k])||a[k]));
  a.sourceId=Number(s.sourceId)||0;
  for(const k of ['styles','units','types']){a[k]=Object.create(null);for(const [name,v] of Object.entries(s[k]||{})){if(['__proto__','constructor','prototype'].includes(name))continue;
      if(k==='styles'){if(v&&typeof v==='object')a[k][name]=Object.fromEntries(Object.entries(v).filter(([key,val])=>['label','dash','marker','weight','color','geometry'].includes(key)&&['string','number'].includes(typeof val)));}
      else if(typeof v==='string')a[k][name]=v.slice(0,200);}}
  if(!labModes.includes(a.mode)||!labMethods.includes(a.method))throw Error('Unknown analysis method.');
  Object.assign(analysisDraft(),a);delete analysisDraft().pending;
}
async function labOpen(file,id=0){
  const a=analysisDraft();if(file.size>12e6)throw Error('Select a file under 12 MB.');
  if(/\.xlsx$/i.test(file.name)){const w=await labReadExcel(file);if(analysisDraft()!==a)return;
    labEntry.set(a,'work');labWorkbook={...w,owner:a,index:0,header:1,name:file.name,id};goto('analysis');toast('Choose the worksheet and header row, then use the sheet.');return;}
  const text=await file.text();if(analysisDraft()!==a)return;
  if(/\.analysis\.txt$/i.test(file.name)){labRestore(JSON.parse(text));labPersist(a,'Version saved to workspace');labEntry.set(a,'work');labWorkbook=null;goto('analysis');}
  else{labWorkbook=null;labLoadData(text,file.name,id,true);}
}
async function labOpenId(id){
  const a=analysisDraft(),f=state.data.files.find(f=>f.id===Number(id));if(!f)throw Error('File unavailable in this workspace.');
  const response=await fetch('/api/files/'+f.id+'/download');if(!response.ok)throw Error('Could not open the workspace file.');
  const blob=await response.blob();if(analysisDraft()===a)await labOpen(new File([blob],f.original_name),f.id);
}
const labStem=name=>String(name).replace(/[^\p{L}\p{N} ._-]/gu,'').trim().slice(0,65)||'Analysis';
async function labUpload(blob,name){
  const form=new FormData();form.append('file',new File([blob],name,{type:blob.type}));const r=await api('/files',{method:'POST',body:form,form:true});return r.id;
}
async function labSave(a){
  if(a.pending!==undefined&&a.pending!==(a.formulaCSV||a.csv))throw Error('Apply your edited data before saving a version.');
  const settings={...a};delete settings.pending;
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  return labUpload(new Blob([JSON.stringify({format:'ResearchFlow analysis v2',savedAt:stamp,settings})],{type:'text/plain'}),labStem(a.name)+' '+stamp+(a.versionNote?' -- '+labStem(a.versionNote).slice(0,45):'')+'.analysis.txt');
}
function labDownload(blob,name){
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function labSvgBlob(){const svg=$('analysis-svg');if(!svg)throw Error('Create a valid figure first.');return new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'});}
async function labPng(a,dpi){
  const svg=$('analysis-svg');if(!svg)throw Error('Create a valid figure first.');
  const canvas=document.createElement('canvas');canvas.width=Math.round(+a.width*dpi/25.4);canvas.height=Math.round(+a.height*dpi/25.4);
  if(canvas.width*canvas.height>4e7)throw Error('Reduce the dimensions for this resolution.');
  const ctx=canvas.getContext('2d'),vb=svg.viewBox.baseVal;ctx.scale(canvas.width/vb.width,canvas.height/vb.height);
  ctx.fillStyle='white';ctx.fillRect(0,0,vb.width,vb.height);
  function paint(el){
    const tag=el.localName;if(tag==='defs')return;
    const attr=k=>el.getAttribute(k),n=k=>Number(attr(k))||0;
    ctx.save();
    if(attr('clip-path')){const c=svg.querySelector('clipPath rect');ctx.beginPath();ctx.rect(+c.getAttribute('x'),+c.getAttribute('y'),+c.getAttribute('width'),+c.getAttribute('height'));ctx.clip();}
    if(el.transform?.baseVal.numberOfItems){for(const t of Array.from(el.transform.baseVal)){const m=t.matrix;ctx.transform(m.a,m.b,m.c,m.d,m.e,m.f);}}
    ctx.fillStyle=attr('fill')||svg.getAttribute('fill');ctx.strokeStyle=attr('stroke')||'#273738';ctx.lineWidth=n('stroke-width')||1;
    if(attr('stroke-dasharray'))ctx.setLineDash(attr('stroke-dasharray').split(/ +/).map(Number));
    if(tag==='g'){for(const child of el.children)paint(child);}
    else if(tag==='text'){ctx.font=(attr('font-weight')||'normal')+' '+(n('font-size')||+svg.getAttribute('font-size'))+'px '+svg.getAttribute('font-family');ctx.textAlign=({'end':'right','middle':'center'})[attr('text-anchor')]||'left';ctx.fillText(el.textContent,n('x'),n('y'));}
    else if(tag==='path')ctx.stroke(new Path2D(attr('d')));
    else if(tag==='line'){ctx.beginPath();ctx.moveTo(n('x1'),n('y1'));ctx.lineTo(n('x2'),n('y2'));ctx.stroke();}
    else if(tag==='rect'&&attr('width')!=='100%')ctx.fillRect(n('x'),n('y'),n('width'),n('height'));
    else if(tag==='circle'){ctx.beginPath();ctx.arc(n('cx'),n('cy'),n('r'),0,Math.PI*2);ctx.fill();}
    else if(tag==='polygon'){ctx.beginPath();for(let i=0;i<el.points.numberOfItems;i++){const p=el.points.getItem(i);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}ctx.closePath();ctx.fill();}
    ctx.restore();
  }
  for(const el of svg.children)paint(el);
    const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('PNG export failed.')),'image/png'));
    const bytes=new Uint8Array(await blob.arrayBuffer()),chunk=new Uint8Array(21),view=new DataView(chunk.buffer);view.setUint32(0,9);chunk.set([112,72,89,115],4);view.setUint32(8,Math.round(dpi/.0254));view.setUint32(12,Math.round(dpi/.0254));chunk[16]=1;
    let crc=0xffffffff;for(const byte of chunk.slice(4,17)){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}view.setUint32(17,(crc^0xffffffff)>>>0);
    const parts=[bytes.slice(0,33),chunk],dv=new DataView(bytes.buffer);for(let i=33;i<bytes.length;){const n=dv.getUint32(i)+12;if(String.fromCharCode(...bytes.slice(i+4,i+8))!=='pHYs')parts.push(bytes.slice(i,i+n));i+=n;}return new Blob(parts,{type:'image/png'});
}
function labPrint(){
  const svg=$('analysis-svg');if(!svg)throw Error('Create a figure first.');
  const frame=document.createElement('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;bottom:0;right:0;border:0';document.body.append(frame);
  const doc=frame.contentDocument,style=doc.createElement('style');const a=analysisDraft();style.textContent='@page{size:'+a.width+'mm '+a.height+'mm;margin:0}body{margin:0}svg{display:block}';doc.head.append(style);doc.body.append(doc.importNode(svg,true));frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});frame.contentWindow.print();
}
function labUpdate(key,value){
  const a=analysisDraft();a[key]=value;
  if(['x','y','word','group','category'].includes(key))a[key]=Number(value);
  if(['mode','group','y','frequency','method'].includes(key))render();else drawAnalysis();
}
document.addEventListener('input',e=>{
  const el=e.target;
  if(!el.closest('#analysis-lab'))return;
  const a=analysisDraft();
  if(el.id==='lab-csv')a.pending=el.value;
  if(el.type==='text'&&el.dataset.lab)a[el.dataset.lab]=el.value;
  if(el.dataset.labUnit!==undefined)a.units[el.dataset.labUnit]=el.value;
  if(el.dataset.style==='label'){
    a.styles=Object.assign(Object.create(null),a.styles);
    a.styles[el.dataset.series]={...Object.getOwnPropertyDescriptor(a.styles,el.dataset.series)?.value,label:el.value};
  }
});
document.addEventListener('change',async e=>{
  const el=e.target;if(!el.closest('#analysis-lab'))return;
  try{
    const a=analysisDraft(),d=el.dataset;
    if(d.lab){if(el.type==='number'&&!el.checkValidity())return el.reportValidity();labUpdate(d.lab,el.type==='checkbox'?el.checked:el.value);}
    else if(d.labMore!==undefined){a.more=a.more.filter(i=>i!==+d.labMore);if(el.checked)a.more.push(+d.labMore);drawAnalysis();}
    else if(d.series!==undefined){a.styles=Object.assign(Object.create(null),a.styles);a.styles[d.series]={...Object.getOwnPropertyDescriptor(a.styles,d.series)?.value,[d.style]:el.value};drawAnalysis();}
    else if(d.labType!==undefined){a.types[d.labType]=el.value;drawAnalysis();}
    else if(d.labUnit!==undefined){a.units[d.labUnit]=el.value;drawAnalysis();}
    else if(el.id==='lab-upload'&&el.files[0])await labOpen(el.files[0]);
    else if(['lab-saved','lab-source'].includes(el.id)&&el.value)await labOpenId(el.value);
  }catch(err){toast(err.message,true);}
});
document.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-lab-action],[data-lab-file]');if(!btn)return;btn.disabled=true;
  try{
    if(btn.dataset.labFile){const dialog=btn.closest('dialog');await labOpenId(btn.dataset.labFile);dialog?.close();return;}
    const a=analysisDraft(),act=btn.dataset.labAction,stem=labStem(a.name);
    if(act==='apply'){labLoadData($('lab-csv').value,'Edited dataset',a.sourceId);return;}
    if(act==='sheet'){const w=labWorkbook,index=+$('lab-sheet').value,header=+$('lab-header').value;
      const text=await w.read(index,header);if(analysisDraft()!==a)return;w.index=index;w.header=header;labLoadData(text,w.name+' · '+w.sheets[index].name+' · row '+header,w.id);return;}
    if(act==='human'){labLoadData('Text,Theme,Words\nText A,Education,2000\nText A,Education,2000\nText A,Labour,2000\nText B,Education,4000\nText B,Labour,4000\nText B,Labour,4000','Example · coded passages');Object.assign(a,{mode:labModes[5],category:1,group:0,word:2,title:'Themes across two texts'});render();return;}
    if(act==='delete-draft'){
      if(!confirm('Discard this device draft? Workspace versions and source files will be kept.'))return;
      clearTimeout(labTimers.get(a));localStorage.removeItem(labLocalKey());labDrafts.delete(labScopeKey());labWorkbook=null;render();return;
    }
    if(act==='duplicate'){a.name+=' (copy)';labDirty(a);render();toast('Copy ready. Save version to keep it.');return;}
    if(act==='save'){const key=labLocalKey(),before=JSON.stringify(a);await labSave(a);if(before===JSON.stringify(a))labPersist(a,'Version saved to workspace',key);await reload();toast('Analysis version saved in the workspace.');return;}
    const model=labCompute(a,analysisRows(a.csv));
    if(act==='results'||act==='issues'){labDownload(new Blob([labCsv(act==='results'?[['Series','Measure','Result'],...model.results]:[['Row','Reason'],...model.issues])],{type:'text/csv'}),stem+'-'+act+'.csv');return;}
    if(act==='svg'){labDownload(labSvgBlob(),stem+'.svg');return;}
    if(act.startsWith('png')){labDownload(await labPng(a,Number(act.slice(3))),stem+'-'+act.slice(3)+'dpi.png');return;}
    if(act==='pdf'){labPrint();return;}
    if(act==='notebook'){
      const cap=$('lab-note-preview')?.querySelector('[data-lab="caption"]')?.value||a.caption||a.title,stamp=Date.now(),png=await labPng(a,300);if(analysisDraft()!==a)return;
      const snapshot=await labSave(a);if(analysisDraft()!==a)return;
      const figure=await labUpload(png,stem+' figure '+stamp+'.png');if(analysisDraft()!==a)return;
      const full=labCsv([['Series','Measure','Result'],...model.results]),tableText=model.results.slice(0,30).map(row=>'|'+row.map(x=>String(x).slice(0,60).replaceAll('|','¦')).join('|')+'|').join('\n');
      const result=await labUpload(new Blob([full],{type:'text/csv'}),stem+' results '+stamp+'.csv');if(analysisDraft()!==a)return;
      const blocks=[{type:'Text',value:cap+'\n[[file:'+figure+']]\nAnalysis version [[file:'+snapshot+']] · Full results [[file:'+result+']]'+(a.sourceId?' · Source [[cite:'+a.sourceId+']]':'')},{type:'Table',value:'|Series|Measure|Result|\n'+tableText}];
      await api('/notes',{method:'POST',body:{body:serializeBlocks(blocks),sourceId:snapshot}});await reload();toast('Figure, caption and results saved to the notebook.');}
  }catch(err){toast(err.message,true);}finally{btn.disabled=false;}
});
const analysisStyle=document.createElement('style');
analysisStyle.textContent='#analysis-lab{display:grid;gap:16px}#analysis-lab h2{font-size:18px;margin:0 0 14px}#analysis-lab .lab-head{display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap}#analysis-lab .lab-head span{color:#526862;font-size:13px}.lab-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;align-items:end;margin:12px 0}#analysis-lab .field{display:block;width:100%;margin-top:4px}#analysis-lab label,#analysis-lab legend{font-size:13px}#analysis-lab summary{cursor:pointer;font-weight:600}#analysis-lab fieldset{border:1px solid #d8e1dd;margin:12px 0;padding:8px 12px;border-radius:8px}.lab-scroll{max-height:360px;overflow:auto}.lab-inline{display:inline-block;padding:.4rem}#lab-plot{overflow:auto;text-align:center}#analysis-svg{width:auto;height:auto;max-width:100%}#analysis-lab .rf-tools{margin-top:14px}#analysis-lab textarea{font-family:monospace}.lab-note-figure{display:block;width:min(100%,700px);height:auto}';
document.head.append(analysisStyle);
for(const sibling of document.querySelectorAll('button[data-page="activity"]')){
 const tab=sibling.cloneNode(false);tab.dataset.page='analysis';tab.innerHTML='<span aria-hidden="true">∿</span> Data analysis';sibling.before(tab);
}

const labPanes=new WeakMap();
function labChoosePane(pane){
  const root=$('analysis-lab');if(!root)return;
  labPanes.set(analysisDraft(),pane);root.dataset.pane=pane;updateBack();
  root.querySelectorAll('[data-pane-choice]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.paneChoice===pane)));
}
function labEditLabel(el){
  const root=$('analysis-lab'),panel=root.querySelector('.lab-settings');labChoosePane('Figure');panel.open=true;
  const field=el.hasAttribute('data-axis-edit')?panel.querySelector('[data-lab="'+el.dataset.axisEdit+'"]'):[...panel.querySelectorAll('[data-style="label"]')].find(f=>f.dataset.series===el.dataset.legendEdit);
  if(field){field.focus();field.select();field.scrollIntoView({block:'nearest'});}
}
document.addEventListener('click',e=>{
  if(e.target.closest('[data-review-rows]')){labChoosePane('Data');document.querySelector('.lab-quality').open=true;$('lab-flagged')?.focus();}
  const tab=e.target.closest('[data-pane-choice]');if(tab)labChoosePane(tab.dataset.paneChoice);
  const text=e.target.closest('#lab-plot [data-axis-edit],#lab-plot [data-legend-edit]');if(text)labEditLabel(text);
});
document.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('#lab-plot [data-axis-edit],#lab-plot [data-legend-edit]')){e.preventDefault();labEditLabel(e.target);}});
analysisStyle.textContent+=`
#analysis-lab.lab-editor{grid-template-columns:minmax(195px,0.8fr) minmax(0,2fr);align-items:start;grid-template-areas:"data data" "quality quality" "question chart" "settings output" "note note"}
.lab-data{grid-area:data}.lab-quality{grid-area:quality}.lab-question{grid-area:question}.lab-chart{grid-area:chart}.lab-settings{grid-area:settings}.lab-output{grid-area:output}.lab-notebook{grid-area:note}.lab-tabs{display:none}
#lab-plot [data-axis-edit],#lab-plot [data-legend-edit]{cursor:text}#lab-plot text:focus{outline:2px solid #167478}
@media(max-width:850px){#analysis-lab.lab-editor{display:flex;flex-direction:column;align-items:stretch}.lab-editor .lab-tabs{display:flex;gap:6px;position:sticky;top:0;background:white;padding:8px;z-index:2}.lab-tabs [aria-pressed=true]{background:#244d47;color:white}.lab-editor[data-pane]>.card{display:none}.lab-editor[data-pane=Data]>.lab-data,.lab-editor[data-pane=Data]>.lab-quality,.lab-editor[data-pane=Figure]>.lab-question,.lab-editor[data-pane=Figure]>.lab-chart,.lab-editor[data-pane=Figure]>.lab-settings,.lab-editor[data-pane=Results]>.lab-output,.lab-editor[data-pane=Results]>.lab-notebook{display:block}}`;
analysisStyle.textContent+=`
#analysis-lab .lab-data{min-width:0}.sheet-editor{margin-top:16px}
.sheet-editor p,.sheet-paging{font-size:.82rem;color:#49615a}.sheet-bar,.sheet-paging{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0}
.sheet-scroll{overflow:auto;max-height:350px;border:1px solid #b9c9c5;border-radius:5px}
.sheet-scroll table{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;font:13px/1.35 "Segoe UI",sans-serif}
.sheet-scroll th,.sheet-scroll td{padding:0;border:0;border-bottom:1px solid #d2dedb;border-right:1px solid #d2dedb}
.sheet-scroll th{padding:4px 8px;background:#edf3f1;color:#3f5751;font-weight:600;text-align:center}
.sheet-scroll thead{position:sticky;top:0;z-index:2}.sheet-scroll tr>th:first-child{position:sticky;left:0;z-index:1}
.sheet-scroll textarea{display:block;box-sizing:border-box;width:clamp(110px,16vw,200px);height:29px;padding:5px 8px;border:0;border-radius:0;resize:none;font:inherit;color:#192f2a;background:white;white-space:pre}
.sheet-scroll thead textarea{font-weight:650;background:#eff7f4}.sheet-scroll output{display:block;padding:2px 8px;color:#075849;background:#eef8f4;font-weight:600}.sheet-math{border-top:1px solid #c8d9d2;padding:12px 0;margin-top:8px}.sheet-math h3{font-size:.98rem;margin:0}.sheet-scroll tfoot td{background:#eef7f3;padding:6px 10px}.sheet-scroll tfoot output{display:inline;font-weight:700}.sheet-scroll tfoot button{float:right}.sheet-math label{display:grid;gap:3px}.sheet-math [hidden]{display:none}.sheet-math select,.sheet-math input{max-width:15em;padding:4px}.sheet-scroll textarea:focus{outline:2px solid #087966;outline-offset:-2px;background:#f3fcf8}
`;
for(const kind of ['input','change'])document.addEventListener(kind,e=>{
  if(e.target.matches('#lab-csv,[data-lab],[data-style],[data-lab-more],[data-lab-unit],[data-lab-type]'))labDirty(analysisDraft());
});
window.addEventListener('pagehide',()=>{if(!state.user)return;const a=analysisDraft();if(labStatus.get(a)==='Unsaved changes')labPersist(a);});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-preview-close]')){$('lab-note-preview')?.close();return;}
  if(!e.target.closest('[data-note-preview]'))return;
  const svg=$('analysis-svg');if(!svg){toast('Create a figure before adding it to the notebook.',true);return;}
  const a=analysisDraft(),model=labCompute(a,analysisRows(a.csv)),copy=svg.cloneNode(true);
  copy.removeAttribute('id');copy.querySelectorAll('[tabindex]').forEach(el=>{el.removeAttribute('tabindex');el.removeAttribute('role');el.removeAttribute('data-axis-edit');el.removeAttribute('data-legend-edit');});
  const clip=copy.querySelector('clipPath');if(clip)clip.id='lab-preview-clip';copy.querySelectorAll('[clip-path]').forEach(el=>el.setAttribute('clip-path','url(#lab-preview-clip)'));
  $('lab-preview-figure').replaceChildren(copy);const dialog=$('lab-note-preview');
  const caption=dialog.querySelector('[data-lab="caption"]');caption.value=a.caption||a.title;
  $('lab-preview-results').innerHTML=labTable(['Series / group','Measure','Result'],model.results.slice(0,30))+'<p>The entry includes a fixed figure and analysis version. All '+model.results.length+' result rows are attached as CSV.</p>';
  dialog.showModal();
});
analysisStyle.textContent+=`.lab-export summary{display:list-item;cursor:pointer}.lab-export[open]{flex:1 1 100%}#lab-note-preview{width:min(760px,96vw);max-height:92dvh;overflow:auto}#lab-preview-figure svg{display:block;max-width:100%;height:auto;margin:auto}#lab-preview-results .lab-scroll{max-height:210px}`;
function personalKey(part){return 'rf.'+part+'.'+JSON.stringify([state.user.id,state.workspace?.id]);}
function readPersonal(part,fallback){try{return JSON.parse(localStorage.getItem(personalKey(part)))??fallback;}catch{return fallback;}}
function writePersonal(part,value){try{localStorage.setItem(personalKey(part),JSON.stringify(value));}catch{}}
function rememberResearch(kind,id){
  if(!state.user||!state.workspace||!id)return;
  const recent=readPersonal('recent',[]).filter(r=>r.kind!==kind||r.id!==id);
  writePersonal('recent',[{kind,id},...recent].slice(0,10));
}
function continuePanel(){
  const a=analysisDraft(),items=[];
  if(labHasLocal.has(a))items.push('<button class="tiny-btn" data-resume-draft>Device draft · '+esc(a.name)+'</button>');
  readPersonal('recent',[]).forEach(({kind,id})=>{
    const f=kind==='file'&&state.data.files.find(x=>x.id===id);
    if(f&&labSaved(f))items.push('<button class="tiny-btn" data-lab-file="'+id+'">Workspace version · '+esc(f.original_name)+'</button>');
    else if(['task','note','file'].includes(kind)){const link=recordLink(kind,id);if(link)items.push(link);}
  });
  return '<section class="card panel section-spacer"><h2>Continue research</h2>'+(items.length?items.join(' '):'<p>Your recently opened tasks, sources and notebook entries will appear here.</p>')+'</section>';
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||!state.user)return;const d=b.dataset;
  if(b.hasAttribute('data-resume-draft')){labEntry.set(analysisDraft(),'work');goto('analysis');}
  if(d.record)rememberResearch(d.record,Number(d.recordId));
  else if(d.labFile||d.preview||d.reviewFile)rememberResearch('file',Number(d.labFile||d.preview||d.reviewFile));
  else if(d.editNote)rememberResearch('note',Number(d.editNote));
  else if(d.edit)rememberResearch('task',Number(d.edit));
},true);
document.addEventListener('change',e=>{if(['lab-saved','lab-source'].includes(e.target.id))rememberResearch('file',Number(e.target.value));});
function upcomingPanel(){
  const open=state.data.tasks.filter(t=>t.status!=='Done'),deps=state.data.dependencies||[];
  const dated=open.filter(t=>t.due_date).sort((a,b)=>a.due_date.localeCompare(b.due_date));
  const blocked=open.map(t=>[t,deps.filter(d=>d.successor===t.id).map(d=>open.find(x=>x.id===d.predecessor)).filter(Boolean)]).filter(([t,parents])=>parents.length||t.status==='Blocked');
  const review=open.filter(t=>/review|revision/i.test(t.phase+' '+t.title));
  const milestones=open.filter(t=>/milestone|deadline|submission|defen[cs]e/i.test(t.title));
  const links=arr=>arr.map(t=>'<li>'+recordLink('task',t.id)+' · '+esc(t.due_date||'Unscheduled')+' · '+esc(t.assignee_name||'Unassigned')+'</li>').join('');
  return '<section class="card panel section-spacer"><h2>Upcoming and decisions</h2>'+
    (dated.length?'<h3>Upcoming due dates</h3><ul>'+links(dated)+'</ul>':'<p>No scheduled open tasks.</p>')+
    (milestones.length?'<h3>Milestone tasks</h3><ul>'+links(milestones)+'</ul>':'')+
    (review.length?'<h3>Review work</h3><ul>'+links(review)+'</ul>':'')+
    (blocked.length?'<h3>Blockers</h3>'+blocked.map(([t,p])=>'<p>'+recordLink('task',t.id)+' · '+esc(t.assignee_name||'Unassigned')+' · '+(p.length?'Waiting on '+p.map(x=>recordLink('task',x.id)).join(' '):esc(t.description||'Open task to record the reason'))+'</p>').join(''):'<p>No open blockers.</p>')+'</section>';
}
let selectedConnection='';
function focusedGraph(){
  const {tasks,files,notes,runs=[],dependencies=[]}=state.data,nodes=new Map();
  function add(kind,id,label){nodes.set(kind+':'+id,{kind,id,label,links:new Set()});}
  function edge(a,b){if(nodes.has(a)&&nodes.has(b)){nodes.get(a).links.add(b);nodes.get(b).links.add(a);}}
  tasks.forEach(t=>add('task',t.id,t.title));files.forEach(f=>add('file',f.id,f.original_name));notes.forEach(n=>add('note',n.id,n.body));
  tasks.forEach(t=>(t.source_ids||[]).forEach(id=>edge('task:'+t.id,'file:'+id)));
  notes.forEach(n=>{[n.task_id,...(n.task_ids||[])].forEach(id=>edge('note:'+n.id,'task:'+id));[n.source_id,...(n.source_ids||[])].forEach(id=>edge('note:'+n.id,'file:'+id));});
  runs.forEach(r=>edge('task:'+r.task_id,'file:'+r.output_id));dependencies.forEach(d=>edge('task:'+d.successor,'task:'+d.predecessor));
  const cur=nodes.get(selectedConnection)||nodes.values().next().value;
  if(!cur)return '<h3>Connected research</h3><p>Add a research record to see connections.</p>';
  const short=n=>(n.label||'Untitled').split('\n')[0].slice(0,68);
  return '<section><h3>Connected research</h3><label>Focus record <select class="field" id="connection-focus">'+[...nodes].map(([k,n])=>'<option value="'+esc(k)+'" '+(n===cur?'selected':'')+'>'+esc(n.kind+' · '+short(n))+'</option>').join('')+'</select></label><p>'+esc((cur.label||'').slice(0,220))+'</p>'+recordLink(cur.kind,cur.id)+'<h4>Direct connections</h4>'+([...cur.links].map(k=>{const n=nodes.get(k);return recordLink(n.kind,n.id);}).join(' ')||'No linked records yet.')+'<details><summary>Explore full graph</summary>'+graphView()+'</details></section>';
}
document.addEventListener('change',e=>{if(e.target.id==='connection-focus'){selectedConnection=e.target.value;render();$('connection-focus').focus();}});
const visitCutoffs=new Map();let sinceVisit=false;
function handoverActivity(){
  const key=personalKey('visit');if(!visitCutoffs.has(key))visitCutoffs.set(key,readPersonal('visit',null));
  const now=new Date().toISOString();writePersonal('visit',now);
  const cutoff=visitCutoffs.get(key),groups=new Map();
  for(const row of state.data.activities){if(sinceVisit&&cutoff&&new Date(row.created_at)<=new Date(cutoff))continue;
    const k=[row.actor_name,row.record_kind,new Date(row.created_at).toLocaleDateString()].join('|');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row);}
  return '<h3>Research handover</h3><label><input type="checkbox" id="since-visit" '+(sinceVisit?'checked':'')+'> Since my last visit</label>'+([...groups.values()].slice(0,8).map(g=>g.length===1?activityRows(g):'<details><summary>'+esc(g[0].actor_name||'Workspace')+' · '+g.length+' '+esc(g[0].record_kind||'workspace')+' updates · '+esc(new Date(g[0].created_at).toLocaleDateString())+'</summary>'+activityRows(g)+'</details>').join('')||'<p>No new activity.</p>');
}
document.addEventListener('change',e=>{if(e.target.id==='since-visit'){sinceVisit=e.target.checked;render();}});
document.addEventListener('click',e=>{
  const action=e.target.closest('[data-overview-action]')?.dataset.overviewAction;if(!action)return;
  if(action==='source'){goto('files');$('drop-zone')?.scrollIntoView();$('browse-files')?.focus();return;}
  if(action==='note'){goto('notes');notebookView.open=true;render();$('note-form')?.querySelector('textarea')?.focus();return;}
  const t=state.data.tasks.filter(t=>t.status!=='Done'&&t.assignee_id===state.user.id).sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999'))[0];
  const msg=action==='summary'?'Summarise workspace activity since '+(visitCutoffs.get(personalKey('visit'))||'the earliest recorded update'):t?'Show sources linked to task '+t.id+' '+t.title:'Show outstanding workspace tasks and their linked sources';
  goto('agent');handleAgent(msg);
});
boot();

// Reuse a single dictation control across forms, dialogs, and editable table cells.
function enableDictation() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button secondary small';
  button.setAttribute('aria-keyshortcuts','Alt+Shift+D');
  button.title = 'Speak into this field (Alt+Shift+D)';
  button.style.cssText = 'position:fixed;z-index:11000;white-space:nowrap;background:white;color:#14594d;border:1px solid #8bb6ab;border-radius:8px;padding:5px 12px;box-shadow:0 2px 8px #18372e26';
  const hint = document.createElement('span');
  hint.setAttribute('role','status');
  hint.style.cssText = 'position:fixed;z-index:11000;max-width:min(290px,90vw);padding:6px 10px;border-radius:6px;background:#173b34;color:white;font-size:13px';
  let field, recognition, hintTimer;
  function eligible(el) {
    return el?.matches?.('textarea,input:not([type]),input[type="text"],input[type="search"],input[type="email"],input[type="url"],input[type="tel"]') &&
      !el.matches(':disabled,[readonly],[autocomplete="one-time-code"]') && !el.closest('[inert]');
  }
  function dismiss() {
    const active=recognition;
    recognition=null;active?.abort();field=null;
    button.style.display=hint.style.display='none';
    clearTimeout(hintTimer);
  }
  function position() {
    if(!field?.isConnected || !field.getClientRects().length)return dismiss();
    const r=field.getBoundingClientRect();
    if(r.bottom<=0 || r.top>=innerHeight)return dismiss();
    const top=r.bottom+button.offsetHeight+4<=innerHeight ? r.bottom+4 : Math.max(4,r.top-button.offsetHeight-4);
    button.style.top=top+'px';
    button.style.left=Math.max(4,Math.min(innerWidth-button.offsetWidth-4,r.right-button.offsetWidth))+'px';
    hint.style.top=Math.max(4,Math.min(innerHeight-hint.offsetHeight-4,top+button.offsetHeight+4))+'px';
    hint.style.left=Math.max(4,Math.min(innerWidth-hint.offsetWidth-4,r.right-hint.offsetWidth))+'px';
  }
  function message(text) {
    hint.textContent=text;hint.style.display='block';position();
    clearTimeout(hintTimer);hintTimer=setTimeout(()=>{hint.style.display='none';},6500);
  }
  function show(el) {
    if(el===field)return;
    dismiss();
    if(!eligible(el))return;
    field=el;
    (el.closest('dialog') || document.body).append(button,hint);
    button.textContent='Dictate';button.setAttribute('aria-pressed','false');
    button.style.display='inline-flex';position();
  }
  function dictate() {
    if(!eligible(field) || !field.isConnected)return dismiss();
    if(recognition){recognition.stop();return;}
    if(!Recognition){message('Use your device’s keyboard dictation in this browser.');return;}
    const target=field, session=new Recognition();
    recognition=session;
    session.lang=navigator.language || 'en';
    session.continuous=true;
    session.interimResults=false;
    session.onresult=event=>{
      if(session!==recognition || target!==field || !eligible(target) || !target.isConnected)return;
      const words=Array.from(event.results).slice(event.resultIndex).filter(result=>result.isFinal).map(result=>result[0].transcript.trim()).filter(Boolean).join(' ');
      if(!words)return;
      const original=target.value,start=target.selectionStart??original.length,end=target.selectionEnd??start;
      let insert=(start && !/\s/.test(original[start-1]) && !/^[.,!?;:]/.test(words)?' ':'')+words;
      if(end<original.length && !/^[\s.,!?;:]/.test(original.slice(end)))insert+=' ';
      if(target.maxLength>=0)insert=insert.slice(0,Math.max(0,target.maxLength-original.length+end-start));
      if(target.selectionStart!==null)target.setRangeText(insert,start,end,'end');
      else target.value=original.slice(0,start)+insert+original.slice(end);
      target.dispatchEvent(new Event('input',{bubbles:true}));
    };
    session.onerror=event=>{
      if(session!==recognition)return;
      const errors={'not-allowed':'Allow microphone access to dictate.','audio-capture':'No microphone is available.','no-speech':'No speech detected. Select Dictate to try again.',network:'Speech recognition could not connect. Try again.'};
      if(event.error!=='aborted')message(errors[event.error] || 'Dictation is unavailable. You can still type in this field.');
    };
    session.onend=()=>{
      if(session!==recognition)return;
      recognition=null;button.textContent='Dictate';button.setAttribute('aria-pressed','false');position();
    };
    try {session.start();button.textContent='Stop dictation';button.setAttribute('aria-pressed','true');position();}
    catch {recognition=null;message('Unable to start dictation. Check microphone access and try again.');}
  }
  button.addEventListener('pointerdown',event=>event.preventDefault());
  button.addEventListener('click',dictate);
  document.addEventListener('focusin',event=>{if(event.target!==button)show(event.target);});
  document.addEventListener('focusout',()=>queueMicrotask(()=>{
    if(field && document.activeElement!==field && document.activeElement!==button)dismiss();
  }));
  document.addEventListener('keydown',event=>{
    if(field && event.altKey && event.shiftKey && event.code==='KeyD'){event.preventDefault();dictate();}
  });
  window.addEventListener('scroll',()=>{if(field)position();},true);
  window.addEventListener('resize',()=>{if(field)position();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)dismiss();});
  new MutationObserver(()=>{if(field && !field.isConnected)dismiss();}).observe(document.body,{childList:true,subtree:true});
}
enableDictation();

const folderStyles=document.createElement('style');
folderStyles.textContent=`
.task-create-actions{display:flex;flex-wrap:wrap;gap:.55rem}.group-task-picker{max-height:32vh;overflow:auto;border:1px solid #d9e3df;border-radius:.5rem;padding:.6rem}.group-task-picker label{display:flex;align-items:center;gap:.7rem;padding:.45rem}.group-task-picker input{width:auto}.group-task-picker small{display:block;color:#475c55}.drive-picker{display:flex;align-items:center;gap:1rem;color:#38534d;font-weight:650;margin-bottom:1rem}.drive-picker select{width:auto;max-width:75%;font-weight:600}
.folder-tree{display:grid;gap:.6rem}.task-folder{border:1px solid #d9e3df;border-radius:.65rem;background:white}.task-folder>summary{cursor:pointer;display:flex;align-items:center;gap:.8rem;min-height:3.35rem;padding:.65rem 1rem;color:#193e36}.task-folder>summary:before{content:'▸';color:#527569}.task-folder[open]>summary:before{content:'▾'}.task-folder[open]>summary{background:#f0f6f3;border-radius:.65rem}.folder-meta{margin-left:auto;font-size:.84rem;color:#475c55}.task-folder progress{width:4rem;height:.42rem;accent-color:#28735d}.folder-body{padding:.55rem .75rem .55rem 1rem}.folder-body>.task-folder+.task-folder{margin-top:.4rem}.folder-task{display:grid;grid-template-columns:auto minmax(9rem,1fr) auto minmax(7rem,.4fr) auto;align-items:center;gap:.7rem;padding:.65rem .15rem;font-size:.88rem}.folder-task .text-link{text-align:left}.case-matrix td,.case-matrix th{vertical-align:top}.matrix-task{display:grid;gap:.3rem;background:white;border:1px solid #cfdfd8;color:#21483e;text-align:left;padding:.6rem;border-radius:.45rem;margin:.15rem 0;cursor:pointer}.matrix-task:hover,.task-folder summary:hover{background:#edf5f0}.similar-tasks{grid-column:1/-1;font-size:.875rem;color:#425e54}.similar-tasks:empty{display:none}.grouping-fields{margin-bottom:.7rem}
@media(max-width:700px){.folder-task{grid-template-columns:auto 1fr auto}.folder-task>span:not([class]),.folder-task time{grid-column:2}.task-folder progress{display:none}.folder-body{padding:.4rem}.tb-views{flex-wrap:wrap}.folder-meta{font-size:.8rem}.drive-picker{flex-wrap:wrap}}
`;
document.head.append(folderStyles);
