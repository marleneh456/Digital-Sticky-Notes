"use strict";
// The textarea is plain text by design; its board item stores rich formatting
// separately. Copy the complete resolved styles for the selected range, not
// just the text or the destination's inherited style.
const RICH_TEXT_MIME = "application/x-sticky-notes-rich-text";
let richTextClipboard = null;
let richClipboardMessage = "";
let richClipboardSource = null, richTextBoxPastePoint = null, richTextBoxPasteCount = 0;
const richTextBox = get("noteEditBox");

function compactRichRuns(values) {
    const runs=[];
    for(let i=0;i<values.length;){
        const value=values[i];
        let end=i+1;
        while(end<values.length&&values[end]===value)end++;
        runs.push({start:i,end,value});
        i=end;
    }
    return runs;
}
function createRichTextClip(item,start,end) {
    const text=String(item.text??"").slice(start,end);
    if(!text.length)return null;
    const styles={};
    for(const key of formatKeys){
        const stop=end+(paragraphFormatKeys.includes(key)?1:0);
        styles[key]=compactRichRuns(window.stickyExpandedFormat(item,key).slice(start,stop));
    }
    return {version:1,text,sizes:compactRichRuns(expandedSizes(item).slice(start,end)),styles};
}
function validateRichValue(key,v) {
    switch(key){
        case "size":return Number.isFinite(v)&&v>=8&&v<=144;
        case "fontFamily":return typeof v==="string"&&Object.hasOwn(window.stickyFonts,v);
        case "textColor":return typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v);
        case "highlight":return v===""||(typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v));
        case "listStyle":return ["none","bullet","number","checkbox","checked"].includes(v);
        case "align":return ["left","center","right"].includes(v);
        case "indent":return Number.isInteger(v)&&v>=0&&v<=8;
        default:return typeof v==="boolean";
    }
}
function decodeRichRuns(runs,length,key) {
    if(!Array.isArray(runs)||runs.length>length)return null;
    const result=Array(length);
    let offset=0;
    for(const r of runs){
        if(!r||r.start!==offset||!Number.isInteger(r.end)||r.end<=offset||r.end>length||!validateRichValue(key,r.value))return null;
        const value=["textColor","highlight"].includes(key)?r.value.toLowerCase():r.value;
        result.fill(value,offset,r.end);
        offset=r.end;
    }
    return offset===length?result:null;
}
function decodeRichTextClip(clip) {
    if(!clip||clip.version!==1||typeof clip.text!=="string"||!clip.text.length||clip.text.length>1000000||clip.text.includes("\r"))return null;
    const length=clip.text.length,sizes=decodeRichRuns(clip.sizes,length,"size");
    if(!sizes)return null;
    const styles={};
    for(const key of formatKeys){
        const values=decodeRichRuns(clip.styles?.[key],length+(paragraphFormatKeys.includes(key)?1:0),key);
        if(!values)return null;
        styles[key]=values;
    }
    return {text:clip.text,sizes,styles};
}
function escapeClipboardHTML(text) {
    return String(text).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function richTextClipHTML(clip) {
    const data=decodeRichTextClip(clip);
    if(!data)return "";
    const {text,sizes,styles}=data;
    const inlineKeys=formatKeys.filter(key=>!paragraphFormatKeys.includes(key));
    const segments=[];
    // Group equal character styles. An HTML copy also carries a validated
    // structured marker for browsers that discard custom clipboard types.
    for(let i=0;i<text.length;){
        let end=i+1;
        while(end<text.length&&sizes[end]===sizes[i]&&inlineKeys.every(k=>styles[k][end]===styles[k][i]))end++;
        const decoration=[styles.underline[i]?"underline":"",styles.strike[i]?"line-through":""].filter(Boolean).join(" ")||"none";
        const css=["font-family:"+window.stickyFonts[styles.fontFamily[i]],"font-size:"+sizes[i]+"px",
            "color:"+styles.textColor[i],"font-weight:"+(styles.bold[i]?"bold":"normal"),
            "font-style:"+(styles.italic[i]?"italic":"normal"),"text-decoration:"+decoration,
            ...(styles.highlight[i]?["background-color:"+styles.highlight[i]]:[])].join(";");
        segments.push('<span style="'+escapeClipboardHTML(css)+'">'+escapeClipboardHTML(text.slice(i,end))+'</span>');
        i=end;
    }
    return '<div data-sticky-rich-text="'+escapeClipboardHTML(JSON.stringify(clip))+'" style="white-space:pre-wrap">'+segments.join("")+'</div>';
}
function readRichTextClip(dataTransfer) {
    if(!dataTransfer)return null;
    let plain="",html="",custom="";
    try{
        plain=dataTransfer.getData("text/plain").replace(/\r\n?/g,"\n");
        custom=dataTransfer.getData(RICH_TEXT_MIME);
        html=dataTransfer.getData("text/html");
    }catch{return null;}
    function verify(raw) {
        try{
            const clip=JSON.parse(raw);
            if(decodeRichTextClip(clip)&&(!plain||clip.text===plain))return clip;
        }catch{}
        return null;
    }
    if(custom){
        const clip=verify(custom);
        if(clip)return clip;
    }
    // Parse only the metadata attribute, never insert arbitrary clipboard HTML.
    if(html){
        try{
            const doc=new DOMParser().parseFromString(html,"text/html");
            const raw=doc.querySelector("[data-sticky-rich-text]")?.getAttribute("data-sticky-rich-text");
            if(raw){
                const clip=verify(raw);
                if(clip)return clip;
            }
        }catch{}
    }
    // Some mobile browsers expose only text/plain for an app-local copy.
    // Require an exact match so unrelated clipboard text remains native.
    return !html&&richTextClipboard?.text===plain?richTextClipboard:null;
}
function writeRichTextEvent(dataTransfer,clip) {
    if(!dataTransfer)return false;
    try{dataTransfer.setData("text/plain",clip.text);}catch{return false;}
    try{dataTransfer.setData(RICH_TEXT_MIME,JSON.stringify(clip));}catch{}
    try{dataTransfer.setData("text/html",richTextClipHTML(clip));}catch{}
    return true;
}

// The pasted characters take their source styles, including explicit false
// values (e.g. non-bold into a bold destination). Whole paragraphs receive
// source alignment/list/indent; mixed lines keep the surviving target line's
// paragraph attributes because those attributes cannot vary within one line.
function replaceWithRichText(item,start,end,clip) {
    const data=decodeRichTextClip(clip);
    if(!data)return false;
    const old=String(item.text??"");
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>old.length)return false;
    const text=old.slice(0,start)+data.text+old.slice(end);
    const insertEnd=start+data.text.length;
    const sizes=expandedSizes(item).slice(0,start).concat(data.sizes,expandedSizes(item).slice(end));
    const formats={};
    for(const key of formatKeys) {
        const original=window.stickyExpandedFormat(item,key);
        const isParagraph=paragraphFormatKeys.includes(key);
        const source=data.styles[key];
        const values=original.slice(0,start).concat(source.slice(0,data.text.length),original.slice(end));
        if(isParagraph) {
            let a=0;
            for(let i=0;i<=text.length;i++)if(i===text.length||text[i]==="\n"){
                const b=i+1;
                const beforeIndex=a<Math.min(i,start)?a:-1;
                const afterIndex=Math.max(a,insertEnd)<i?Math.max(a,insertEnd):-1;
                const destIndex=beforeIndex>=0?beforeIndex:afterIndex;
                const copiedIndex=Math.max(a,start);
                let value=values[i];
                if(destIndex>=0)value=values[destIndex];
                else if(copiedIndex<Math.min(b,insertEnd)|| (a===insertEnd&&a===text.length&&data.text.endsWith("\n"))) {
                    value=source[Math.min(data.text.length,Math.max(0,copiedIndex-start))];
                }
                values.fill(value,a,b);
                a=b;
            }
        }
        formats[key]=values;
    }
    item.text=text;
    storeSizes(item,sizes);
    for(const key of formatKeys)storeFormat(item,key,formats[key]);
    return true;
}
function selectedRichTextRange() {
    const item=selectedTextItem();
    if(!item||richTextBox.value!==item.text)return null;
    const start=richTextBox.selectionStart,end=richTextBox.selectionEnd;
    if(!Number.isInteger(start)||!Number.isInteger(end))return null;
    return {item,start,end};
}
function refreshRichClipboardUI() {
    const range=selectedRichTextRange();
    get("copyRichTextBtn").disabled=!range||range.start===range.end;
    get("pasteRichTextBtn").disabled=!range||!richTextClipboard;
    get("pasteRichAsBoxBtn").disabled=!richTextClipboard;
    get("richClipboardStatus").textContent=richClipboardMessage||"Select words to copy their formatting.";
}
function rememberRichSelection() {
    const range=selectedRichTextRange();
    if(!range||range.start===range.end)return null;
    const clip=createRichTextClip(range.item,range.start,range.end);
    if(!clip)return null;
    richTextClipboard=clip;
    richClipboardSource={board:pages[currentPage],item:range.item};
    richTextBoxPastePoint=null;
    richTextBoxPasteCount=0;
    richClipboardMessage="Copied text with original formatting.";
    if(typeof markBoardClipboardText==="function")markBoardClipboardText();
    refreshRichClipboardUI();
    return clip;
}
function commitRichTextPaste(clip) {
    const range=selectedRichTextRange();
    if(!range||!clip)return false;
    const {item,start,end}=range;
    const before={text:item.text,sizeRuns:item.sizeRuns,formatRuns:item.formatRuns?JSON.parse(JSON.stringify(item.formatRuns)):undefined};
    if(!replaceWithRichText(item,start,end,clip))return false;
    // Commit before rendering so a storage failure can restore the text.
    try{saveData();}catch{
        item.text=before.text;
        for(const key of ["sizeRuns","formatRuns"])if(before[key]===undefined)delete item[key];else item[key]=before[key];
        richClipboardMessage="Paste failed: browser storage is full or unavailable.";
        refreshRichClipboardUI();
        return false;
    }
    richTextBox.value=item.text;
    const caret=start+clip.text.length;
    richTextBox.focus();
    richTextBox.setSelectionRange(caret,caret);
    pendingTextEdit=null;
    sizeSelection=null;
    if(isSticky(item))fillImageLineSelector(get("noteImageLine"),item,Number(get("noteImageLine").value));
    const div=get("page").children[selectedIndex];
    if(div)renderTextContent(div,item);
    syncSizeScope();
    captureSizeSelection();
    // A sticky note with inline pictures may have adjusted its layout.
    try{saveData();}catch{}
    richClipboardMessage="Pasted with original formatting.";
    refreshRichClipboardUI();
    return true;
}

