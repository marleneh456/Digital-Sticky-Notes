"use strict";
// Store complete board objects rather than plain text, preserving both whole-item
// styles and word-level runs, image sources, and editable drawing layers.
let groupSelection = new Set(), groupSelectionBoard = null, groupSelectMode = false;
let boardClipboard = [], pasteCount = 0;
let activeBoardClipboardKind = "items";
let clipboardNotice = "", clipboardNoticeTimer;

function isGroupSelected(item) {
    return groupSelectionBoard === pages[currentPage] && groupSelection.has(item);
}
function hasGroupSelection() {
    return groupSelectionBoard === pages[currentPage] &&
        pages[currentPage].some(item => groupSelection.has(item));
}
function leaveGroupSelection() {
    groupSelection.clear();
    groupSelectionBoard = null;
    groupSelectMode = false;
}
function selectedBoardItems() {
    const board = pages[currentPage];
    if (!board) return [];
    const items = new Set(board.filter(isGroupSelected));
    if (selectedIndex !== null && board[selectedIndex]) items.add(board[selectedIndex]);
    // A copied note includes its linked pictures.
    for (const item of [...items]) for (const child of attachedChildren(board,item)) items.add(child);
    return board.filter(item => items.has(item));
}
function hasRichBoardClipboard() {
    return activeBoardClipboardKind === "text" && typeof richTextClipboard !== "undefined" && !!richTextClipboard;
}
function markBoardClipboardText() {
    activeBoardClipboardKind = "text";
    clipboardNotice = "";
    syncBoardSelectionUI();
}
function pasteCurrentBoardClipboard() {
    if(hasRichBoardClipboard())return pasteRichTextAsNewBox(richTextClipboard);
    if(boardClipboard.length)return pasteBoardItems();
}
function clipboardUsesMedia(key) {
    return boardClipboard.some(item => item.type === "image" && item.source === key);
}
function syncBoardSelectionUI() {
    const board = pages[currentPage] || [];
    if (groupSelectionBoard && groupSelectionBoard !== board) leaveGroupSelection();
    const chosen = new Set(selectedBoardItems());
    const page = get("page");
    page.classList.toggle("group-select-mode", groupSelectMode);
    let i = 0;
    for (const el of page.querySelectorAll(".noteItem")) {
        const item = board[i];
        el.classList.toggle("selected", selectedIndex === i && !groupSelectMode);
        el.classList.toggle("multi-selected", chosen.has(item) && (groupSelectMode || i !== selectedIndex));
        i++;
    }
    const toggle = get("multiSelectBtn"), count = chosen.size;
    toggle.textContent = groupSelectMode ? "Done selecting" : "Select items";
    toggle.setAttribute("aria-pressed", String(groupSelectMode));
    get("selectAllItemsBtn").disabled = !board.length;
    get("copyItemsBtn").disabled = !count;
    const textCopy=hasRichBoardClipboard();
    const pasteButton=get("pasteItemsBtn");
    pasteButton.disabled = !textCopy && !boardClipboard.length;
    pasteButton.textContent = textCopy ? "Paste text box" : "Paste";
    pasteButton.title = textCopy ? "Paste copied words as a new text box (Ctrl+V or Cmd+V)" : "Paste copied items (Ctrl+V or Cmd+V)";
    const status = clipboardNotice || (count ? count + (count === 1 ? " item selected" : " items selected") :
        groupSelectMode ? "Tap or click items to select." : "Select an item to copy.");
    get("clipboardStatus").textContent = status + (!clipboardNotice ? (textCopy ? " · Formatted text copied" : boardClipboard.length ? " · " + boardClipboard.length + " copied" : "") : "");
}
function setClipboardNotice(message) {
    clipboardNotice = message;
    clearTimeout(clipboardNoticeTimer);
    syncBoardSelectionUI();
    clipboardNoticeTimer = setTimeout(() => { clipboardNotice = ""; syncBoardSelectionUI(); }, 3000);
}
function startGroupSelection(items = []) {
    const board = pages[currentPage];
    selectedIndex = null;
    resetSizeSelection();
    get("editPanel").style.display = "none";
    if (get("editPanel").contains(document.activeElement)) document.activeElement.blur();
    groupSelectionBoard = board;
    groupSelection = new Set(items.filter(item => board.includes(item)));
    groupSelectMode = true;
    clipboardNotice = "";
    syncBoardSelectionUI();
}
function handleGroupPointer(e, idx) {
    if (typeof annotating !== "undefined" && annotating) return false;
    if (!groupSelectMode && !(e.ctrlKey || e.metaKey || e.shiftKey)) return false;
    e.preventDefault();
    const board = pages[currentPage], item = board[idx];
    if (!groupSelectMode || groupSelectionBoard !== board) {
        const previous = selectedIndex !== null ? [board[selectedIndex]] : [];
        startGroupSelection(previous);
    }
    if (groupSelection.has(item)) groupSelection.delete(item);
    else groupSelection.add(item);
    clipboardNotice = "";
    syncBoardSelectionUI();
    return true;
}
function selectAllBoardItems() {
    startGroupSelection(pages[currentPage]);
}
function copyBoardItems() {
    const items = selectedBoardItems();
    if (!items.length) return;
    const previous = boardClipboard;
    // Copy all persisted fields rather than reconstructing the display.
    boardClipboard = JSON.parse(JSON.stringify(items));
    activeBoardClipboardKind = "items";
    pasteCount = 0;
    // Keep IndexedDB media referenced by the clipboard until it is replaced.
    for (const item of previous) if (item.type === "image") removeUnusedGif(item.source);
    setClipboardNotice("Copied " + items.length + (items.length === 1 ? " item" : " items"));
}
function getGroupBounds(items) {
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    for (const n of items) {
        const w = n.width || n.size, h = n.height || n.size;
        const a = (n.rotation || 0) * Math.PI / 180;
        const radiusX = (Math.abs(Math.cos(a))*w+Math.abs(Math.sin(a))*h)/2;
        const radiusY = (Math.abs(Math.sin(a))*w+Math.abs(Math.cos(a))*h)/2;
        left=Math.min(left,n.x+w/2-radiusX); right=Math.max(right,n.x+w/2+radiusX);
        top=Math.min(top,n.y+h/2-radiusY); bottom=Math.max(bottom,n.y+h/2+radiusY);
    }
    return {left,top,right,bottom};
}
function pasteOffset(min,max,space,offset) {
    // Shift the whole group without changing individual sizes or spacing.
    const pad = Math.min(8,space/4);
    if(max-min > space-2*pad) return pad-min;
    const low = pad-min, high = space-pad-max;
    if(offset > high && -offset >= low) return Math.min(high,-offset);
    return Math.max(low,Math.min(high,offset));
}
function pasteBoardItems() {
    if (!boardClipboard.length) return;
    const board = pages[currentPage], page = get("page");
    if (!board || !page.clientWidth || !page.clientHeight) return;
    const copies = JSON.parse(JSON.stringify(boardClipboard));
    const ids = new Map();
    // Rewire copied attachments to fresh note IDs; standalone pictures detach.
    for (const item of copies) if (isSticky(item) && item.noteId) {
        const old = item.noteId;
        delete item.noteId;
        ids.set(old,noteId(item));
    }
    for (const item of copies) if (item.attachedTo) {
        if (ids.has(item.attachedTo)) item.attachedTo = ids.get(item.attachedTo);
        else { delete item.attachedTo; delete item.lineAfter; }
    }
    const bounds = getGroupBounds(copies), offset = 24 * (pasteCount + 1);
    const dx = pasteOffset(bounds.left,bounds.right,page.clientWidth,offset);
    const dy = pasteOffset(bounds.top,bounds.bottom,page.clientHeight,offset);
    for (const item of copies) { item.x += dx; item.y += dy; }
    const oldLength = board.length;
    board.push(...copies);
    try {
        localStorage.setItem("stickyPages",JSON.stringify(pages));
    } catch (err) {
        board.splice(oldLength);
        setClipboardNotice("Paste failed: browser storage is full or unavailable.");
        return;
    }
    pasteCount++;
    startGroupSelection(copies);
    renderPage();
    setClipboardNotice("Pasted " + copies.length + (copies.length===1 ? " item" : " items"));
}
function boardShortcutsAvailable(e) {
    if (e.defaultPrevented || document.querySelector("dialog[open]")) return false;
    if (typeof annotating !== "undefined" && annotating) return false;
    if (getComputedStyle(get("boardContainer")).display === "none") return false;
    const target = e.target;
    return !(target instanceof Element &&
        (target.closest("input,textarea,select,[contenteditable]:not([contenteditable='false'])") || target.isContentEditable));
}
get("multiSelectBtn").addEventListener("click", () => {
    if (groupSelectMode) clearBoardSelection();
    else startGroupSelection(selectedIndex === null ? [] : [pages[currentPage][selectedIndex]]);
});
get("selectAllItemsBtn").addEventListener("click", selectAllBoardItems);
get("copyItemsBtn").addEventListener("click", copyBoardItems);
get("pasteItemsBtn").addEventListener("click", pasteCurrentBoardClipboard);
document.addEventListener("keydown", e => {
    if (!boardShortcutsAvailable(e)) return;
    if (e.key === "Escape" && (groupSelectMode || selectedIndex!==null)) {
        e.preventDefault(); clearBoardSelection(); return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    switch (e.key.toLowerCase()) {
        case "a": e.preventDefault(); selectAllBoardItems(); break;
        case "c":
            if (selectedBoardItems().length) { e.preventDefault(); copyBoardItems(); }
            break;
        case "v":
            if (hasRichBoardClipboard() || boardClipboard.length) { e.preventDefault(); pasteCurrentBoardClipboard(); }
            break;
    }
});
