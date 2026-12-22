// script.js

// 1. DATA INITIALIZATION
let pages = [[]];
try {
    const saved = localStorage.getItem("stickyPages");
    if (saved) pages = JSON.parse(saved);
} catch (e) {
    console.error("Storage error:", e);
}

let zoomLevel = parseFloat(localStorage.getItem("boardZoom")) || 1;
let currentPage = 0;

// Separate wallpaper storage keeps existing stickyPages data backward compatible.
const WALLPAPER_KEY = "stickyBoardWallpapers";
let boardWallpapers = [];
try {
    const savedWallpapers = JSON.parse(localStorage.getItem(WALLPAPER_KEY) || "[]");
    if (Array.isArray(savedWallpapers)) boardWallpapers = savedWallpapers;
} catch (e) { console.warn("Wallpaper storage unavailable", e); }
boardWallpapers = Array.from({length: pages.length}, (_, i) => boardWallpapers[i] || "white");
let selectedIndex = null;
// Offsets are native textarea UTF-16 indices; compact runs are persisted with each item.
let sizeSelection = null, pendingTextEdit = null, sizeEditContext = null;
function baseTextSize(item) {
    return Math.max(8, Math.min(144, Number(item.fontSize) || (item.type === "text" ? 24 : 16)));
}
function selectedTextItem() {
    const item = pages[currentPage]?.[selectedIndex];
    return item && item.type !== "image" ? item : null;
}
function expandedSizes(item) {
    const sizes = Array(String(item.text ?? "").length).fill(baseTextSize(item));
    for (const r of item.sizeRuns || []) {
        if (!Number.isInteger(r.start) || !Number.isInteger(r.end) || !Number.isFinite(r.size)) continue;
        sizes.fill(Math.max(8,Math.min(144,r.size)), Math.max(0,r.start), Math.min(sizes.length,r.end));
    }
    return sizes;
}
function storeSizes(item, sizes) {
    const runs = [], base = baseTextSize(item);
    for (let i=0;i<sizes.length;) {
        const size = sizes[i]; let end=i+1;
        while (end<sizes.length && sizes[end]===size) end++;
        if (size!==base) runs.push({start:i,end,size});
        i=end;
    }
    if (runs.length) item.sizeRuns=runs; else delete item.sizeRuns;
}
const formatKeys=['bold','italic','underline','strike','listStyle','indent','highlight','textColor','fontFamily','align'];
const paragraphFormatKeys=['listStyle','indent','align'];
const isCheckboxStyle=value=>value==='checkbox'||value==='checked';
function storeFormat(item,key,values) {
    const base=window.stickyFormatBase(item,key), runs=[];
    for(let i=0;i<values.length;) {
        const value=values[i];let end=i+1;
        while(end<values.length&&values[end]===value)end++;
        if(value!==base)runs.push({start:i,end,value});
        i=end;
    }
    if(runs.length) (item.formatRuns??={})[key]=runs;
    else if(item.formatRuns) {delete item.formatRuns[key];if(!Object.keys(item.formatRuns).length)delete item.formatRuns;}
}
function paragraphRange(text,range) {
    const start=range.start===0?0:text.lastIndexOf('\n',range.start-1)+1;
    const last=Math.max(range.start,range.end-1);
    const next=text.indexOf('\n',last);
    return {start,end:next===-1?text.length+1:next+1};
}
function changeParagraphIndent(item,start,end,delta){
    const text=String(item.text??""),values=window.stickyExpandedFormat(item,"indent");
    const range=paragraphRange(text,{start,end});
    for(let pos=range.start;pos<range.end;){
        const next=text.indexOf("\n",pos),stop=next===-1?text.length+1:next+1;
        const level=Math.max(0,Math.min(8,(Number(values[stop-1])||0)+delta));
        values.fill(level,pos,stop);
        pos=stop;
    }
    storeFormat(item,"indent",values);
}
function formatScope(item,key) {
    const values=window.stickyExpandedFormat(item,key);
    let range=sizeSelection?.item===item?sizeSelection:null;
    if(range&&paragraphFormatKeys.includes(key))range=paragraphRange(item.text,range);
    const slice=range?values.slice(range.start,range.end):values;
    return slice.length?slice:[window.stickyFormatBase(item,key)];
}
function applyScopedFormat(item,key,value) {
    let range=sizeSelection?.item===item?sizeSelection:null;
    if(range) {
        if(paragraphFormatKeys.includes(key))range=paragraphRange(item.text,range);
        const values=window.stickyExpandedFormat(item,key);
        if(key==='listStyle'&&value==='checkbox'){
            for(let i=range.start;i<range.end;i++)if(values[i]!=='checked')values[i]=value;
        }else values.fill(value,range.start,range.end);
        storeFormat(item,key,values);
    } else {
        if(key==='listStyle'&&value==='checkbox'){
            // Converting a mixed note to tasks should not uncheck completed
            // tasks that were already checkboxes.
            const values=window.stickyExpandedFormat(item,key).map(v=>v==='checked'?v:'checkbox');
            item.listStyle='checkbox';storeFormat(item,key,values);return;
        }
        if(key==='textColor'&&item.type==='text')item.color=value;else item[key]=value;
        if(item.formatRuns){delete item.formatRuns[key];if(!Object.keys(item.formatRuns).length)delete item.formatRuns;}
    }
}
function toggleChecklistParagraph(item,paragraphIndex){
    if(!item||item.type==="image"||!Number.isInteger(paragraphIndex)||paragraphIndex<0)return false;
    const lines=String(item.text??"").split("\n");
    if(paragraphIndex>=lines.length||!lines[paragraphIndex].replace(/[\s\u200b-\u200d\u2060\ufeff]/gu,""))return false;
    let start=0;for(let i=0;i<paragraphIndex;i++)start+=lines[i].length+1;
    const end=start+lines[paragraphIndex].length,values=window.stickyExpandedFormat(item,"listStyle"),state=values[end];
    if(!isCheckboxStyle(state))return false;
    values.fill(state==="checked"?"checkbox":"checked",start,end+1);
    storeFormat(item,"listStyle",values);
    return true;
}
function syncSizeScope(refreshInput=true) {
    const item=selectedTextItem(), hint=get("sizeScope"), field=get("textSize");
    const range=sizeSelection?.item===item ? sizeSelection : null;
    const active=!!(range && range.end>range.start);
    get("wholeTextSize").hidden=!active;
    if (!item) return;
    if (active) {
        const sample=item.text.slice(range.start,range.end).replace(/\s+/g," ");
        hint.textContent=`Selected text: “${sample.length>42?sample.slice(0,42)+"…":sample}” — size, text color, font family, text styles and highlighter apply here; lists and indentation apply to selected lines.`;
        if (refreshInput) {
            const sizes=expandedSizes(item).slice(range.start,range.end);
            const uniform=sizes.every(n=>n===sizes[0]);
            field.value=uniform?sizes[0]:""; field.placeholder=uniform?"":"Mixed";
        }
    } else {
        hint.textContent="Select words to change their text color, font family, size, styles or highlighting. Lists and indentation apply to selected lines. With no selection, formatting applies to the whole text.";
        if (refreshInput) { field.value=baseTextSize(item); field.placeholder=""; }
    }
    syncTextFormatControls(item);
}
function captureSizeSelection() {
    const item=selectedTextItem(), box=get("noteEditBox");
    if (!item || box.value!==item.text) return;
    const start=box.selectionStart,end=box.selectionEnd;
    const next=start!==end?{item,start,end}:null;
    if (next?.item===sizeSelection?.item && next?.start===sizeSelection?.start && next?.end===sizeSelection?.end) return;
    sizeSelection=next; syncSizeScope();
}
function resetSizeSelection() { sizeSelection=null; pendingTextEdit=null; sizeEditContext=null; syncSizeScope(); if(typeof refreshRichClipboardUI==="function")refreshRichClipboardUI(); }
function replaceItemText(item, text, edit) {
    const old=String(item.text??"");
    if (old===text) return;
    if (item.sizeRuns?.length || item.formatRuns || isCheckboxStyle(item.listStyle)) {
        const sizes=expandedSizes(item);
        let start=0, oldEnd=old.length, newEnd=text.length;
        // Native beforeinput positions disambiguate edits in repeated words.
        if (edit?.item===item && edit.text===old) {
            let a=edit.start,b=edit.end;
            if (a===b && edit.type==='deleteContentBackward') a=Math.max(0,a-(old.length-text.length));
            if (a===b && edit.type==='deleteContentForward') b=Math.min(old.length,b+(old.length-text.length));
            const inserted=text.length-(old.length-(b-a));
            if (inserted>=0 && old.slice(0,a)===text.slice(0,a) && old.slice(b)===text.slice(a+inserted)) {
                start=a;oldEnd=b;newEnd=a+inserted;
            } else edit=null;
        } else edit=null;
        if (!edit) {
            while(start<old.length && start<text.length && old[start]===text[start]) start++;
            while(oldEnd>start && newEnd>start && old[oldEnd-1]===text[newEnd-1]) {oldEnd--;newEnd--;}
        }
        const inherited=(oldEnd>start?sizes[start]:sizes[start-1]??sizes[start])??baseTextSize(item);
        const next=sizes.slice(0,start).concat(Array(newEnd-start).fill(inherited),sizes.slice(oldEnd));
        const updated={};
        for(const key of formatKeys) {
            if(!item.formatRuns?.[key]?.length&&!(key==='listStyle'&&isCheckboxStyle(item.listStyle)))continue;
            const values=window.stickyExpandedFormat(item,key);
            let v=(oldEnd>start?values[start]:values[start-1]??values[start])??window.stickyFormatBase(item,key);
            if(paragraphFormatKeys.includes(key)) {
                const lineEnd=old.indexOf('\n',start);
                v=values[lineEnd===-1?old.length:lineEnd];
            }
            updated[key]=values.slice(0,start).concat(Array(newEnd-start).fill(v),values.slice(oldEnd));
            if(paragraphFormatKeys.includes(key)) {
                // A list is a paragraph attribute, including empty lines. Normalize after splits/merges.
                let a=0;
                for(let i=0;i<=text.length;i++)if(i===text.length||text[i]==='\n') {
                    updated[key].fill(updated[key][i]??window.stickyFormatBase(item,key),a,i+1);a=i+1;
                }
                if(key==='listStyle'){
                    // A new task starts unchecked. Keep an existing checked
                    // task when inserting an empty row at its beginning.
                    const atLineStart=start===0||old[start-1]==='\n';
                    const insertOnlyLines=oldEnd===start&&/^\n+$/.test(text.slice(start,newEnd));
                    const emptyPrefix=atLineStart&&insertOnlyLines;
                    let a=0;
                    for(let i=0;i<=text.length;i++)if(i===text.length||text[i]==='\n'){
                        const newlySplit=a>start&&a<=newEnd&&text[a-1]==='\n';
                        const preserveOld=emptyPrefix&&a===newEnd;
                        const empty=!/[^\s\u200b-\u200d\u2060\ufeff]/u.test(text.slice(a,i));
                        if(updated[key][i]==='checked'&&(empty||(newlySplit&&!preserveOld)))updated[key].fill('checkbox',a,i+1);
                        a=i+1;
                    }
                }
            }
        }
        item.text=text; storeSizes(item,next);
        for(const [key,values] of Object.entries(updated))storeFormat(item,key,values);
    } else item.text=text;
}


