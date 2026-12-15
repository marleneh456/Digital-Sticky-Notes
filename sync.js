/* Local network synchronization. No external libraries or services. */
(() => {
  'use strict';
  const PREFIX='/api/sticky-sync/', META='stickySyncStateV1', CODE='stickySyncAccessV1';
  const $=id=>document.getElementById(id);
  const safeGet=k=>{try{return localStorage.getItem(k)}catch{return null}};
  const safeSet=(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}};
  let meta=null; try{meta=JSON.parse(safeGet(META)||'null')}catch{}
  let code=safeGet(CODE)||'', available=false, busy=false, conflict=null, timer, lastChange=0, lastActivity=0, pointers=new Set(), applying=false, lastStatus='Checking for local server…';
  const boardData=()=>({pages,wallpapers:Array.from({length:pages.length},(_,i)=>boardWallpapers[i]||'white')});
  const serialized=()=>JSON.stringify(boardData());
  // Local change detection; server-side revision check is the authoritative concurrency guard.
  function fingerprint(str){let a=2166136261,b=0x9e3779b9;for(let i=0;i<str.length;i++){a=Math.imul(a^str.charCodeAt(i),16777619);b=Math.imul(b+str.charCodeAt(i),2246822519)}return `${str.length}:${a>>>0}:${b>>>0}`}
  const sig=()=>fingerprint(serialized());
  function dirty(){return !meta||meta.hash!==sig()}
  function nonempty(){return pages.length!==1||pages[0].length>0||(boardWallpapers[0]||'white')!=='white'}
  function remember(revision,hash,savedAt){meta={revision,hash,savedAt,serverKey:fingerprint(code)};safeSet(META,JSON.stringify(meta));}
  function status(message){lastStatus=message;$('syncStatus').textContent=message;for(const id of ['syncCoverBtn','syncBoardBtn']){$(id).title=message;$(id).dataset.syncState=conflict?'conflict':message.startsWith('Synced')?'synced':code?'pending':'off'} $('syncLast').textContent=meta?.savedAt?'Last shared save: '+new Date(meta.savedAt*1000).toLocaleString():'No synchronization yet.';}
  function show(){ $('syncLogin').hidden=!available||!!code; $('syncConnected').hidden=!available||!code; $('syncConflict').hidden=!conflict; }
  function setBusy(value){busy=value;for(const id of ['syncConnect','syncNow','syncDisconnect','syncUseLocal','syncUseServer','syncBackup','syncBackupServer','syncImport'])$(id).disabled=value;}
  function markConflict(remote){conflict=remote;show();status('Sync paused: both devices have changes. Open Device Sync to choose a copy.');}
  function refs(data){return [...new Set([...data.wallpapers,...data.pages.flat().filter(x=>x.type==='image').map(x=>x.source)].filter(x=>typeof x==='string'&&/^(gif|image):/.test(x)))]}
  function dataURL(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob)})}
  async function snapshot(){
    const text=serialized(), data=JSON.parse(text), keys=refs(data), assets={};
    if(keys.length){const db=await openGifDB();const blobs=await new Promise((resolve,reject)=>{const tx=db.transaction('gifs','readonly'),store=tx.objectStore('gifs'),result={};for(const key of keys){const r=store.get(key);r.onsuccess=()=>{result[key]=r.result}}tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Cannot read saved images'))});
      for(const key of keys){const blob=blobs[key];if(!blob)throw new Error('A saved image is missing. Re-upload it before syncing.');const url=await dataURL(blob);assets[key]=url.replace(/^data:(?:application\/octet-stream)?;base64,/,'data:image/'+(key.startsWith('gif:')?'gif':'png')+';base64,');}
    }
    return {snapshot:{version:1,...data,assets},hash:fingerprint(text)};
  }
  function validate(data){
    if(!data||data.version!==1||!Array.isArray(data.pages)||!data.pages.length||!data.pages.every(b=>Array.isArray(b)&&b.every(n=>n&&typeof n==='object'&&!Array.isArray(n)))||!Array.isArray(data.wallpapers)||data.wallpapers.length!==data.pages.length||!data.wallpapers.every(x=>typeof x==='string')||!data.assets||typeof data.assets!=='object')throw new Error('Invalid sticky note backup.');
    for(const key of refs(data))if(typeof data.assets[key]!=='string'||!/^data:image\/[\w.+-]+;base64,/.test(data.assets[key]))throw new Error('Backup is missing an image or GIF.');
  }
  function decode(url){const i=url.indexOf(','), type=url.slice(5,i).split(';')[0], binary=atob(url.slice(i+1)), bytes=new Uint8Array(binary.length);for(let j=0;j<binary.length;j++)bytes[j]=binary.charCodeAt(j);return new Blob([bytes],{type})}
  async function apply(data,expected,force=false){
    validate(data);
    const keys=refs(data), blobs=keys.map(k=>[k,decode(data.assets[k])]);
    // Do not overwrite a board edited while the download was in flight.
    if(serialized()!==expected||(!force&&interactionBusy()))return false;
    applying=true;
    try{
      if(blobs.length){const db=await openGifDB();await new Promise((resolve,reject)=>{const tx=db.transaction('gifs','readwrite');for(const [key,blob] of blobs)tx.objectStore('gifs').put(blob,key);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Could not save downloaded media'))})}
      if(serialized()!==expected||(!force&&interactionBusy()))return false;
      const oldP=safeGet('stickyPages'),oldW=safeGet('stickyBoardWallpapers');
      try{localStorage.setItem('stickyPages',JSON.stringify(data.pages));localStorage.setItem('stickyBoardWallpapers',JSON.stringify(data.wallpapers));}
      catch(e){try{for(const [k,v] of [['stickyPages',oldP],['stickyBoardWallpapers',oldW]])v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{}throw new Error('Browser storage is full. Export a backup and free space before syncing.');}
      clearBoardSelection(); for(const key of keys){if(gifURLs.has(key))URL.revokeObjectURL(gifURLs.get(key));gifURLs.delete(key);}
      pages=data.pages;boardWallpapers=data.wallpapers;currentPage=Math.min(currentPage,pages.length-1);lastObserved=serialized();renderPage();
      return true;
    }finally{applying=false}
  }
  function interactionBusy(){return pointers.size>0||selectedIndex!==null||wallpaperLoading||$('addImageBtn').disabled||exportingBoard||Date.now()-lastActivity<1200}
  async function api(path,options={}){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);try{const r=await fetch(PREFIX+path,{cache:'no-store',...options,signal:controller.signal,headers:{...(options.headers||{}),Authorization:'Bearer '+code}});let data;try{data=await r.json()}catch{throw new Error('Local server not available.')}if(r.status===409)return {...data,conflict:true};if(!r.ok){const e=new Error(data.error||'Server error '+r.status);e.status=r.status;throw e}return data}finally{clearTimeout(timeout)}}
  async function push(base){const local=await snapshot();const body=JSON.stringify({baseRevision:base,snapshot:local.snapshot});if(new Blob([body]).size>128*1024*1024)throw new Error('Board backup exceeds 128 MiB. Remove some large images or export a backup.');const result=await api('snapshot',{method:'POST',headers:{'Content-Type':'application/json'},body});if(result.conflict){markConflict(result);return}remember(result.revision,local.hash,result.savedAt);conflict=null;show();status(dirty()?'Changes saved locally; syncing again soon.':'Synced · revision '+result.revision);}
  async function pull(remote,force){const expected=serialized();const result=await api('snapshot');if(!result.snapshot)throw new Error('Server has no saved boards.');if(await apply(result.snapshot,expected,force)){remember(result.revision,sig(),result.savedAt);conflict=null;show();status('Synced · revision '+result.revision)}else{status('Server update waiting. Finish editing, deselect the note, or use Sync Now.')}}
  async function tick(force=false){
    if(busy||!available||!code||conflict||applying||(!force&&(Date.now()-lastChange<700||pointers.size>0||wallpaperLoading||$('addImageBtn').disabled)))return;
    setBusy(true);
    try{const remote=await api('status');
      if(!meta){if(remote.revision===0)await push(0);else if(nonempty())markConflict(remote);else if(force||!interactionBusy())await pull(remote,force);else status('Server boards ready. Finish editing or use Sync Now.');}
      else if(remote.revision!==meta.revision){if(dirty())markConflict(remote);else if(remote.revision===0)markConflict(remote);else if(force||!interactionBusy())await pull(remote,force);else status('Server update waiting. Finish editing, deselect the note, or use Sync Now.');}
      else if(dirty())await push(remote.revision);else status('Synced · revision '+remote.revision);
    }catch(e){handleError(e)}finally{setBusy(false)}
  }
  function handleError(e){if(e.status===401){code='';safeSet(CODE,'');show();status('Access code is incorrect or has changed. Enter the code from the server window.')}else status('Sync not completed: '+(e.name==='AbortError'?'connection timed out':e.message)+'. Your local boards are kept.');}
  async function discover(){try{const r=await fetch(PREFIX+'info',{cache:'no-store'});const d=await r.json();available=r.ok&&d.service==='sticky-notes-lan'&&d.version===1}catch{available=false}show();if(available){status(code?'Connecting to local server…':'Enter the access code from your laptop.');if(code)tick()}else status('Local sync server not detected. Backup and transfer work here; start the laptop server to sync devices.');}
  function download(data){const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='Digital-Sticky-Notes-'+new Date().toISOString().slice(0,10)+'.stickybackup.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  async function action(fn){if(busy)return;setBusy(true);try{await fn()}catch(e){handleError(e)}finally{setBusy(false)}}
  window.stickySync={changed(){if(applying)return;lastChange=Date.now();if(available&&code&&!conflict){clearTimeout(timer);timer=setTimeout(()=>tick(),900);if(dirty())status('Changes saved locally · sync pending.');}}};
  // saveData() also runs on render/zoom; only actual board changes should schedule sync.
  let lastObserved='';const notify=window.stickySync.changed;window.stickySync.changed=()=>{if(applying)return;const now=serialized();if(now===lastObserved)return;lastObserved=now;notify()};
  document.addEventListener('DOMContentLoaded',()=>{
    lastObserved=serialized();show();
    for(const id of ['syncCoverBtn','syncBoardBtn'])$(id).addEventListener('click',()=>{ $('syncDialog').showModal();status(lastStatus);if(available&&code&&!conflict)tick(true);else if(!available)discover()});
    $('syncClose').onclick=()=>$('syncDialog').close();
    $('syncConnect').onclick=async()=>{const next=$('syncCode').value.trim();if(!next)return; if(meta&&meta.serverKey!==fingerprint(next)){meta=null;safeSet(META,'null')}code=next;safeSet(CODE,code);$('syncCode').value='';conflict=null;show();await tick(true);};
    $('syncCode').addEventListener('keydown',e=>{if(e.key==='Enter')$('syncConnect').click()});
    $('syncDisconnect').onclick=()=>{code='';safeSet(CODE,'');conflict=null;show();status('Disconnected. Boards remain on this device.');};
    $('syncNow').onclick=()=>tick(true);
    $('syncBackup').onclick=()=>action(async()=>{download((await snapshot()).snapshot);status('Board backup prepared for download.');});
    $('syncBackupServer').onclick=()=>action(async()=>{const r=await api('snapshot');if(!r.snapshot)throw new Error('No server backup yet');download(r.snapshot);status('Server backup prepared for download. Conflict is still paused.');});
    $('syncUseLocal').onclick=()=>{if(!conflict||!confirm('Replace the shared server boards with this device’s boards? Download a server backup first if needed.'))return;action(async()=>{const base=conflict.revision;await push(base);});};
    $('syncUseServer').onclick=()=>{if(!conflict||!confirm('Replace the boards on this device with the server’s boards? Download your local backup first if needed.'))return;action(async()=>{await pull(conflict,true);});};
    $('syncImport').onclick=()=>$('syncImportFile').click();
    $('syncImportFile').onchange=()=>{const file=$('syncImportFile').files[0];$('syncImportFile').value='';if(!file||!confirm('Import will replace all boards on this device. Download your current backup first if needed. Continue?'))return;action(async()=>{const expected=serialized();if(file.size>128*1024*1024)throw new Error('Backup exceeds 128 MiB');const data=JSON.parse(await file.text());if(!await apply(data,expected,true))throw new Error('Boards changed during import; try again');lastObserved=serialized();status('Backup imported. '+(code?'Use Sync Now to share it; conflicts require a choice.':'Connect to share it with other devices.'));});};
    document.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);lastActivity=Date.now()},true);
    for(const type of ['pointerup','pointercancel'])document.addEventListener(type,e=>{pointers.delete(e.pointerId);lastActivity=Date.now()},true);
    window.addEventListener('blur',()=>pointers.clear());
    document.addEventListener('keydown',()=>lastActivity=Date.now(),true);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){pointers.clear();if(available)tick();else discover()}});
    window.addEventListener('online',()=>available?tick():discover());
    setInterval(()=>{if(!document.hidden){if(available)tick();else if(location.protocol==='http:'&&code)discover()}},3000);
    discover();
  });
})();