// A blank-board click sets the new box's top-left placement in unzoomed
// board coordinates. This also works with the board scaled in either direction.
function recordTextBoxPastePoint(e) {
    const page=get("page"),r=page.getBoundingClientRect();
    if(!r.width||!r.height||!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY))return;
    richTextBoxPastePoint={board:pages[currentPage],x:(e.clientX-r.left)*page.clientWidth/r.width,y:(e.clientY-r.top)*page.clientHeight/r.height};
    richTextBoxPasteCount=0;
}
function makeRichTextBox(clip,boardWidth) {
    const data=decodeRichTextClip(clip);
    if(!data)return null;
    const {sizes,styles}=data;
    // Make the first character's resolved format the base, so list markers
    // and any subsequently typed content also start with the copied style.
    const box={type:"text",text:"",x:0,y:0,width:Math.max(60,Math.min(1200,boardWidth-16)),height:110,rotation:0,
        fontSize:sizes[0],color:styles.textColor[0],fontFamily:styles.fontFamily[0],bold:styles.bold[0],
        italic:styles.italic[0],underline:styles.underline[0],strike:styles.strike[0],highlight:styles.highlight[0],
        listStyle:styles.listStyle[0],indent:styles.indent[0],align:styles.align[0]};
    if(!replaceWithRichText(box,0,0,clip))return null;
    // Measure with the same layout engine used by the board and image export.
    // Keep the new box snug around short words, wrapping longer selections
    // to the available board width without changing their font sizes.
    const layout=window.stickyTextLayout(box);
    const hasParagraphSpacing=styles.listStyle.some(v=>v!=="none")||styles.indent.some(v=>v>0);
    if(!hasParagraphSpacing) {
        let maxWidth=0;
        if(layout.mixed) {
            for(const row of layout.rows){
                maxWidth=Math.max(maxWidth,(row.segments||[]).reduce((sum,seg)=>sum+seg.width,0));
            }
        } else {
            const measure=document.createElement("canvas").getContext("2d");
            measure.font=layout.font;
            for(const row of layout.rows)maxWidth=Math.max(maxWidth,measure.measureText(row.text).width);
        }
        box.width=Math.max(60,Math.min(box.width,Math.ceil(maxWidth+26)));
    }
    const fitted=window.stickyTextLayout(box);
    const textHeight=fitted.rows.reduce((sum,row)=>sum+(row.height||fitted.lineHeight||box.fontSize*1.25),0);
    box.height=Math.max(35,Math.ceil(textHeight+16));
    return box;
}
function positionNewRichTextBox(box,page,board) {
    const pad=8,offset=richTextBoxPasteCount*16;
    const point=richTextBoxPastePoint?.board===board?richTextBoxPastePoint:null;
    const selected=board[selectedIndex];
    const source=richClipboardSource?.board===board?richClipboardSource.item:null;
    const reference=selected||source;
    let x=100,y=100;
    if(point){x=point.x;y=point.y;}
    else if(reference) {
        // Without a clicked location (e.g. use the editor's new-box button),
        // put the copy beside its source rather than covering it.
        const w=reference.width||reference.size||0,h=reference.height||reference.size||0;
        x=reference.x;y=reference.y+h+14;
        if(y+box.height>page.clientHeight-pad&&reference.x+w+14+box.width<=page.clientWidth-pad){
            x=reference.x+w+14;y=reference.y;
        }
    }
    const clamp=(n,size,space)=>Math.max(Math.min(pad,Math.max(0,space-size)),Math.min(n,Math.max(0,space-size-pad)));
    box.x=clamp(x+offset,box.width,page.clientWidth);
    box.y=clamp(y+offset,box.height,page.clientHeight);
}
function pasteRichTextAsNewBox(clip) {
    const page=get("page"),board=pages[currentPage];
    if(!board||!page.clientWidth||!page.clientHeight)return false;
    const box=makeRichTextBox(clip,page.clientWidth);
    if(!box)return false;
    positionNewRichTextBox(box,page,board);
    board.push(box);
    try{
        localStorage.setItem("stickyPages",JSON.stringify(pages));
    }catch{
        board.pop();
        richClipboardMessage="Paste failed: browser storage is full or unavailable.";
        if(typeof setClipboardNotice==="function")setClipboardNotice(richClipboardMessage);
        refreshRichClipboardUI();
        return false;
    }
    richTextBoxPasteCount++;
    // Keep the board, not the textarea, as the active paste destination so
    // repeating Ctrl+V produces another separate text box.
    if(document.activeElement===richTextBox)richTextBox.blur();
    leaveGroupSelection();
    selectedIndex=board.length-1;
    renderPage();
    selectNote(selectedIndex);
    richClipboardMessage="Pasted as a new formatted text box.";
    if(typeof setClipboardNotice==="function")setClipboardNotice(richClipboardMessage);
    refreshRichClipboardUI();
    return true;
}