const get = (id) => document.getElementById(id);

const menuToggle = document.getElementById("menu-toggle");
const topBar = document.querySelector(".topBar");

// START CLOSED
topBar.classList.add("collapsed");

menuToggle.onclick = () => {
    menuToggle.classList.toggle("open");
    topBar.classList.toggle("collapsed");
};

// 2. CORE UTILITIES
function saveData() {
    localStorage.setItem("stickyPages", JSON.stringify(pages));
    localStorage.setItem("boardZoom", zoomLevel);
    if(typeof trackInkHistory === "function") trackInkHistory();
}

function getPos(e) {
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX, y: t.clientY, px: t.pageX, py: t.pageY };
}

function updateZoom() {
    const p = get("page");
    if (p) {
        p.style.transform = `scale(${zoomLevel})`;
        const zl = get("zoomLabel");
        if (zl) zl.textContent = Math.round(zoomLevel * 100) + "%";
        saveData();
    }
}

// Attached images remain regular board images. Keeping their absolute board
// coordinates preserves existing exports, storage, GIFs and device sync.
function isSticky(item){return !!item && item.type!=="image" && item.type!=="text";}
function isAttachableImage(item){return item?.type==="image" && !item.annotation;}
function noteId(note){return note.noteId ||= (globalThis.crypto?.randomUUID?.() || "note-"+Date.now()+"-"+Math.random().toString(36).slice(2));}
function attachedParent(board,item){return item?.attachedTo ? board.find(n=>isSticky(n)&&n.noteId===item.attachedTo) : null;}
function attachedChildren(board,note){return isSticky(note)&&note.noteId ? board.filter(n=>isAttachableImage(n)&&n.attachedTo===note.noteId) : [];}
function imageCenterInNote(image,note){
    const cx=note.x+note.size/2,cy=note.y+note.size/2,a=-(note.rotation||0)*Math.PI/180;
    const dx=image.x+image.width/2-cx,dy=image.y+image.height/2-cy;
    return Math.abs(dx*Math.cos(a)-dy*Math.sin(a))<=note.size/2 && Math.abs(dx*Math.sin(a)+dy*Math.cos(a))<=note.size/2;
}
function stickyUnderImage(board,image){
    for(let i=board.length-1;i>=0;i--)if(isSticky(board[i])&&imageCenterInNote(image,board[i]))return board[i];
    return null;
}
function attachBoardImage(board,image,note){
    if(!isAttachableImage(image))return false;
    if(!note){const changed=!!image.attachedTo;delete image.attachedTo;delete image.lineAfter;return changed;}
    if(attachedParent(board,image)===note)return false;
    delete image.lineAfter;image.attachedTo=noteId(note);
    const old=board.indexOf(image);if(old>=0)board.splice(old,1);
    const siblings=attachedChildren(board,note);
    const last=siblings.reduce((i,n)=>Math.max(i,board.indexOf(n)),board.indexOf(note));
    board.splice(last+1,0,image);
    return true;
}
function imageTransformSnapshot(board,note){
    return {note:{x:note.x,y:note.y,size:note.size,rotation:note.rotation||0},children:attachedChildren(board,note).map(item=>({item,x:item.x,y:item.y,width:item.width,height:item.height,rotation:item.rotation||0}))};
}
function applyNoteImageTransform(board,note,snapshot,container=get("page")){
    if(!snapshot.children.length)return;
    const old=snapshot.note,scale=note.size/old.size,a=((note.rotation||0)-old.rotation)*Math.PI/180;
    const c=Math.cos(a),sn=Math.sin(a),cx=note.x+note.size/2,cy=note.y+note.size/2;
    for(const child of snapshot.children){
        const n=child.item,dx=(child.x+child.width/2-old.x-old.size/2)*scale,dy=(child.y+child.height/2-old.y-old.size/2)*scale;
        n.width=child.width*scale;n.height=child.height*scale;
        n.x=cx+dx*c-dy*sn-n.width/2;n.y=cy+dx*sn+dy*c-n.height/2;
        n.rotation=child.rotation+(note.rotation||0)-old.rotation;
        const el=container?.children[board.indexOf(n)];
        if(el){el.style.left=n.x+"px";el.style.top=n.y+"px";el.style.width=n.width+"px";el.style.height=n.height+"px";el.style.transform="rotate("+n.rotation+"deg)";const label=el.querySelector(".rotateLabel");if(label)label.textContent=((Math.round(n.rotation)%360+360)%360)+"°";}
    }
}
function inlineNoteImages(board,note){return attachedChildren(board,note).filter(i=>Number.isInteger(i.lineAfter));}
function syncNoteImageLayout(board,note,container=null){
    const images=inlineNoteImages(board,note);
    if(!images.length)return window.stickyTextLayout(note);
    let layout=window.stickyNoteImageLayout(note,images);
    // Expand the square only when necessary to fit all lines plus images.
    for(let i=0;i<5&&layout.requiredSize>note.size;i++){
        note.size=layout.requiredSize;layout=window.stickyNoteImageLayout(note,images);
    }
    const a=(note.rotation||0)*Math.PI/180,c=Math.cos(a),sn=Math.sin(a),cx=note.x+note.size/2,cy=note.y+note.size/2;
    for(const slot of layout.imageSlots){
        const item=slot.item,dx=slot.x+slot.width/2-note.size/2,dy=slot.y+slot.height/2-note.size/2;
        item.width=slot.width;item.height=slot.height;item.x=cx+dx*c-dy*sn-slot.width/2;item.y=cy+dx*sn+dy*c-slot.height/2;
        item.rotation=note.rotation||0;
        const div=container?.children[board.indexOf(item)];
        if(div){div.style.left=item.x+"px";div.style.top=item.y+"px";div.style.width=item.width+"px";div.style.height=item.height+"px";div.style.transform="rotate("+item.rotation+"deg)";}
    }
    const el=container?.children[board.indexOf(note)];
    if(el){el.style.width=note.size+"px";el.style.height=note.size+"px";}
    return layout;
}
function fillImageLineSelector(select,note,chosen,allowFree=false){
    const lines=String(note.text??"").split("\n");
    select.replaceChildren();
    if(allowFree)select.add(new Option("Free placement","free"));
    select.add(new Option("Before line 1","0"));
    lines.forEach((text,i)=>select.add(new Option("After line "+(i+1)+(text.trim()?" — "+text.trim().slice(0,45):" (blank)"),String(i+1))));
    select.value=chosen==="free"&&allowFree?"free":String(Math.max(0,Math.min(lines.length,Number.isInteger(chosen)?chosen:lines.length)));
}
function reorderBoardLayer(board,item,front){
    const parent=attachedParent(board,item);
    if(parent){
        board.splice(board.indexOf(item),1);
        const siblings=attachedChildren(board,parent);
        const pos=front?siblings.reduce((n,s)=>Math.max(n,board.indexOf(s)),board.indexOf(parent)):board.indexOf(parent);
        board.splice(pos+1,0,item);
    }else{
        const group=[item,...attachedChildren(board,item)];
        for(const n of group)board.splice(board.indexOf(n),1);
        if(front)board.push(...group);else board.unshift(...group);
    }
    return board.indexOf(item);
}

