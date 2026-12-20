/* Personal synchronization for GitHub Pages. No credentials in source or persistent storage. */
(() => {
    'use strict';
    const MAX = 24 * 1024 * 1024; // serialized snapshot, safely below GitHub file limits
    const PATH = 'sticky-board-sync-v1.json';
    const PREFIX = 'stickySync.v1.';
    let connection = null, busy = false, conflict = false, timer = null, last = null, retryAfter = 0;
    let pointers = new Set(), fitActive = false;
    const el = id => document.getElementById(id);
    const json = () => JSON.stringify({pages, wallpapers:boardWallpapers});
    const refs = data => [...new Set([...data.wallpapers, ...data.pages.flat().filter(n=>n.type==='image').map(n=>n.source)].filter(s=>typeof s==='string' && /^(gif|image):/.test(s)))];
    const empty = data => data.pages.length===1 && data.pages[0].length===0 && data.wallpapers.every(w=>w==='white');
    const encode = bytes => { let s=''; for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(s); };
    const decode = s => Uint8Array.from(atob(s.replace(/\s/g,'')), c=>c.charCodeAt(0));
    const utf8 = s => new TextEncoder().encode(s);
    async function digest(s) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8(s))),x=>x.toString(16).padStart(2,'0')).join(''); }
    function status(message,state='') { el('syncStatus').textContent=message; el('syncStatus').dataset.state=state; }
    function label() { document.querySelectorAll('.syncOpen').forEach(b=>b.textContent=connection?(conflict?'Device Sync (!)': 'Device Sync •'):'Device Sync'); }
    function setConflict(value) { conflict=value; el('syncConflict').hidden=!value; label(); }
    function buttons(value) { busy=value; for(const id of ['syncConnect','syncNow','syncDisconnect','syncUseLocal','syncUseRemote','syncBackup','syncRestore'])el(id).disabled=value; }
    function metaKey() { return PREFIX+connection.repo.toLowerCase(); }
    function remember(sha,hash) {
        last={sha,hash,at:new Date().toISOString()};
        try { localStorage.setItem(metaKey(),JSON.stringify(last)); } catch { status('Synced, but this browser could not save sync history. Reconnection may require choosing a version.','error'); }
        showLast();
    }
    function showLast() { el('syncLast').textContent=last?.at?'Last successful sync: '+new Date(last.at).toLocaleString():''; }
    function checkConnected() { if(!connection)throw new Error('Not connected.'); return connection; }
    async function request(path, options={}) {
        const c=checkConnected();
        const res=await fetch('https://api.github.com/repos/'+c.repo+path,{
            method:options.method||'GET',headers:{Accept:options.accept||'application/vnd.github+json',Authorization:'Bearer '+c.token,'X-GitHub-Api-Version':'2022-11-28',...(options.body?{'Content-Type':'application/json'}:{})},
            body:options.body?JSON.stringify(options.body):undefined,cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout?AbortSignal.timeout(60000):undefined
        });
        if(res.status===404 && options.allowMissing)return null;
        if(!res.ok) {
            if(res.status===401)throw new Error('Token expired or invalid. Disconnect and reconnect with a valid token.');
            if(res.status===403||res.status===429){retryAfter=Date.now()+Math.max(60000,Number(res.headers.get('Retry-After')||0)*1000);throw new Error('GitHub denied access or is rate limiting requests. Check token permissions or try later.');}
            if(res.status===409||res.status===422){const e=new Error('GitHub rejected the update. Another device may have changed the file, or the repository is not initialized. Sync again.');e.race=true;throw e;}
            if(res.status===404)throw new Error('Private repository not found or token does not have access.');
            throw new Error('GitHub request failed (HTTP '+res.status+').');
        }
        return res.json();
    }
    async function verifyRepo() {
        const repo=await request('');
        if(repo.private!==true || repo.has_pages!==false)throw new Error('Use a separate PRIVATE repository with GitHub Pages disabled. Never sync to the public website repository.');
        connection.branch=repo.default_branch;
        if(!connection.branch)throw new Error('Initialize the private repository with a README first.');
    }
    function filePath() { return '/contents/'+PATH+'?ref='+encodeURIComponent(connection.branch); }
    async function remoteMeta() { const r=await request(filePath(),{allowMissing:true,accept:'application/vnd.github.object+json'}); if(r && (r.type!=='file'||!r.sha))throw new Error('Invalid GitHub sync file.'); return r; }
    async function readRemote(meta) {
        if(!meta)return null;
        if(meta.size>MAX)throw new Error('Shared snapshot exceeds the 24 MiB sync limit.');
        let obj=meta;
        if(obj.encoding!=='base64'||!obj.content)obj=await request('/git/blobs/'+encodeURIComponent(meta.sha));
        if(obj.encoding!=='base64'||!obj.content)throw new Error('GitHub did not return a readable snapshot.');
        const bytes=decode(obj.content); if(bytes.length>MAX)throw new Error('Shared snapshot too large.');
        const snap=JSON.parse(new TextDecoder().decode(bytes)); validate(snap); return snap;
    }
    function validSource(s) { return typeof s==='string' && (/^(gif|image):[\w-]+$/.test(s)||/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(s)); }
    function validate(snap) {
        const d=snap?.data;
        if(snap?.version!==1||!d||!Array.isArray(d.pages)||!d.pages.length||!Array.isArray(d.wallpapers)||d.pages.length!==d.wallpapers.length||!snap.media||typeof snap.media!=='object')throw new Error('Unsupported or damaged sync snapshot.');
        const presets=new Set(wallpaperPresets.map(p=>p.id));
        for(const w of d.wallpapers)if(!presets.has(w)&&!validSource(w))throw new Error('Invalid saved wallpaper.');
        for(const page of d.pages){if(!Array.isArray(page))throw new Error('Invalid board.'); for(const n of page){if(!n||typeof n!=='object'||!Number.isFinite(n.x)||!Number.isFinite(n.y)|| (n.type==='image'?!validSource(n.source):typeof n.text!=='string'))throw new Error('Invalid board item.');}}
        for(const key of refs(d)){const m=snap.media[key]; if(!m||typeof m.type!=='string'||!(/^image\//i.test(m.type)||m.type==='')||typeof m.base64!=='string'||!/^[a-z0-9+/=]*$/i.test(m.base64))throw new Error('Missing or damaged image in shared board.');}
    }
    async function snapshot(raw=json()) {
        const data=JSON.parse(raw), media={}; let total=utf8(raw).length;
        for(const key of refs(data)) {
            const db=await openGifDB();
            const blob=await new Promise((resolve,reject)=>{const r=db.transaction('gifs','readonly').objectStore('gifs').get(key);r.onsuccess=()=>r.result?resolve(r.result):reject(new Error('A saved image is missing on this device. Restore it before syncing.'));r.onerror=()=>reject(r.error);});
            total+=Math.ceil(blob.size/3)*4; if(total>MAX)throw new Error('Board data exceeds the 24 MiB sync limit. Reduce large images or GIFs; local data is unchanged.');
            media[key]={type:/^image\//i.test(blob.type)?blob.type:'',base64:encode(new Uint8Array(await blob.arrayBuffer()))};
        }
        const snap={version:1,data,media};validate(snap);return snap;
    }
    async function upload(meta,raw,hash) {
        const snap=await snapshot(raw), bytes=utf8(JSON.stringify(snap));
        if(bytes.length>MAX)throw new Error('Board data exceeds the 24 MiB sync limit. Local data is unchanged.');
        if(json()!==raw)throw new Error('Board changed during sync. Try again in a moment.');
        // Check privacy on every write, not just at initial connection.
        await verifyRepo();
        if(json()!==raw)throw new Error('Board changed during sync. Try again in a moment.');
        const payload={message:'Save sticky board snapshot',content:encode(bytes),branch:connection.branch};if(meta)payload.sha=meta.sha;
        const result=await request('/contents/'+PATH,{method:'PUT',body:payload});
        if(!result.content?.sha)throw new Error('GitHub did not confirm the saved file. Sync again.');
        remember(result.content.sha,hash);setConflict(false);status('Synced to GitHub. Other connected devices will receive your changes.');
    }
    function interacting() { return pointers.size>0||selectedIndex!==null||wallpaperLoading||el('addImageBtn').disabled||exportingBoard; }
    async function applySnapshot(snap, raw, force=false) {
        validate(snap);
        if(json()!==raw||(!force&&interacting()))throw new Error('Finish editing or deselect your note, then sync again.');
        const before=JSON.parse(raw), keys=refs(snap.data);
        if(keys.length) {
            const db=await openGifDB();
            await new Promise((resolve,reject)=>{const tx=db.transaction('gifs','readwrite');for(const key of keys){const m=snap.media[key];tx.objectStore('gifs').put(new Blob([decode(m.base64)],{type:m.type}),key);}tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);});
        }
        const nextRaw=JSON.stringify(snap.data), hash=await digest(nextRaw);
        if(json()!==raw||(!force&&interacting()))throw new Error('Local edits changed during download. Sync again.');
        const oldPages=localStorage.getItem('stickyPages'),oldWalls=localStorage.getItem(WALLPAPER_KEY);
        try{localStorage.setItem('stickyPages',JSON.stringify(snap.data.pages));localStorage.setItem(WALLPAPER_KEY,JSON.stringify(snap.data.wallpapers));}
        catch(e){try{oldPages===null?localStorage.removeItem('stickyPages'):localStorage.setItem('stickyPages',oldPages);oldWalls===null?localStorage.removeItem(WALLPAPER_KEY):localStorage.setItem(WALLPAPER_KEY,oldWalls);}catch{}throw new Error('Local storage is full or unavailable. Your board was not replaced.');}
        clearBoardSelection();
        pages=snap.data.pages;boardWallpapers=snap.data.wallpapers;currentPage=Math.min(currentPage,pages.length-1);
        for(const key of refs(before))if(!keys.includes(key))removeUnusedGif(key);
        // Same-key blobs are immutable in the original app. Clear cached URLs in case an imported copy changed them.
        for(const key of keys)if(gifURLs.has(key)){URL.revokeObjectURL(gifURLs.get(key));gifURLs.delete(key);}
        renderPage();
        if(fitActive||window.innerWidth<700)fitBoard();
        return hash;
    }
    async function download(meta, raw, force=false) {
        const snap=await readRemote(meta);
        if(!snap)throw new Error('There is no GitHub copy to download.');
        const hash=await applySnapshot(snap,raw,force);
        remember(meta.sha,hash);setConflict(false);status('Synced from GitHub. Your boards and images are updated.');
    }
    async function sync(mode='auto') {
        if(!connection||busy)return;
        if(mode==='auto' && (!el('syncAuto').checked||document.hidden||conflict||Date.now()<retryAfter||pointers.size||wallpaperLoading||el('addImageBtn').disabled||exportingBoard))return;
        if(!navigator.onLine){status('Offline — local edits are saved. Reconnect to sync.');return;}
        buttons(true);status('Checking shared boards…');
        try {
            await verifyRepo();
            const raw=json(), hash=await digest(raw), meta=await remoteMeta();
            const remoteChanged=(meta?.sha||null)!==(last?.sha||null), localChanged=!last||last.hash!==hash;
            if(mode==='local'){await upload(meta,raw,hash);return;}
            if(mode==='remote'){await download(meta,raw,true);return;}
            if(!meta) {
                if(last?.sha){setConflict(true);status('The GitHub copy is missing. Choose Keep this device to recreate it.','error');return;}
                await upload(null,raw,hash);return;
            }
            if(!last){
                const remote=await readRemote(meta);
                if(json()!==raw)throw new Error('Local edits changed during sync. Try again.');
                if(await digest(JSON.stringify(remote.data))===hash){remember(meta.sha,hash);setConflict(false);status('Both devices are up to date.');return;}
                if(empty(JSON.parse(raw))){await download(meta,raw,mode==='manual');return;}
                setConflict(true);status('This device and GitHub already have different boards. Choose a version to keep.','error');return;
            }
            if(remoteChanged&&localChanged){setConflict(true);status('Both devices have unsynced changes. Choose a version; neither has been overwritten.','error');return;}
            if(remoteChanged){if(mode==='auto'&&interacting()){status('New version available. Deselect the note to receive changes.');return;}await download(meta,raw,mode==='manual');return;}
            if(localChanged){await upload(meta,raw,hash);return;}
            setConflict(false);status('Up to date.');
        } catch(e){status((navigator.onLine?e.message:'Offline — local edits are saved.')||'Sync failed. Local data is unchanged.','error');}
        finally{buttons(false);}
    }
    async function connect() {
        if(busy)return;
        const repo=el('syncRepo').value.trim(), token=el('syncToken').value.trim();
        if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo)||repo.endsWith('/.')||repo.endsWith('/..')||!token.startsWith('github_pat_')){status('Enter username/repository and a fine-grained GitHub token.','error');return;}
        if(!window.isSecureContext||!window.crypto?.subtle){status('Open your HTTPS GitHub Pages website to use sync.','error');return;}
        connection={repo,token};buttons(true);status('Connecting to private repository…');
        try{await verifyRepo();try{last=JSON.parse(localStorage.getItem(metaKey())||'null');localStorage.setItem(PREFIX+'repo',repo);}catch{last=null;}
            el('syncToken').value='';el('syncSetup').hidden=true;el('syncConnected').hidden=false;el('syncAccount').textContent='Connected to '+repo;setConflict(false);showLast();label();
        }catch(e){connection=null;status(e.message||'Connection failed.','error');return;}finally{buttons(false);}
        await sync('manual');
    }
    function disconnect(){connection=null;last=null;retryAfter=0;el('syncSetup').hidden=false;el('syncConnected').hidden=true;el('syncToken').value='';setConflict(false);showLast();status('Disconnected. Local boards are still saved.');}
    async function backup(){if(busy)return;buttons(true);try{const raw=json(),snap=await snapshot(raw);if(json()!==raw)throw new Error('Board changed during backup. Try again.');const url=URL.createObjectURL(new Blob([JSON.stringify(snap)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sticky-board-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Backup downloaded. Keep it private.');}catch(e){status(e.message,'error');}finally{buttons(false);}}
    async function restore(file){
        if(!file||busy)return;
        if(file.size>MAX){status('Backup exceeds the 24 MiB limit.','error');return;}
        if(!confirm('Replace the current device boards with this backup? Download the current boards first if needed. If connected, automatic sync will be paused.'))return;
        buttons(true);
        try{const raw=json(),snap=JSON.parse(await file.text());validate(snap);await applySnapshot(snap,raw,true);el('syncAuto').checked=false;status('Backup restored locally. Automatic sync is paused; use Sync Now when ready.');}
        catch(e){status(e.message||'Could not restore backup.','error');}finally{buttons(false);}
    }
    // Fit a desktop-sized board on smaller screens without rewriting saved object coordinates.
    function fitBoard(){
        fitActive=true;const p=el('page'), w=window.innerWidth,h=window.innerHeight;let right=w,bottom=h;
        for(const n of pages[currentPage]||[]){const a=n.width||n.size||150,b=n.height||n.size||150,angle=(n.rotation||0)*Math.PI/180;right=Math.max(right,n.x+a/2+(Math.abs(Math.cos(angle))*a+Math.abs(Math.sin(angle))*b)/2+24);bottom=Math.max(bottom,n.y+b/2+(Math.abs(Math.sin(angle))*a+Math.abs(Math.cos(angle))*b)/2+24);}
        p.style.width=Math.ceil(right)+'px';p.style.height=Math.ceil(bottom)+'px';zoomLevel=Math.min(1,w/right,h/bottom);updateZoom();if(typeof annotating!=="undefined"&&annotating)renderPage();
    }
    document.addEventListener('DOMContentLoaded',()=>{
        try{el('syncRepo').value=localStorage.getItem(PREFIX+'repo')||'';}catch{}
        document.querySelectorAll('.syncOpen').forEach(b=>b.addEventListener('click',()=>{if(!el('syncDialog').open)el('syncDialog').showModal();}));
        el('syncClose').onclick=()=>el('syncDialog').close();el('syncConnect').onclick=connect;el('syncDisconnect').onclick=disconnect;el('syncNow').onclick=()=>sync('manual');el('syncBackup').onclick=backup;el('syncRestore').onclick=()=>el('syncRestoreFile').click();el('syncRestoreFile').onchange=e=>{const f=e.target.files[0];e.target.value='';restore(f);};
        el('syncUseLocal').onclick=()=>{if(confirm('Replace the GitHub copy with this device’s boards? Other devices will receive this version.'))sync('local');};
        el('syncUseRemote').onclick=()=>{if(confirm('Replace this device’s boards with the GitHub copy? Download a local backup first if needed.'))sync('remote');};
        el('syncAuto').onchange=()=>{if(el('syncAuto').checked)sync('auto');};
        el('fitSyncBoard').onclick=fitBoard;
        for(const id of ['leftArrow','rightArrow','openBoardBtn','addPageBtn','deletePageBtn'])el(id).addEventListener('click',()=>{if(fitActive||window.innerWidth<700)fitBoard();});
        window.addEventListener('resize',()=>{if(fitActive&&!pointers.size)fitBoard();});
        document.addEventListener('pointerdown',e=>pointers.add(e.pointerId),true);
        for(const event of ['pointerup','pointercancel'])window.addEventListener(event,e=>pointers.delete(e.pointerId),true);
        window.addEventListener('blur',()=>pointers.clear());
        window.addEventListener('online',()=>sync('auto'));window.addEventListener('offline',()=>{if(connection)status('Offline — local edits are saved.');});
        document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('auto');});
        timer=setInterval(()=>sync('auto'),30000);
    });
})();