// Native copy/paste events work for keyboard shortcuts, browser context menu
// and mobile selection menus. Ordinary external plain-text pastes are left alone.
richTextBox.addEventListener("copy",e=>{
    const clip=rememberRichSelection();
    if(clip&&writeRichTextEvent(e.clipboardData,clip))e.preventDefault();
});
richTextBox.addEventListener("paste",e=>{
    const clip=readRichTextClip(e.clipboardData);
    if(clip&&selectedRichTextRange()){
        e.preventDefault();
        commitRichTextPaste(clip);
    }
});
get("copyRichTextBtn").addEventListener("pointerdown",e=>e.preventDefault());
get("pasteRichTextBtn").addEventListener("pointerdown",e=>e.preventDefault());
get("pasteRichAsBoxBtn").addEventListener("pointerdown",e=>e.preventDefault());
get("pasteRichAsBoxBtn").addEventListener("click",()=>pasteRichTextAsNewBox(richTextClipboard));
get("copyRichTextBtn").addEventListener("click",()=>{
    const clip=rememberRichSelection();
    if(!clip)return;
    // Toolbar always works with the local rich clipboard, including offline
    // or browsers that deny OS clipboard access.
    try{
        if(typeof ClipboardItem==="function"&&navigator.clipboard?.write){
            navigator.clipboard.write([new ClipboardItem({
                "text/plain":new Blob([clip.text],{type:"text/plain"}),
                "text/html":new Blob([richTextClipHTML(clip)],{type:"text/html"})
            })]).catch(()=>{});
        }else if(navigator.clipboard?.writeText)navigator.clipboard.writeText(clip.text).catch(()=>{});
    }catch{}
});
get("pasteRichTextBtn").addEventListener("click",()=>commitRichTextPaste(richTextClipboard));
for(const type of ["focus","select","selectionchange","input","keyup","pointerup","touchend","blur"])richTextBox.addEventListener(type,refreshRichClipboardUI);
document.addEventListener("selectionchange",()=>{if(document.activeElement===richTextBox)refreshRichClipboardUI();});

// Handle native clipboard paste into the board when rich text was copied in
// another tab or via a browser menu, without disturbing editor-field paste.
document.addEventListener("paste",e=>{
    if(typeof boardShortcutsAvailable!=="function"||!boardShortcutsAvailable(e))return;
    const clip=readRichTextClip(e.clipboardData);
    if(!clip)return;
    e.preventDefault();
    richTextClipboard=clip;
    richClipboardSource=null;
    if(typeof markBoardClipboardText==="function")markBoardClipboardText();
    pasteRichTextAsNewBox(clip);
});