// 3. RENDERING
function renderPage() {
    const container = get("page");
    if (!container) return;

    applyBoardWallpaper();
    container.innerHTML = "";
    const num = get("pageNumber");
    if (num) num.textContent = `Board ${currentPage + 1} / ${pages.length}`;

    const board=pages[currentPage];
    for(const note of board)if(isSticky(note)&&inlineNoteImages(board,note).length)syncNoteImageLayout(board,note);
    board.forEach((note, idx) => {
        const div = document.createElement("div");
        const isImage = note.type === "image";
        const isText = note.type === "text";
        const rectangular = isImage || isText;
        div.className = isImage ? "noteItem boardImage" : isText ? "noteItem boardText" : "noteItem";
        if (note.annotation) div.classList.add("boardAnnotation");
        if (selectedIndex === idx) div.classList.add("selected");
        if (isGroupSelected(note)) div.classList.add("multi-selected");

        div.style.cssText = `
            left: ${note.x}px;
            top: ${note.y}px;
            width: ${rectangular ? note.width : note.size}px;
            height: ${rectangular ? note.height : note.size}px;
            background-color: ${rectangular ? "transparent" : note.color};
            transform: rotate(${note.rotation || 0}deg);
            position: absolute;
            touch-action: none;
        `;

        let d = Math.round((note.rotation || 0) % 360);
        if (d < 0) d += 360;

        div.innerHTML = `
            <div class="noteContent"></div>
            <button class="deleteBtn" style="pointer-events: auto;">×</button>
            <div class="resizeHandle" style="pointer-events: auto;"></div>
            <div class="rotateHandle" style="pointer-events: auto;"></div>
            <div class="rotateLabel">${d}°</div>
        `;

        if (isImage) {
            const img = document.createElement("img");
            img.className = "imageContent";
            img.alt = note.name || "Board image";
            img.draggable = false;
            div.querySelector(".noteContent").replaceWith(img);
            resolveMedia(note.source).then(src => { if (img.isConnected) img.src = src; })
                .catch(() => { if (img.isConnected) { img.alt = "Saved image unavailable. Upload it again."; showExportStatus(img.alt); } });
        } else {
            renderTextContent(div, note);
        }
        container.appendChild(div);
        
        setupDrag(div, idx);
        if (isImage) setupImageResize(div, idx);
        else if (isText) setupTextResize(div, idx);
        else setupResize(div, idx);
        setupRotate(div, idx);
        
        const dBtn = div.querySelector(".deleteBtn");
        if(dBtn) {
            dBtn.onclick = (e) => {
                e.stopPropagation();
                const board=pages[currentPage];
                const [removed] = board.splice(idx, 1);
                // Deleting a sticky note keeps its pictures on the board.
                for(const image of attachedChildren(board,removed)){delete image.attachedTo;delete image.lineAfter;}
                clearBoardSelection();
                if (removed.type === "image") removeUnusedGif(removed.source);
                renderPage();
                saveData();
            };
        }
    });

    const la = get("leftArrow");
    const ra = get("rightArrow");
    if (la) la.classList.toggle("disabled", currentPage === 0);
    if (ra) ra.classList.toggle("disabled", currentPage === pages.length - 1);

    if(typeof renderInkOverlay === "function") renderInkOverlay();
    updateZoom();
    syncBoardSelectionUI();
}

function selectNote(idx) {
    leaveGroupSelection();
    selectedIndex = idx;
    document.querySelectorAll(".noteItem").forEach((n, i) => {
        n.classList.toggle("selected", i === idx);
        n.classList.remove("multi-selected");
    });
    
    const panel = get("editPanel");
    if (panel) {
        const item = pages[currentPage][idx];
        const isImage = item.type === "image";
        const isText = item.type === "text";
        get("edit-drawing").hidden = !item.drawing;
        get("addImageToNoteBtn").hidden=!isSticky(item);
        get("noteImageLineControls").hidden=!isSticky(item);
        if(isSticky(item))fillImageLineSelector(get("noteImageLine"),item,undefined);
        get("imagePlacementControls").hidden=!isAttachableImage(item);
        const attached=!!attachedParent(pages[currentPage],item);
        get("imagePlacementStatus").textContent=attached?"Attached to sticky note":"Free on board";
        get("detachImageBtn").hidden=!attached;
        get("attachedImageLineControls").hidden=!attached;
        if(attached)fillImageLineSelector(get("attachedImageLine"),attachedParent(pages[currentPage],item),Number.isInteger(item.lineAfter)?item.lineAfter:"free",true);
        get("editPanelTitle").textContent = item.annotation ? "Edit Annotation" : item.drawing ? "Edit Drawing" : isImage ? "Edit Image" : isText ? "Edit Text Box" : "Edit Note";
        get("noteFields").hidden = isImage;
        get("textFields").hidden = isImage;
        get("fontFields").hidden = isImage;
        get("noteTextColorFields").hidden = isImage;
        get("noteBackgroundFields").hidden = isImage || isText;
        if (!isImage) {
            get("textSize").value = item.fontSize || (isText ? 24 : 16);
            get("fontFamily").value = Object.hasOwn(window.stickyFonts, item.fontFamily) ? item.fontFamily : "Arial";
            get("noteTextColor").value = window.stickyFormatBase(item,"textColor");
        }
        if (!isImage) syncTextFormatControls(item);
        panel.style.display = "flex";
        keepEditPanelOnScreen();
        const editBox = get("noteEditBox");
        const picker = get("colorPicker");
        if(!isImage && editBox) {
            editBox.value = item.text;
            editBox.setSelectionRange(0,0);
        }
        resetSizeSelection();
        if(!isImage && !isText && picker) picker.value = item.color || "#fff740";
        if(typeof annotating !== "undefined" && annotating){panel.style.display="none";updateInkControls();}
    }
    syncBoardSelectionUI();
}

function setupDrag(div, idx) {
    const page=get("page");
    div.addEventListener("pointerdown", e=>{
        if(!e.isPrimary||e.button!==0||e.target.tagName==="BUTTON"||String(e.target.className).includes("Handle"))return;
        e.stopPropagation();
        if (handleGroupPointer(e, idx)) return;
        if (get("editPanel").contains(document.activeElement)) document.activeElement.blur();
        selectNote(idx);
        const board=pages[currentPage],item=board[idx],startX=item.x,startY=item.y;
        const snapshot=imageTransformSnapshot(board,item),r=page.getBoundingClientRect();
        const group=[div,...snapshot.children.map(c=>page.children[board.indexOf(c.item)]).filter(Boolean)];
        group.forEach(el=>el.style.zIndex=1000);
        let moved=false,oldLine=item.lineAfter,wasInline=Number.isInteger(oldLine);
        div.setPointerCapture(e.pointerId);
        const move=ev=>{
            if(ev.pointerId!==e.pointerId)return;
            const dx=(ev.clientX-e.clientX)/zoomLevel,dy=(ev.clientY-e.clientY)/zoomLevel;
            if(!moved&&Math.hypot(dx,dy)<3)return;
            moved=true;if(wasInline)delete item.lineAfter;
            const w=isSticky(item)?item.size:item.width,h=isSticky(item)?item.size:item.height;
            // The menu is an overlay rather than a barrier. Keep at least a small
            // portion visible so any object can be retrieved from a board edge.
            const margin=Math.min(18,w,h);
            item.x=Math.max(margin-w,Math.min(page.clientWidth-margin,startX+dx));
            item.y=Math.max(margin-h,Math.min(page.clientHeight-margin,startY+dy));
            div.style.left=item.x+"px";div.style.top=item.y+"px";
            applyNoteImageTransform(board,item,snapshot,page);
        };
        const stop=ev=>{
            if(ev.pointerId!==e.pointerId)return;
            div.removeEventListener("pointermove",move);
            div.removeEventListener("pointerup",stop);div.removeEventListener("pointercancel",stop);div.removeEventListener("lostpointercapture",stop);
            if(div.hasPointerCapture(e.pointerId))div.releasePointerCapture(e.pointerId);
            group.forEach(el=>el.style.zIndex="");
            if(moved&&wasInline&&ev.type!=="pointerup"){
                item.lineAfter=oldLine;renderPage();selectNote(selectedIndex);
            }
            if(moved&&ev.type==="pointerup"&&isAttachableImage(item)){
                const target=stickyUnderImage(board,item);
                if(attachBoardImage(board,item,target)||wasInline){
                    selectedIndex=board.indexOf(item);renderPage();selectNote(selectedIndex);
                }
            }
            saveData();
        };
        div.addEventListener("pointermove",move);
        for(const type of ["pointerup","pointercancel","lostpointercapture"])div.addEventListener(type,stop);
    });
}

