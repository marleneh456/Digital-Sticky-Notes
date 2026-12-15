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

// 3. RENDERING
function renderPage() {
    const container = get("page");
    if (!container) return;

    applyBoardWallpaper();
    container.innerHTML = "";
    const num = get("pageNumber");
    if (num) num.textContent = `Board ${currentPage + 1} / ${pages.length}`;

    pages[currentPage].forEach((note, idx) => {
        const div = document.createElement("div");
        const isImage = note.type === "image";
        const isText = note.type === "text";
        const rectangular = isImage || isText;
        div.className = isImage ? "noteItem boardImage" : isText ? "noteItem boardText" : "noteItem";
        if (selectedIndex === idx) div.classList.add("selected");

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
        const selectHandler = (e) => {
            if (e.target.classList.contains("deleteBtn") || e.target.className.includes("Handle")) return;
            e.stopPropagation();
            selectNote(idx);
        };
        div.addEventListener("mousedown", selectHandler);
        div.addEventListener("touchstart", selectHandler, { passive: true });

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
                const [removed] = pages[currentPage].splice(idx, 1);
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

    updateZoom();
}

function selectNote(idx) {
    selectedIndex = idx;
    document.querySelectorAll(".noteItem").forEach((n, i) => {
        n.classList.toggle("selected", i === idx);
    });
    
    const panel = get("editPanel");
    if (panel) {
        const item = pages[currentPage][idx];
        const isImage = item.type === "image";
        const isText = item.type === "text";
        get("editPanelTitle").textContent = isImage ? "Edit Image" : isText ? "Edit Text Box" : "Edit Note";
        get("noteFields").hidden = isImage;
        get("textFields").hidden = !isText;
        get("fontFields").hidden = isImage;
        get("noteTextColorFields").hidden = isImage || isText;
        get("colorPickerLabel").textContent = isText ? "Text Color" : "Note Color";
        if (!isImage) {
            get("textSize").value = item.fontSize || (isText ? 24 : 16);
            get("fontFamily").value = Object.hasOwn(window.stickyFonts, item.fontFamily) ? item.fontFamily : "Arial";
            get("noteTextColor").value = item.textColor || "#000000";
        }
        if (isText) {
            get("textAlign").value = item.align || "left";
            get("textBold").checked = !!item.bold;
        }
        panel.style.display = "block";
        keepEditPanelOnScreen();
        const editBox = get("noteEditBox");
        const picker = get("colorPicker");
        if(!isImage && editBox) editBox.value = item.text;
        if(!isImage && picker) picker.value = item.color;
    }
}

function setupDrag(div, idx) {
    const page = get("page"); // Get the page element to calculate bounds

    div.addEventListener("pointerdown", (e) => {
        // Prevent dragging if clicking a button or handle
        if (e.target.tagName === "BUTTON" || e.target.className.includes("Handle")) return;
        
        e.stopPropagation();
        selectNote(idx); // Matches your existing selection logic
        div.style.zIndex = 1000; // Bring to front while dragging
        
        let pageRect = page.getBoundingClientRect();
        
        // Calculate offset based on where the mouse grabbed the note
        let offsetX = (e.clientX - pageRect.left) / zoomLevel - pages[currentPage][idx].x;
        let offsetY = (e.clientY - pageRect.top) / zoomLevel - pages[currentPage][idx].y;
        
        div.setPointerCapture(e.pointerId);

        const moveDrag = (me) => {
            let nx = (me.clientX - pageRect.left) / zoomLevel - offsetX;
            let ny = (me.clientY - pageRect.top) / zoomLevel - offsetY;

            // --- REFINED BARRIER LOGIC ---
            const topBar = document.querySelector('.topBar');
            const TOP_BAR_HEIGHT = topBar ? topBar.offsetHeight : 70;
            
            // Calculate where the "safe zone" starts relative to internal zoomed coordinates
            let barrierY = (TOP_BAR_HEIGHT - pageRect.top) / zoomLevel;

            if (ny < barrierY) {
                ny = barrierY; 
            }
            // -----------------------------

            div.style.left = nx + "px"; 
            div.style.top = ny + "px";
            pages[currentPage][idx].x = nx; 
            pages[currentPage][idx].y = ny;
        };

        const endDrag = (me) => { 
            div.style.zIndex = ""; 
            if (div.hasPointerCapture(me.pointerId)) div.releasePointerCapture(me.pointerId);
            div.removeEventListener("pointermove", moveDrag);
            div.removeEventListener("pointerup", endDrag);
            div.removeEventListener("pointercancel", endDrag);
            saveData(); 
        };

        div.addEventListener("pointermove", moveDrag);
        div.addEventListener("pointerup", endDrag, {once:true});
        div.addEventListener("pointercancel", endDrag, {once:true});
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
            const scale = Math.max(30 / Math.max(w,h), Math.min(4000 / Math.max(w,h), 1 + (x*w + y*h)/(w*w+h*h)));
            item.width = w * scale; item.height = h * scale;
            div.style.width = item.width + "px"; div.style.height = item.height + "px";
        };
        const stop = ev => {
            if (ev.pointerId !== e.pointerId) return;
            handle.removeEventListener("pointermove", move);
            for (const type of ["pointerup","pointercancel","lostpointercapture"]) handle.removeEventListener(type, stop);
            if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
            saveData();
        };
        handle.addEventListener("pointermove", move);
        for (const type of ["pointerup","pointercancel","lostpointercapture"]) handle.addEventListener(type, stop);
    });
}

// Text boxes resize independently in each direction, in local rotated coordinates.
function renderTextContent(div, item) {
    const content = div.querySelector(".noteContent");
    const layout = window.stickyTextLayout(item);
    content.style.font = layout.font;
    content.style.color = layout.color;
    content.style.paddingTop = layout.top + "px";
    content.style.textAlign = layout.align;
    content.style.lineHeight = layout.lineHeight + "px";
    content.replaceChildren(...layout.lines.map(line => {
        const row = document.createElement("div");
        row.className = "boardTextLine";
        row.style.height = layout.lineHeight + "px";
        row.textContent = line;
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
        const move = (me) => {
            const mp = getPos(me);
            const rect = div.getBoundingClientRect();
            const ns = Math.max(60, (mp.x - rect.left) / zoomLevel);
            div.style.width = div.style.height = ns + "px";
            pages[currentPage][idx].size = ns;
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
        const move = (me) => {
            const mp = getPos(me);
            const r = div.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const ang = Math.atan2(mp.y - cy, mp.x - cx) * 180 / Math.PI + 90;
            div.style.transform = `rotate(${ang}deg)`;
            pages[currentPage][idx].rotation = ang;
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
function mediaKeyUsed(key) { return boardWallpapers.includes(key) || pages.some(items => items.some(item => item.type === "image" && item.source === key)); }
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
    button.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
        const files = [...input.files]; input.value = "";
        if (!files.length || button.disabled) return;
        const target = pages[currentPage];
        button.disabled = true;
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
                try { saveData(); } catch(e) { target.pop(); throw new Error("Browser storage is full or unavailable."); }
                added++;
                if (pages[currentPage] === target) { selectedIndex=target.length-1; renderPage(); selectNote(selectedIndex); }
            } catch(e) { if (key) removeUnusedGif(key); errors.push(original.name + ": " + e.message); }
        }
        button.disabled = false;
        showExportStatus(errors.length ? errors.join(" • ") : added ? `${added === 1 ? "Image" : added+" images"} added and saved.` : "");
        exportStatusTimer = setTimeout(()=>showExportStatus(""),7000);
    });
}
function clearBoardSelection() {
    selectedIndex = null;
    get("editPanel").style.display = "none";
    setWallpaperMenu(false);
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
        setWallpaperMenu(false);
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

    for (const [name, family] of Object.entries(window.stickyFonts)) {
        const option = new Option(name, name);
        option.style.fontFamily = family;
        get("fontFamily").add(option);
    }
    function updateTextStyle(property, value) {
        const item = pages[currentPage][selectedIndex];
        if (selectedIndex === null || !item || item.type === "image") return;
        if ((property === "bold" || property === "align") && item.type !== "text") return;
        if (property === "textColor" && item.type === "text") return;
        item[property] = value;
        const div = get("page").children[selectedIndex];
        if (div) renderTextContent(div, item);
        saveData();
    }
    safeBind("noteTextColor", "input", e => updateTextStyle("textColor", e.target.value));
    safeBind("fontFamily", "change", e => {
        if (Object.hasOwn(window.stickyFonts, e.target.value)) updateTextStyle("fontFamily", e.target.value);
    });
    function setTextSize(e, commit) {
        const item = pages[currentPage][selectedIndex];
        if (!item || item.type === "image") return;
        if (!commit && (!e.target.value || !e.target.validity.valid)) return;
        const size = Math.max(8, Math.min(144, Math.round(Number(e.target.value) || (item.type === "text" ? 24 : 16))));
        if (commit) e.target.value = size;
        updateTextStyle("fontSize", size);
    }
    safeBind("textSize", "input", e => setTextSize(e, false));
    safeBind("textSize", "change", e => setTextSize(e, true));
    safeBind("textAlign", "change", e => updateTextStyle("align", e.target.value));
    safeBind("textBold", "change", e => updateTextStyle("bold", e.target.checked));

    safeBind("leftArrow", clickEvent, () => {
        if (currentPage > 0) { clearBoardSelection(); currentPage--; renderPage(); }
    });

    safeBind("rightArrow", clickEvent, () => {
        if (currentPage < pages.length - 1) { clearBoardSelection(); currentPage++; renderPage(); }
    });

    safeBind("zoomInBtn", "click", () => { zoomLevel = Math.min(zoomLevel + 0.1, 3); updateZoom(); });
    safeBind("zoomOutBtn", "click", () => { zoomLevel = Math.max(zoomLevel - 0.1, 0.25); updateZoom(); });

    safeBind("noteEditBox", "input", (e) => {
        if (selectedIndex !== null && pages[currentPage][selectedIndex].type !== "image") {
            pages[currentPage][selectedIndex].text = e.target.value;
            renderPage();
            saveData();
        }
    });

    safeBind("colorPicker", "input", (e) => {
        if (selectedIndex !== null && pages[currentPage][selectedIndex].type !== "image") {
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
            selectedIndex = null;
            const panel = get("editPanel");
            if(panel) panel.style.display = "none";
            document.querySelectorAll(".noteItem").forEach(n => n.classList.remove("selected"));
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
    front: () => {
        const arr = pages[currentPage];
        const note = arr.splice(selectedIndex, 1)[0];
        arr.push(note);
        selectedIndex = arr.length - 1;
    },
    back: () => {
        const arr = pages[currentPage];
        const note = arr.splice(selectedIndex, 1)[0];
        arr.unshift(note);
        selectedIndex = 0;
    }   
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