function setupImageResize(div, idx) {
    const handle = div.querySelector(".resizeHandle");
    handle.addEventListener("pointerdown", e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const item = pages[currentPage][idx];
        const startX = e.clientX, startY = e.clientY, w = item.width, h = item.height;
        const angle = (item.rotation || 0) * Math.PI / 180;
        handle.setPointerCapture(e.pointerId);
        const move = ev => {
            if (ev.pointerId !== e.pointerId) return;
            const dx = (ev.clientX - startX) / zoomLevel, dy = (ev.clientY - startY) / zoomLevel;
            const x = dx * Math.cos(angle) + dy * Math.sin(angle), y = -dx * Math.sin(angle) + dy * Math.cos(angle);
            const scale = Math.max((item.annotation?2:30) / Math.max(w,h), Math.min(4000 / Math.max(w,h), 1 + (x*w + y*h)/(w*w+h*h)));
            item.width = w * scale; item.height = h * scale;
            div.style.width = item.width + "px"; div.style.height = item.height + "px";
        };
        const stop = ev => {
            if (ev.pointerId !== e.pointerId) return;
            handle.removeEventListener("pointermove", move);
            for (const type of ["pointerup","pointercancel","lostpointercapture"]) handle.removeEventListener(type, stop);
            if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
            if(Number.isInteger(item.lineAfter)&&attachedParent(pages[currentPage],item)){renderPage();selectNote(selectedIndex);}
            saveData();
        };
        handle.addEventListener("pointermove", move);
        for (const type of ["pointerup","pointercancel","lostpointercapture"]) handle.addEventListener(type, stop);
    });
}

// Text boxes resize independently in each direction, in local rotated coordinates.
function syncTextFormatControls(item) {
    const pressed=(id,values,target)=>{
        const all=values.every(v=>v===target), some=values.some(v=>v===target);
        get(id).setAttribute('aria-pressed',all?'true':some?'mixed':'false');
    };
    for(const [id,key] of [['textBold','bold'],['textItalic','italic'],['textUnderline','underline'],['textStrike','strike']])pressed(id,formatScope(item,key),true);
    const colorValues=formatScope(item,'textColor');
    const uniformColor=colorValues.every(v=>v===colorValues[0]);
    get('noteTextColor').value=colorValues[0];
    get('textColorStatus').textContent=uniformColor?colorValues[0].toUpperCase():'Mixed text colors';
    const familyValues=formatScope(item,'fontFamily');
    const uniformFamily=familyValues.every(v=>v===familyValues[0]);
    get('fontFamily').value=uniformFamily?familyValues[0]:'';
    const highlightValues=formatScope(item,'highlight');
    for(const button of document.querySelectorAll('[data-highlight]')) {
        const color=button.dataset.highlight;
        button.setAttribute('aria-pressed',highlightValues.every(v=>v===color)?'true':highlightValues.some(v=>v===color)?'mixed':'false');
    }
    const highlightUniform=highlightValues.every(v=>v===highlightValues[0]);
    get('highlightStatus').textContent=highlightUniform?(highlightValues[0]?'Highlighted: '+highlightValues[0].toUpperCase():'No highlight'):'Mixed highlighting';
    const alignValues=formatScope(item,'align');
    get('textAlign').value=alignValues.every(v=>v===alignValues[0])?alignValues[0]:'';
    const listValues=formatScope(item,'listStyle');
    pressed('bulletList',listValues,'bullet');pressed('numberList',listValues,'number');
    pressed('checkboxList',listValues.map(v=>isCheckboxStyle(v)?'checkbox':v),'checkbox');
    get('listHint').hidden=false;
    get('listHint').textContent='Lists apply to the selected lines, even if only part of a line is highlighted. With no selection, the entire note is formatted. Tap an active style to remove it. Tap a checkbox on the board to mark it complete.';
}

function renderTextContent(div, item) {
    const content = div.querySelector(".noteContent");
    const layout = isSticky(item) ? syncNoteImageLayout(pages[currentPage],item,get("page")) : window.stickyTextLayout(item);
    if (layout.mixed) {
        content.style.font=layout.font;
        content.style.color=layout.color;
        content.style.paddingTop=layout.top+"px";
        content.style.textAlign="left";
        content.style.lineHeight="normal";
        content.replaceChildren(...layout.rows.map(line=>{
            const row=document.createElement("div");
            row.className="boardTextLine mixedSizeLine";
            row.style.height=line.height+"px";
            if(line.imageGap)return row;
            const add=(seg,x,marker=false)=>{
                const span=document.createElement("span");
                if(marker) span.className="boardListMarker";
                span.textContent=seg.text;
                span.style.font=seg.font;
                span.style.color=seg.color||layout.color;
                span.style.left=x+"px";
                span.style.top=(line.baseline-seg.ascent)+"px";
                span.style.lineHeight=(seg.ascent+seg.descent)+"px";
                if(seg.highlight&&!marker) {span.style.backgroundColor=seg.highlight;span.style.width=seg.width+'px';}
                if(!marker) span.style.textDecoration=[seg.strike?'line-through':'',seg.underline?'underline':''].filter(Boolean).join(' ')||'none';
                row.append(span);
            };
            if(line.marker?.checkbox){
                const marker=line.marker,button=document.createElement("button");
                button.type="button";button.className="boardTaskCheckbox boardListMarker";
                button.dataset.paragraph=String(line.paragraphIndex);
                button.setAttribute("aria-pressed",String(marker.checked));
                button.setAttribute("aria-label",marker.checked?"Uncheck task":"Check task");
                button.title=marker.checked?"Mark incomplete":"Mark complete";
                button.style.left=(line.markerX||0)+"px";
                button.style.top="0px";button.style.width=marker.hitWidth+"px";button.style.height=line.height+"px";
                button.style.color=marker.color||layout.color;button.style.setProperty("--task-box-size",marker.boxSize+"px");
                button.addEventListener("pointerdown",e=>{e.stopPropagation();});
                button.addEventListener("click",e=>{
                    e.stopPropagation();
                    if(!div.isConnected||!pages[currentPage]?.includes(item)||
                        (typeof annotating!=="undefined"&&annotating)||(typeof groupSelectMode!=="undefined"&&groupSelectMode))return;
                    const restoreFocus=document.activeElement===button&&e.detail===0;
                    if(!toggleChecklistParagraph(item,line.paragraphIndex))return;
                    renderTextContent(div,item);
                    if(selectedTextItem()===item)syncTextFormatControls(item);
                    if(restoreFocus)div.querySelector('.boardTaskCheckbox[data-paragraph="'+line.paragraphIndex+'"]')?.focus({preventScroll:true});
                    saveData();
                });
                row.append(button);
            }else if(line.marker) add(line.marker,line.markerX||0,true);
            let x=line.x;
            for(const seg of line.segments) {add(seg,x);x+=seg.width;}
            return row;
        }));
        return;
    }
    content.style.font = layout.font;
    content.style.color = layout.color;
    content.style.paddingTop = layout.top + "px";
    content.style.textAlign = layout.align;
    content.style.lineHeight = layout.lineHeight + "px";
    content.replaceChildren(...layout.rows.map(line => {
        const row = document.createElement("div");
        row.className = "boardTextLine";
        row.style.height = (line.imageGap?line.height:layout.lineHeight) + "px";
        if(line.imageGap)return row;
        if (layout.list) {
            row.style.display = "flex";
            row.style.textAlign = "left";
            const marker = document.createElement("span");
            marker.className = "boardListMarker";
            marker.style.width = layout.indent + "px";
            marker.textContent = line.marker;
            row.append(marker);
        }
        const text = document.createElement("span");
        text.textContent = line.text;
        if (layout.strike) text.style.textDecoration = "line-through";
        row.append(text);
        return row;
    }));
}
function setupTextResize(div, idx) {
    const handle = div.querySelector(".resizeHandle");
    handle.addEventListener("pointerdown", e => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const item = pages[currentPage][idx];
        const startX = e.clientX, startY = e.clientY, w = item.width, h = item.height;
        const angle = (item.rotation || 0) * Math.PI / 180;
        handle.setPointerCapture(e.pointerId);
        const move = ev => {
            if (ev.pointerId !== e.pointerId) return;
            const dx = (ev.clientX - startX) / zoomLevel, dy = (ev.clientY - startY) / zoomLevel;
            item.width = Math.max(60, Math.min(4000, w + dx * Math.cos(angle) + dy * Math.sin(angle)));
            item.height = Math.max(35, Math.min(4000, h - dx * Math.sin(angle) + dy * Math.cos(angle)));
            div.style.width = item.width + "px";
            div.style.height = item.height + "px";
            renderTextContent(div, item);
        };
        const stop = ev => {
            if (ev.pointerId !== e.pointerId) return;
            handle.removeEventListener("pointermove", move);
            for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) handle.removeEventListener(type, stop);
            if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
            saveData();
        };
        handle.addEventListener("pointermove", move);
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) handle.addEventListener(type, stop);
    });
}

function setupResize(div, idx) {
    const h = div.querySelector(".resizeHandle");
    if(!h) return;
    const start = (e) => {
        e.preventDefault(); e.stopPropagation();
        const board=pages[currentPage],item=board[idx],snapshot=imageTransformSnapshot(board,item);
        const move = (me) => {
            const mp = getPos(me);
            const rect = div.getBoundingClientRect();
            const ns = Math.max(60, (mp.x - rect.left) / zoomLevel);
            div.style.width = div.style.height = ns + "px";
            item.size = ns;
            applyNoteImageTransform(board,item,snapshot);
            renderTextContent(div, pages[currentPage][idx]);
        };
        const stop = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("touchmove", move);
            saveData();
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("touchmove", move, { passive: false });
        window.addEventListener("mouseup", stop, { once: true });
        window.addEventListener("touchend", stop, { once: true });
    };
    h.addEventListener("mousedown", start);
    h.addEventListener("touchstart", start, { passive: false });
}

function setupRotate(div, idx) {
    const h = div.querySelector(".rotateHandle");
    const l = div.querySelector(".rotateLabel");
    if(!h) return;
    const start = (e) => {
        e.preventDefault(); e.stopPropagation();
        const board=pages[currentPage],item=board[idx],snapshot=imageTransformSnapshot(board,item);
        const move = (me) => {
            const mp = getPos(me);
            const r = div.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const ang = Math.atan2(mp.y - cy, mp.x - cx) * 180 / Math.PI + 90;
            div.style.transform = `rotate(${ang}deg)`;
            item.rotation = ang;
            applyNoteImageTransform(board,item,snapshot);
            let d = Math.round(ang % 360);
            if(l) l.innerText = (d < 0 ? d + 360 : d) + "°";
        };
        const stop = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("touchmove", move);
            saveData();
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("touchmove", move, { passive: false });
        window.addEventListener("mouseup", stop, { once: true });
        window.addEventListener("touchend", stop, { once: true });
    };
    h.addEventListener("mousedown", start);
    h.addEventListener("touchstart", start, { passive: false });
}

// Floating editor: viewport-relative movement, independent of board zoom.
let editPanelPosition = null;
let editPanelDrag = null;

function keepEditPanelOnScreen(position = editPanelPosition) {
    const panel = get("editPanel");
    const board = get("boardContainer");
    if (!panel || !board || !panel.getClientRects().length) return;
    const bounds = board.getBoundingClientRect();
    const rect = panel.getBoundingClientRect();
    const width = Math.min(bounds.width, document.documentElement.clientWidth - bounds.left);
    const height = Math.min(bounds.height, document.documentElement.clientHeight - bounds.top);
    const margin = 8;
    const left = Math.max(margin, Math.min(position ? position.x : rect.left - bounds.left,
        width - rect.width - margin));
    const top = Math.max(margin, Math.min(position ? position.y : rect.top - bounds.top,
        height - rect.height - margin));
    panel.style.right = "auto";
    panel.style.left = left + "px";
    panel.style.top = top + "px";
    editPanelPosition = { x: left, y: top };
}

function setupEditPanelDrag() {
    const panel = get("editPanel");
    const handle = get("editPanelHandle");
    const board = get("boardContainer");
    if (!panel || !handle || !board) return;

    handle.addEventListener("pointerdown", (e) => {
        if (!e.isPrimary || e.button !== 0 || editPanelDrag) return;
        const rect = panel.getBoundingClientRect();
        editPanelDrag = { id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top };
        handle.setPointerCapture(e.pointerId);
        panel.classList.add("is-dragging");
        e.preventDefault();
    });

    handle.addEventListener("pointermove", (e) => {
        if (!editPanelDrag || editPanelDrag.id !== e.pointerId) return;
        const bounds = board.getBoundingClientRect();
        keepEditPanelOnScreen({
            x: e.clientX - bounds.left - editPanelDrag.x,
            y: e.clientY - bounds.top - editPanelDrag.y
        });
    });

    const endDrag = (e) => {
        if (!editPanelDrag || editPanelDrag.id !== e.pointerId) return;
        editPanelDrag = null;
        panel.classList.remove("is-dragging");
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    };
    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);
    handle.addEventListener("lostpointercapture", endDrag);
    const grip = get("editPanelResize");
    let resizing = null;
    function resizePanel(w, h) {
        const bounds = board.getBoundingClientRect();
        const rect = panel.getBoundingClientRect();
        const maxW = Math.max(1, Math.min(bounds.right, document.documentElement.clientWidth) - rect.left - 8);
        const maxH = Math.max(1, Math.min(bounds.bottom, document.documentElement.clientHeight) - rect.top - 8);
        panel.style.width = Math.max(Math.min(200, maxW), Math.min(w, maxW)) + "px";
        panel.style.height = Math.max(Math.min(150, maxH), Math.min(h, maxH)) + "px";
        keepEditPanelOnScreen();
    }
    grip.addEventListener("pointerdown", e => {
        if (!e.isPrimary || e.button !== 0 || resizing || editPanelDrag) return;
        e.preventDefault(); e.stopPropagation();
        const rect = panel.getBoundingClientRect();
        resizing = {id:e.pointerId, x:e.clientX, y:e.clientY, w:rect.width, h:rect.height};
        grip.setPointerCapture(e.pointerId);
        panel.classList.add("is-resizing");
    });
    grip.addEventListener("pointermove", e => {
        if (!resizing || resizing.id !== e.pointerId) return;
        resizePanel(resizing.w + e.clientX - resizing.x, resizing.h + e.clientY - resizing.y);
    });
    const endResize = e => {
        if (!resizing || resizing.id !== e.pointerId) return;
        resizing = null;
        panel.classList.remove("is-resizing");
        if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId);
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) grip.addEventListener(type, endResize);
    grip.addEventListener("keydown", e => {
        const delta = {ArrowLeft:[-20,0], ArrowRight:[20,0], ArrowUp:[0,-20], ArrowDown:[0,20]}[e.key];
        if (!delta) return;
        e.preventDefault();
        const rect = panel.getBoundingClientRect();
        resizePanel(rect.width + delta[0], rect.height + delta[1]);
    });
    window.addEventListener("resize", () => keepEditPanelOnScreen());
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", () => keepEditPanelOnScreen());
    }
}

// Board backgrounds are independent of sticky-note colors and the floating editor.
const wallpaperPresets = [
    {id:"white", name:"White", color:"#ffffff"},
    {id:"cream", name:"Warm Cream", color:"#faf0dc"},
    {id:"blue", name:"Sky Blue", color:"#dbeafe"},
    {id:"sage", name:"Soft Sage", color:"#dce9db"},
    {id:"lavender", name:"Lavender", color:"#e9e1fa"},
    {id:"pink", name:"Blush Pink", color:"#f9e1e6"},
    {id:"grid", name:"Graph Paper", color:"#fcfdff", image:"linear-gradient(#cbd8e7 1px, transparent 1px), linear-gradient(90deg, #cbd8e7 1px, transparent 1px)", size:"24px 24px", repeat:"repeat"},
    {id:"cork", name:"Cork Board", color:"#c99969", image:"linear-gradient(125deg, #e0b789, #bd8855)"},
    {id:"sunrise", name:"Sunrise", color:"#f6dfd3", image:"linear-gradient(135deg, #fff0bd, #f5c9d7 55%, #d6d8fa)"},
    {id:"slate", name:"Dark Slate", color:"#344155"}
];
let wallpaperLoading = false;
let exportingBoard = false;
let exportStatusTimer;
function isGifWallpaper(value) { return typeof value === "string" && (value.startsWith("gif:") || value.startsWith("data:image/gif")); }
function showExportStatus(message) {
    const el = get("exportStatus"); clearTimeout(exportStatusTimer);
    el.textContent = message; el.hidden = !message;
}
// Store original animated GIF files in IndexedDB, not a canvas snapshot.
// The small reference in localStorage keeps the existing per-board format.
const gifURLs = new Map();
const gifPending = new Map();
let gifDBPromise;
function openGifDB() {
    if (!gifDBPromise) gifDBPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open("stickyBoardWallpaperFiles", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("gifs");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("Wallpaper storage blocked"));
    });
    return gifDBPromise;
}
async function saveGif(file, isGif = true) {
    const key = (isGif ? "gif:" : "image:") + Date.now() + "-" + Math.random().toString(36).slice(2);
    try {
        const db = await openGifDB();
        await new Promise((resolve, reject) => {
            const tx = db.transaction("gifs", "readwrite");
            tx.objectStore("gifs").put(file, key);
            tx.oncomplete = resolve;
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
        gifURLs.set(key, URL.createObjectURL(file));
        return key;
    } catch (e) {
        // A small GIF can still be saved if IndexedDB is unavailable.
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }
}
function mediaKeyUsed(key) { return clipboardUsesMedia(key) || boardWallpapers.includes(key) || pages.some(items => items.some(item => item.type === "image" && item.source === key)); }
function removeUnusedGif(key) {
    if (typeof key !== "string" || !/^(gif|image):/.test(key) || mediaKeyUsed(key)) return;
    if (gifURLs.has(key)) URL.revokeObjectURL(gifURLs.get(key));
    gifURLs.delete(key);
    openGifDB().then(db => db.transaction("gifs", "readwrite").objectStore("gifs").delete(key)).catch(() => {});
}
function loadGif(key) {
    if (gifURLs.has(key)) return Promise.resolve(gifURLs.get(key));
    if (!gifPending.has(key)) {
        const pending = openGifDB().then(db => new Promise((resolve, reject) => {
            const request = db.transaction("gifs", "readonly").objectStore("gifs").get(key);
            request.onsuccess = () => request.result ? resolve(request.result) : reject(new Error("GIF not found"));
            request.onerror = () => reject(request.error);
        })).then(blob => {
            if (!mediaKeyUsed(key)) throw new Error("Image no longer used");
            const url = URL.createObjectURL(blob);
            gifURLs.set(key, url);
            return url;
        }).finally(() => gifPending.delete(key));
        gifPending.set(key, pending);
    }
    return gifPending.get(key);
}
function resolveMedia(key) { return /^(gif|image):/.test(key) ? loadGif(key) : Promise.resolve(key); }
function boardHasGif(index = currentPage) { return isGifWallpaper(boardWallpapers[index]) || pages[index].some(item => item.type === "image" && item.isGif); }
function refreshDownloadLabel() { if (!exportingBoard) get("downloadBtn").textContent = boardHasGif() ? "Download Board (GIF)" : "Download Board"; }
function validateGif(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Invalid GIF")); };
        img.src = url;
    });
}
function wallpaperDesign(value) {
    if (typeof value === "string" && value.startsWith("gif:")) {
        const url = gifURLs.get(value);
        return {color:"#ffffff", image:url ? `url("${url}")` : "none"};
    }
    if (typeof value === "string" && /^data:image\/(jpeg|gif);base64,/.test(value)) {
        return {color:"#ffffff", image:`url("${value}")`};
    }
    return wallpaperPresets.find(p => p.id === value) || wallpaperPresets[0];
}
function paintWallpaper(el, design) {
    el.style.backgroundColor = design.color;
    el.style.backgroundImage = design.image || "none";
    el.style.backgroundSize = design.size || "cover";
    el.style.backgroundRepeat = design.repeat || "no-repeat";
    el.style.backgroundPosition = "center";
}
function applyBoardWallpaper() {
    const value = boardWallpapers[currentPage] || "white";
    const design = wallpaperDesign(value);
    paintWallpaper(get("page"), design);
    if (value.startsWith("gif:") && !gifURLs.has(value)) {
        loadGif(value).then(() => {
            if (boardWallpapers[currentPage] === value) paintWallpaper(get("page"), wallpaperDesign(value));
        }).catch(() => {
            if (boardWallpapers[currentPage] === value) setWallpaperStatus("Saved GIF unavailable. Please upload it again.");
        });
    }
    // Fill the area outside the page when zoomed out.
    get("boardContainer").style.backgroundColor = design.color;
    document.querySelectorAll(".wallpaperOption").forEach(btn => {
        btn.setAttribute("aria-pressed", String(btn.dataset.wallpaper === value));
    });
    refreshDownloadLabel();
    get("uploadWallpaperBtn").textContent = (value.startsWith("data:image/") || value.startsWith("gif:")) ? "Replace image or GIF" : "Upload image or GIF";
}
function setWallpaperStatus(message) { get("wallpaperStatus").textContent = message; }
function persistWallpapers(next) {
    try { localStorage.setItem(WALLPAPER_KEY, JSON.stringify(next)); return true; }
    catch (e) { return false; }
}
function changeWallpaper(value, targetBoard = currentPage) {
    const next = boardWallpapers.slice();
    const previous = next[targetBoard];
    next[targetBoard] = value;
    if (!persistWallpapers(next)) {
        setWallpaperStatus("Could not save wallpaper. Browser storage may be full or blocked. Try a smaller image or a preset.");
        return false;
    }
    boardWallpapers = next;
    applyBoardWallpaper();
    removeUnusedGif(previous);
    setWallpaperStatus("Wallpaper saved for this board.");
    return true;
}
function setWallpaperMenu(open, focus = false) {
    get("wallpaperMenu").hidden = !open;
    get("wallpaperBtn").setAttribute("aria-expanded", String(open));
    if (open && !wallpaperLoading) setWallpaperStatus("");
    if (focus) get("wallpaperBtn").focus();
}
function prepareWallpaperImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
                const ctx = canvas.getContext("2d");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                const data = canvas.toDataURL("image/jpeg", .82);
                if (!data.startsWith("data:image/jpeg;base64,")) throw new Error("Image encoding failed");
                resolve(data);
            } catch (e) { reject(e); }
            finally { URL.revokeObjectURL(url); }
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Invalid image")); };
        img.src = url;
    });
}
function setupWallpaperMenu() {
    const options = get("wallpaperOptions");
    wallpaperPresets.forEach(preset => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wallpaperOption";
        btn.dataset.wallpaper = preset.id;
        btn.setAttribute("aria-pressed", "false");
        const swatch = document.createElement("span");
        swatch.className = "wallpaperSwatch";
        swatch.setAttribute("aria-hidden", "true");
        paintWallpaper(swatch, preset);
        btn.append(swatch, document.createTextNode(preset.name));
        btn.addEventListener("click", () => changeWallpaper(preset.id));
        options.appendChild(btn);
    });
    get("wallpaperBtn").addEventListener("click", () => setWallpaperMenu(get("wallpaperMenu").hidden));
    get("closeWallpaperBtn").addEventListener("click", () => setWallpaperMenu(false, true));
    document.addEventListener("pointerdown", e => {
        if (!get("wallpaperControl").contains(e.target)) setWallpaperMenu(false);
    });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !get("wallpaperMenu").hidden) setWallpaperMenu(false, true);
    });
    const input = get("wallpaperFile");
    get("uploadWallpaperBtn").addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
        const file = input.files[0];
        input.value = "";
        if (!file || wallpaperLoading) return;
        const target = currentPage;
        const targetNotes = pages[target];
        const startingValue = boardWallpapers[target];
        wallpaperLoading = true;
        get("uploadWallpaperBtn").disabled = true;
        setWallpaperStatus("Preparing image…");
        try {
            const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 6).arrayBuffer()));
            const isGif = /^GIF8[79]a$/.test(header);
            if (!isGif && !/^image\/(png|jpeg|webp|bmp|x-ms-bmp)$/.test(file.type) && !/\.(png|jpe?g|webp|bmp)$/i.test(file.name)) throw new Error("Unsupported image");
            if (file.size > 30 * 1024 * 1024) { setWallpaperStatus("Choose an image smaller than 30 MB."); return; }
            let data;
            if (isGif) {
                const gif = file.type === "image/gif" ? file : new Blob([file], {type:"image/gif"});
                await validateGif(gif);
                data = await saveGif(gif);
            } else {
                data = await prepareWallpaperImage(file);
            }
            const index = pages.indexOf(targetNotes);
            if (index === -1 || boardWallpapers[index] !== startingValue) { removeUnusedGif(data); return; }
            if (!changeWallpaper(data, index)) removeUnusedGif(data);
        } catch (e) { setWallpaperStatus("Could not open this image. Try a GIF, PNG, JPG or WebP file."); }
        finally { wallpaperLoading = false; get("uploadWallpaperBtn").disabled = false; }
    });
}
function inspectImage(file) {
    return new Promise((resolve,reject) => {
        const url = URL.createObjectURL(file), img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve({width:img.naturalWidth,height:img.naturalHeight}); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("This image format could not be opened by your browser.")); };
        img.src = url;
    });
}
function setupBoardImageUpload() {
    const input = get("boardImageFile"), button = get("addImageBtn");
    let uploadNote=null,uploadLine=null;
    const noteButton=get("addImageToNoteBtn");
    button.addEventListener("click", () => {uploadNote=null;uploadLine=null;input.click();});
    noteButton.addEventListener("click", () => {
        const note=pages[currentPage][selectedIndex];if(!isSticky(note)||button.disabled)return;
        uploadNote=note;uploadLine=Number(get("noteImageLine").value);input.click();
    });
    get("detachImageBtn").addEventListener("click",()=>{
        const board=pages[currentPage],item=board[selectedIndex];
        if(!isAttachableImage(item))return;
        delete item.attachedTo;delete item.lineAfter;renderPage();saveData();selectNote(selectedIndex);
    });
    get("attachedImageLine").addEventListener("change",e=>{
        const board=pages[currentPage],item=board[selectedIndex],parent=attachedParent(board,item);
        if(!parent)return;
        if(e.target.value==="free")delete item.lineAfter;else item.lineAfter=Number(e.target.value);
        renderPage();saveData();selectNote(selectedIndex);
    });
    input.addEventListener("change", async () => {
        const files = [...input.files]; input.value = "";
        if (!files.length || button.disabled) return;
        const target = pages[currentPage],parent=target.includes(uploadNote)?uploadNote:null,line=uploadLine;
        uploadNote=null;uploadLine=null;button.disabled = true;noteButton.disabled=true;
        let added = 0, errors = [];
        for (const original of files) {
            let key, item;
            try {
                if (original.size > 30 * 1024 * 1024) throw new Error("Choose an image smaller than 30 MB.");
                const header = String.fromCharCode(...new Uint8Array(await original.slice(0,6).arrayBuffer()));
                const isGif = /^GIF8[79]a$/.test(header);
                const file = isGif && original.type !== "image/gif" ? new Blob([original], {type:"image/gif"}) : original;
                const dimensions = await inspectImage(file);
                if (!dimensions.width || !dimensions.height) throw new Error("Invalid image size.");
                key = await saveGif(file, isGif);
                if (!pages.includes(target)) { removeUnusedGif(key); break; }
                const page = get("page"), fit = Math.min(1, 280/dimensions.width, 280/dimensions.height, Math.max(40,page.clientWidth-40)/dimensions.width, Math.max(40,page.clientHeight-80)/dimensions.height);
                item = {type:"image", source:key, isGif, name:original.name, width:dimensions.width*fit, height:dimensions.height*fit, x:Math.max(0,Math.min(100+added*18,page.clientWidth-dimensions.width*fit)), y:Math.max(0,Math.min(160+added*18,page.clientHeight-dimensions.height*fit)), rotation:0};
                target.push(item);
                if(parent&&target.includes(parent)){
                    const fitInside=Math.min(1,parent.size*.58/item.width,parent.size*.58/item.height);
                    item.width*=fitInside;item.height*=fitInside;
                    const a=(parent.rotation||0)*Math.PI/180;
                    const offset=Math.min(parent.size*.12,added*6);
                    item.x=parent.x+parent.size/2+offset*Math.cos(a)-offset*Math.sin(a)-item.width/2;
                    item.y=parent.y+parent.size/2+offset*Math.sin(a)+offset*Math.cos(a)-item.height/2;
                    item.rotation=parent.rotation||0;
                    attachBoardImage(target,item,parent);
                    if(Number.isInteger(line)){item.lineAfter=line;syncNoteImageLayout(target,parent);}
                }
                try { saveData(); } catch(e) { target.splice(target.indexOf(item),1); throw new Error("Browser storage is full or unavailable."); }
                added++;
                if (pages[currentPage] === target) { selectedIndex=target.indexOf(item); renderPage(); selectNote(selectedIndex); }
            } catch(e) { if (key) removeUnusedGif(key); errors.push(original.name + ": " + e.message); }
        }
        button.disabled = false;noteButton.disabled=false;
        showExportStatus(errors.length ? errors.join(" • ") : added ? `${added === 1 ? "Image" : added+" images"} added and saved.` : "");
        exportStatusTimer = setTimeout(()=>showExportStatus(""),7000);
    });
}
function clearBoardSelection() {
    leaveGroupSelection();
    selectedIndex = null;
    resetSizeSelection();
    get("editPanel").style.display = "none";
    setWallpaperMenu(false);
    syncBoardSelectionUI();
}

// 5. GLOBAL INITIALIZATION
document.addEventListener("DOMContentLoaded", () => {
    // Click supports both mouse and touch, including hybrid touchscreen laptops.
    const clickEvent = "click";
    setupEditPanelDrag();
    setupWallpaperMenu();
    setupBoardImageUpload();

    // Helper to safely attach events
    const safeBind = (id, event, fn) => {
        const el = get(id);
        if (el) el.addEventListener(event, fn);
    };

    safeBind("addPageBtn", clickEvent, () => {
        if(typeof annotating !== "undefined" && annotating)setAnnotating(false);
        clearBoardSelection();
        pages.push([]);
        boardWallpapers.push("white");
        persistWallpapers(boardWallpapers);
        currentPage = pages.length - 1;
        renderPage();
        saveData();
    });

    safeBind("deletePageBtn", clickEvent, () => {
        if (pages.length > 1) {
            if(typeof annotating !== "undefined" && annotating)setAnnotating(false);
            clearBoardSelection();
            const [removedItems] = pages.splice(currentPage, 1);
            for (const item of removedItems) if (item.type === "image") removeUnusedGif(item.source);
            const [removedWallpaper] = boardWallpapers.splice(currentPage, 1);
            persistWallpapers(boardWallpapers);
            removeUnusedGif(removedWallpaper);
            currentPage = Math.max(0, currentPage - 1);
            renderPage();
            saveData();
        } else {
            alert("Cannot delete the only board!");
        }
    });

    safeBind("backBtn", clickEvent, () => {
        if(typeof annotating !== "undefined" && annotating)setAnnotating(false);
        clearBoardSelection();
        const container = get("boardContainer");
        const cover = get("coverScreen");
        if(container) container.style.display = "none";
        if(cover) cover.style.display = "flex";
    });

    safeBind("addNoteBtn", clickEvent, () => {
        // Notes spawn at y:100, which should be safely below a 70px top bar
        pages[currentPage].push({ text: "New Note", x: 100, y: 100, size: 150, color: "#fff740", textColor: "#000000", fontFamily: "Arial", fontSize: 16, rotation: 0 });
        renderPage();
        selectNote(pages[currentPage].length - 1);
    });

    safeBind("addTextBtn", clickEvent, () => {
        const page = get("page");
        const width = Math.min(300, Math.max(60, page.clientWidth - 32));
        const height = 110;
        const top = (topBar.getBoundingClientRect().bottom - page.getBoundingClientRect().top) / zoomLevel + 18;
        const x = Math.max(0, Math.min(100, page.clientWidth - width));
        const y = Math.max(0, Math.min(Math.max(100, top), page.clientHeight - height - 10));
        pages[currentPage].push({type:"text", text:"New Text", x, y, width, height, color:"#000000", fontSize:24, align:"left", bold:false, rotation:0});
        selectedIndex = pages[currentPage].length - 1;
        renderPage();
        selectNote(selectedIndex);
        // Edit immediately in the existing draggable panel.
        get("noteEditBox").focus();
        get("noteEditBox").select();
    });

    const mixedFont=new Option('Mixed fonts','');
    mixedFont.disabled=true;
    get('fontFamily').add(mixedFont);
    for (const [name, family] of Object.entries(window.stickyFonts)) {
        const option = new Option(name, name);
        option.style.fontFamily = family;
        get("fontFamily").add(option);
    }
    function updateTextStyle(property, value) {
        const item = pages[currentPage][selectedIndex];
        if (selectedIndex === null || !item || item.type === "image") return;
        if (property === "align" && !["left","center","right"].includes(value)) return;
        if(formatKeys.includes(property))applyScopedFormat(item,property,value);else item[property] = value;
        syncTextFormatControls(item);
        const div = get("page").children[selectedIndex];
        if (div) renderTextContent(div, item);
        saveData();
    }
    // The native picker can retain focus after opening; capture the target before it opens.
    // Ignore late picker events if the selected note or text range has changed.
    let textColorContext=null;
    const rememberColorTarget=()=>{
        if(document.activeElement===get('noteEditBox'))captureSizeSelection();
        textColorContext={item:selectedTextItem(),range:sizeSelection};
    };
    safeBind('noteTextColor','pointerdown',rememberColorTarget);
    safeBind('noteTextColor','focus',rememberColorTarget);
    const changeTextColor=e=>{
        const item=selectedTextItem();
        if(!item || (textColorContext && (textColorContext.item!==item || textColorContext.range!==sizeSelection)))return;
        const color=e.target.value.toLowerCase();
        if(/^#[0-9a-f]{6}$/.test(color))updateTextStyle('textColor',color);
    };
    safeBind('noteTextColor','input',changeTextColor);
    safeBind('noteTextColor','change',changeTextColor);
    let fontContext=null;
    const rememberFontTarget=()=>{
        if(document.activeElement===get('noteEditBox'))captureSizeSelection();
        fontContext={item:selectedTextItem(),range:sizeSelection};
    };
    safeBind('fontFamily','pointerdown',rememberFontTarget);
    safeBind('fontFamily','focus',rememberFontTarget);
    safeBind('fontFamily','change',e=>{
        const item=selectedTextItem();
        if(!item || (fontContext && (fontContext.item!==item || fontContext.range!==sizeSelection)))return;
        if(Object.hasOwn(window.stickyFonts,e.target.value))updateTextStyle('fontFamily',e.target.value);
    });
    function setTextSize(e, commit) {
        const item = pages[currentPage][selectedIndex];
        if (!item || item.type === "image") return;
        // A change event can arrive after another note was selected. Never apply it to that note.
        if (!commit) sizeEditContext={item,range:sizeSelection};
        else {
            const context=sizeEditContext; sizeEditContext=null;
            if (!context || context.item!==item || context.range!==sizeSelection) return;
        }
        if (!commit && (!e.target.value || !e.target.validity.valid)) return;
        const size = Math.max(8, Math.min(144, Math.round(Number(e.target.value) || (item.type === "text" ? 24 : 16))));
        if (commit) e.target.value = size;
        const range=sizeSelection?.item===item ? sizeSelection : null;
        if (range && range.end>range.start) {
            const sizes=expandedSizes(item);
            sizes.fill(size,range.start,range.end);
            storeSizes(item,sizes);
        } else {
            item.fontSize=size;
            delete item.sizeRuns;
        }
        const div=get("page").children[selectedIndex];
        if(div) renderTextContent(div,item);
        saveData();
        syncSizeScope(false);
    }
    const noteBox=get("noteEditBox");
    for(const type of ["select","selectionchange","keyup","pointerup","touchend","focus"]) {
        noteBox.addEventListener(type,()=>{if(document.activeElement===noteBox) captureSizeSelection();});
    }
    document.addEventListener("selectionchange",()=>{if(document.activeElement===noteBox) captureSizeSelection();});
    noteBox.addEventListener("blur",captureSizeSelection);
    for(const id of ['textSize','textBold','textItalic','textUnderline','textStrike','indentMore','indentLess','bulletList','numberList','checkboxList','highlightColor','applyHighlight','clearHighlight']) {
        safeBind(id,'pointerdown',()=>{if(document.activeElement===noteBox)captureSizeSelection();});
    }
    for(const button of document.querySelectorAll('[data-highlight]')) {
        button.addEventListener('pointerdown',()=>{if(document.activeElement===noteBox)captureSizeSelection();});
        button.addEventListener('click',()=>{
            get('highlightColor').value=button.dataset.highlight;
            updateTextStyle('highlight',button.dataset.highlight);
        });
    }
    safeBind('applyHighlight','click',()=>updateTextStyle('highlight',get('highlightColor').value.toLowerCase()));
    safeBind('clearHighlight','click',()=>updateTextStyle('highlight',''));
    safeBind("wholeTextSize","click",()=>{
        const end=noteBox.selectionEnd; noteBox.setSelectionRange(end,end);
        sizeSelection=null; syncSizeScope();
    });
    noteBox.addEventListener("beforeinput",e=>{
        pendingTextEdit={item:selectedTextItem(),text:noteBox.value,start:noteBox.selectionStart,end:noteBox.selectionEnd,type:e.inputType};
    });
    safeBind("textSize", "input", e => setTextSize(e, false));
    safeBind("textSize", "change", e => setTextSize(e, true));
    safeBind("textAlign", "change", e => updateTextStyle("align", e.target.value));
    for (const [id, property] of [["textBold", "bold"], ["textItalic", "italic"], ["textUnderline","underline"], ["textStrike", "strike"]]) {
        safeBind(id, "click", () => {
            const item = pages[currentPage][selectedIndex];
            if (!item || item.type === "image") return;
            const active = formatScope(item,property).every(v=>v===true);
            updateTextStyle(property, !active);
        });
    }
    function indentCurrentLines(delta){
        const item=selectedTextItem();
        if(!item)return;
        const start=noteBox.selectionStart,end=noteBox.selectionEnd;
        changeParagraphIndent(item,start,end,delta);
        const div=get("page").children[selectedIndex];
        if(div)renderTextContent(div,item);
        syncTextFormatControls(item);saveData();
        noteBox.focus();noteBox.setSelectionRange(start,end);
    }
    safeBind("indentMore","click",()=>indentCurrentLines(1));
    safeBind("indentLess","click",()=>indentCurrentLines(-1));
    noteBox.addEventListener("keydown",e=>{
        if(e.isComposing)return;
        if(e.key==="Tab"&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
            e.preventDefault();indentCurrentLines(e.shiftKey?-1:1);
        }else if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key==="Enter"){
            const item=selectedTextItem();
            if(item&&toggleChecklistParagraph(item,item.text.slice(0,noteBox.selectionStart).split("\n").length-1)){
                e.preventDefault();
                const div=get("page").children[selectedIndex];if(div)renderTextContent(div,item);
                syncTextFormatControls(item);saveData();
            }
        }else if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==="u"){
            e.preventDefault();captureSizeSelection();
            const item=selectedTextItem();
            if(item)updateTextStyle("underline",!formatScope(item,"underline").every(v=>v===true));
        }
    });
    for (const [id, style] of [["bulletList", "bullet"], ["numberList", "number"], ["checkboxList", "checkbox"]]) {
        safeBind(id, "click", () => {
            const item = pages[currentPage][selectedIndex];
            if (!item || item.type === "image") return;
            updateTextStyle("listStyle", formatScope(item,"listStyle").every(v=>style==="checkbox"?isCheckboxStyle(v):v===style) ? "none" : style);
            keepEditPanelOnScreen();
        });
    }

    safeBind("leftArrow", clickEvent, () => {
        if (currentPage > 0) { if(typeof annotating !== "undefined" && annotating)setAnnotating(false); clearBoardSelection(); currentPage--; renderPage(); }
    });

    safeBind("rightArrow", clickEvent, () => {
        if (currentPage < pages.length - 1) { if(typeof annotating !== "undefined" && annotating)setAnnotating(false); clearBoardSelection(); currentPage++; renderPage(); }
    });

    safeBind("zoomInBtn", "click", () => { zoomLevel = Math.min(zoomLevel + 0.1, 3); updateZoom(); });
    safeBind("zoomOutBtn", "click", () => { zoomLevel = Math.max(zoomLevel - 0.1, 0.25); updateZoom(); });

    safeBind("noteEditBox", "input", (e) => {
        if (selectedIndex !== null && pages[currentPage][selectedIndex].type !== "image") {
            const item=pages[currentPage][selectedIndex];
            replaceItemText(item,e.target.value,pendingTextEdit);
            if(isSticky(item))fillImageLineSelector(get("noteImageLine"),item,Number(get("noteImageLine").value));
            pendingTextEdit=null;
            sizeSelection=null;
            const div=get("page").children[selectedIndex];
            if(div) renderTextContent(div,item);
            syncSizeScope(); captureSizeSelection();
            saveData();
        }
    });

    safeBind("colorPicker", "input", (e) => {
        if (selectedIndex !== null && !["image","text"].includes(pages[currentPage][selectedIndex].type)) {
            pages[currentPage][selectedIndex].color = e.target.value;
            renderPage();
            saveData();
        }
    });

    safeBind("openBoardBtn", "click", () => {
        const cover = get("coverScreen");
        const board = get("boardContainer");
        if(cover) cover.style.display = "none";
        if(board) board.style.display = "block";
        renderPage();
    });

    safeBind("page", "click", (e) => {
        if (e.target.id === "page") {
            recordTextBoxPastePoint(e);
            clearBoardSelection();
        }
    });

    safeBind("downloadBtn", "click", async () => {
        if (exportingBoard) return;
        const page = get("page"), button = get("downloadBtn");
        const value = boardWallpapers[currentPage] || "white";
        const snapshot = {wallpaper:value, design:wallpaperDesign(value), notes:pages[currentPage].map(n=>({...n})), width:page.clientWidth, height:page.clientHeight, boardNumber:currentPage+1, source:null, progress:showExportStatus};
        if (!snapshot.width || !snapshot.height) return;
        exportingBoard = true; button.disabled = true; button.textContent = "Preparing download…";
        showExportStatus("Preparing board…");
        try {
            if (value.startsWith("gif:")) snapshot.source = await loadGif(value);
            else if (value.startsWith("data:image/")) snapshot.source = value;
            await Promise.all(snapshot.notes.filter(n => n.type === "image").map(async n => { n.source = await resolveMedia(n.source); }));
            const format = await window.exportStickyBoard(snapshot);
            showExportStatus(format === "gif" ? "GIF download created." : "PNG download created.");
        } catch(err) { console.error(err); showExportStatus("Download failed: " + (err.message || "Try a smaller wallpaper.")); }
        finally {
            exportingBoard = false; button.disabled = false;
            refreshDownloadLabel();
            exportStatusTimer = setTimeout(()=>showExportStatus(""),6000);
        }
    });

// --- LAYER PANEL TOUCH & CLICK SUPPORT ---
const layerActions = {
    front: () => {const board=pages[currentPage];selectedIndex=reorderBoardLayer(board,board[selectedIndex],true);},
    back: () => {const board=pages[currentPage];selectedIndex=reorderBoardLayer(board,board[selectedIndex],false);}
};

const bindLayerBtn = (id, actionKey) => {
    const btn = get(id);
    if (!btn) return;

    // Use pointerup for immediate response on touch without "ghost clicks"
    btn.addEventListener("pointerup", (e) => {
        if (selectedIndex === null) return;
        e.preventDefault();
        
        layerActions[actionKey]();
        
        renderPage();
        saveData();
    });
};

bindLayerBtn("frontBtn", "front");
bindLayerBtn("backBtnLayer", "back");

    renderPage();
});
