"use strict";
// Individual transparent annotation objects use the existing board storage,
// image renderer, transforms, layer ordering, synchronization and export.
let annotating=false, inkTool="pen",inkBoard=null,inkGesture=null;
const inkHistories=new WeakMap();
function annotationSnapshot(board){return board.flatMap((n,i)=>n.annotation?[{index:i,item:{...n}}]:[]);}
function historyFor(board){let h=inkHistories.get(board);if(!h){h={undo:[],redo:[],last:annotationSnapshot(board)};inkHistories.set(board,h);}return h;}
function trackInkHistory(){
 if(!annotating||inkBoard!==pages[currentPage])return;
 const h=historyFor(inkBoard),next=annotationSnapshot(inkBoard);
 if(JSON.stringify(h.last)!==JSON.stringify(next)){h.undo.push(h.last);if(h.undo.length>30)h.undo.shift();h.redo=[];h.last=next;}
 updateInkControls();
}
function selectedAnnotation(){return annotating&&inkTool==="move"&&pages[currentPage][selectedIndex]?.annotation?pages[currentPage][selectedIndex]:null;}
function updateInkControls(){
 const board=pages[currentPage],h=historyFor(board),item=selectedAnnotation();
 get("ink-undo").disabled=!h.undo.length;get("ink-redo").disabled=!h.redo.length;
 get("ink-transform-tools").hidden=!item;
 if(item){const a=normalizeAngle(item.rotation||0);get("ink-angle").value=a;get("ink-wheel-needle").style.transform="rotate("+a+"deg)";get("ink-wheel").setAttribute("aria-valuenow",a);}
 document.querySelectorAll("[data-ink]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.ink===inkTool)));
}
function setAnnotating(active){
 if(inkGesture)return;
 annotating=active;inkBoard=active?pages[currentPage]:null;
 if(active){const h=historyFor(inkBoard);if(JSON.stringify(h.last)!==JSON.stringify(annotationSnapshot(inkBoard))){h.last=annotationSnapshot(inkBoard);h.undo=[];h.redo=[];}inkTool="pen";topBar.classList.add("collapsed");menuToggle.classList.remove("open");}
 clearBoardSelection();
 get("sticky-annotation-panel").hidden=!active;
 get("annotation-controls").hidden=!active;
 get("annotate-toggle").textContent="Done annotating";
 get("boardContainer").classList.toggle("annotating",active);
 get("start-annotation").textContent=active?"Done annotating":"Annotate";
 get("start-annotation").setAttribute("aria-pressed",String(active));
 renderPage();updateInkControls();
}
get("start-annotation").onclick=()=>setAnnotating(!annotating);
get("annotate-toggle").onclick=()=>setAnnotating(false);
document.querySelectorAll("[data-ink]").forEach(b=>b.onclick=()=>{
 if(inkGesture)return;
 inkTool=b.dataset.ink;clearBoardSelection();renderPage();updateInkControls();
});
get("ink-width").oninput=e=>get("ink-width-value").textContent=e.target.value;
function renderInkOverlay(){
 const page=get("page"),board=get("boardContainer");
 if(annotating&&inkBoard!==pages[currentPage]){
  annotating=false;inkBoard=null;get("sticky-annotation-panel").hidden=true;get("start-annotation").textContent="Annotate";
 }
 board.classList.toggle("annotating",annotating);
 board.classList.toggle("ink-erasing",annotating&&inkTool==="eraser");
 if(!annotating||["move","eraser"].includes(inkTool))return;
 const preview=document.createElement("canvas");preview.id="ink-preview";
 const f=Math.min(2,2800/Math.max(1,page.clientWidth,page.clientHeight));
 preview.width=Math.max(1,Math.round(page.clientWidth*f));preview.height=Math.max(1,Math.round(page.clientHeight*f));
 page.append(preview);
 const c=preview.getContext("2d",{willReadFrequently:true});
 const point=e=>{const r=preview.getBoundingClientRect();return [clamp((e.clientX-r.left)*preview.width/r.width,0,preview.width-1),clamp((e.clientY-r.top)*preview.height/r.height,0,preview.height-1)];};
 preview.addEventListener("pointerdown",e=>{
  if(!e.isPrimary||e.button!==0||inkGesture)return;
  e.preventDefault();e.stopPropagation();
  const target=pages[currentPage],tool=inkTool,color=get("ink-color").value,width=Number(get("ink-width").value)*f;
  const points=[point(e)],style={tool:tool==="circle"?"ellipse":tool,color,fill:color,filled:false,width};
  function paint(){
   c.clearRect(0,0,preview.width,preview.height);
   if(tool==="pen"||tool==="highlighter"){
    c.save();c.strokeStyle=color;c.fillStyle=color;c.globalAlpha=tool==="highlighter"?.35:1;c.lineWidth=tool==="highlighter"?width*3:width;c.lineCap="round";c.lineJoin="round";
    c.beginPath();c.moveTo(...points[0]);for(const p of points.slice(1))c.lineTo(...p);
    if(points.every(p=>p[0]===points[0][0]&&p[1]===points[0][1])){c.beginPath();c.arc(...points[0],c.lineWidth/2,0,Math.PI*2);c.fill();}else c.stroke();c.restore();
   }else drawShape(points[0],points.at(-1),style,c);
  }
  inkGesture=e.pointerId;preview.setPointerCapture(e.pointerId);paint();
  const move=ev=>{if(ev.pointerId!==e.pointerId)return;points.push(point(ev));paint();};
  const finish=ev=>{
   if(ev.pointerId!==e.pointerId)return;
   preview.removeEventListener("pointermove",move);preview.removeEventListener("pointerup",finish);preview.removeEventListener("pointercancel",finish);inkGesture=null;
   if(ev.type==="pointercancel"||target!==pages[currentPage]){c.clearRect(0,0,preview.width,preview.height);return;}
   points.push(point(ev));paint();const box=cropBounds(c.getImageData(0,0,preview.width,preview.height),Math.ceil(f*4));
   if(!box)return;
   const img=makeDrawingBitmap(box.w,box.h);img.getContext("2d").drawImage(preview,box.x,box.y,box.w,box.h,0,0,box.w,box.h);
   target.push({type:"image",annotation:true,kind:tool,source:img.toDataURL("image/png"),name:"Annotation",isGif:false,x:box.x/f,y:box.y/f,width:box.w/f,height:box.h/f,rotation:0});
   try{saveData();}catch(err){target.pop();alert("Storage full. Free board space before adding more annotations.");}
   renderPage();
  };
  preview.addEventListener("pointermove",move);preview.addEventListener("pointerup",finish);preview.addEventListener("pointercancel",finish);
 });
}
get("page").addEventListener("pointerdown",e=>{
 if(!annotating||inkTool!=="eraser")return;
 const div=e.target.closest(".boardAnnotation");if(!div)return;
 e.preventDefault();e.stopImmediatePropagation();
 const board=pages[currentPage],i=Array.from(get("page").querySelectorAll(".noteItem")).indexOf(div);
 if(i<0||!board[i]?.annotation)return;
 board.splice(i,1);clearBoardSelection();saveData();renderPage();
},true);
get("page").addEventListener("click",e=>{if(annotating&&e.target===get("page"))updateInkControls();});
function restoreInk(redo){
 if(!annotating||inkGesture)return;
 const board=pages[currentPage],h=historyFor(board),from=redo?h.redo:h.undo,to=redo?h.undo:h.redo;
 if(!from.length)return;
 to.push(annotationSnapshot(board));const next=from.pop();
 const other=board.filter(n=>!n.annotation);
 for(const entry of next)other.splice(Math.min(entry.index,other.length),0,{...entry.item});
 board.splice(0,board.length,...other);h.last=annotationSnapshot(board);
 clearBoardSelection();saveData();renderPage();updateInkControls();
}
get("ink-undo").onclick=()=>restoreInk(false);get("ink-redo").onclick=()=>restoreInk(true);
get("ink-clear").onclick=()=>{
 if(inkGesture||!confirm("Clear annotations on this board? Notes, images and editor drawings will stay."))return;
 const board=pages[currentPage];board.splice(0,board.length,...board.filter(n=>!n.annotation));clearBoardSelection();saveData();renderPage();
};
function transformAnnotation(fn){const item=selectedAnnotation();if(!item)return;fn(item);saveData();renderPage();updateInkControls();}
get("ink-angle").onchange=e=>{if(Number.isFinite(e.target.valueAsNumber))transformAnnotation(i=>i.rotation=normalizeAngle(e.target.valueAsNumber));};
get("ink-zero").onclick=()=>transformAnnotation(i=>i.rotation=0);
function resizeAnnotation(f){transformAnnotation(i=>{i.x+=(i.width-i.width*f)/2;i.y+=(i.height-i.height*f)/2;i.width*=f;i.height*=f;});}
get("ink-smaller").onclick=()=>resizeAnnotation(.9);get("ink-larger").onclick=()=>resizeAnnotation(1.1);
get("ink-wheel").addEventListener("pointerdown",e=>{
 if(!selectedAnnotation())return;e.preventDefault();
 const wheel=e.currentTarget,item=selectedAnnotation(),r=wheel.getBoundingClientRect();
 const angle=ev=>normalizeAngle(Math.atan2(ev.clientY-r.top-r.height/2,ev.clientX-r.left-r.width/2)*180/Math.PI+90);
 const move=ev=>{if(ev.pointerId!==e.pointerId)return;item.rotation=angle(ev);const div=get("page").children[selectedIndex];if(div){div.style.transform="rotate("+item.rotation+"deg)";div.querySelector(".rotateLabel").textContent=item.rotation+"°";}updateInkControls();};
 const end=ev=>{if(ev.pointerId!==e.pointerId)return;wheel.removeEventListener("pointermove",move);wheel.removeEventListener("pointerup",end);wheel.removeEventListener("pointercancel",end);saveData();renderPage();};
 wheel.setPointerCapture(e.pointerId);move(e);wheel.addEventListener("pointermove",move);wheel.addEventListener("pointerup",end);wheel.addEventListener("pointercancel",end);
});
get("ink-wheel").addEventListener("keydown",e=>{if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();transformAnnotation(i=>i.rotation=normalizeAngle((i.rotation||0)+(["ArrowLeft","ArrowDown"].includes(e.key)?-5:5)));}});
document.addEventListener("keydown",e=>{
 if(!annotating||drawingDialog.open||e.target.matches("input,textarea,select"))return;
 if((e.ctrlKey||e.metaKey)&&["z","y"].includes(e.key.toLowerCase())){e.preventDefault();restoreInk(e.shiftKey||e.key.toLowerCase()==="y");}
 else if(["Delete","Backspace"].includes(e.key)&&selectedAnnotation()){e.preventDefault();pages[currentPage].splice(selectedIndex,1);clearBoardSelection();saveData();renderPage();}
});
window.addEventListener("resize",()=>{if(annotating&&!inkGesture)renderPage();});

// Move the annotation panel out of the way to draw anywhere on the board.
const inkPanel=get("sticky-annotation-panel"),inkPanelGrip=inkPanel.querySelector("h2");
inkPanelGrip.title="Drag to move annotation tools";
inkPanelGrip.addEventListener("pointerdown",e=>{
 if(e.button!==0||inkPanelResize)return;e.preventDefault();const r=inkPanel.getBoundingClientRect(),br=get("boardContainer").getBoundingClientRect();
 const move=ev=>{if(ev.pointerId!==e.pointerId)return;inkPanel.style.bottom="auto";inkPanel.style.left=clamp(r.left-br.left+ev.clientX-e.clientX,0,Math.max(0,br.width-r.width))+"px";inkPanel.style.top=clamp(r.top-br.top+ev.clientY-e.clientY,0,Math.max(0,br.height-r.height))+"px";};
 const end=ev=>{if(ev.pointerId!==e.pointerId)return;inkPanelGrip.removeEventListener("pointermove",move);inkPanelGrip.removeEventListener("pointerup",end);inkPanelGrip.removeEventListener("pointercancel",end);};
 inkPanelGrip.setPointerCapture(e.pointerId);inkPanelGrip.addEventListener("pointermove",move);inkPanelGrip.addEventListener("pointerup",end);inkPanelGrip.addEventListener("pointercancel",end);
});
// Independent width and height resize, with pointer capture for touch and mouse.
const inkPanelResizeGrip=get("ink-panel-resize");
let inkPanelResize=null;
function resizeInkPanel(w,h,x,y){
 const br=get("boardContainer").getBoundingClientRect();
 const maxW=Math.max(1,Math.min(br.width,window.innerWidth-br.left)-8);
 const maxH=Math.max(1,Math.min(br.height,window.innerHeight-br.top)-8);
 w=clamp(w,Math.min(190,maxW),maxW);
 h=clamp(h,Math.min(150,maxH),maxH);
 inkPanel.style.bottom="auto";
 inkPanel.style.left=clamp(x,0,Math.max(0,maxW-w))+"px";
 inkPanel.style.top=clamp(y,0,Math.max(0,maxH-h))+"px";
 inkPanel.style.maxHeight=maxH+"px";
 inkPanel.style.width=w+"px";
 inkPanel.style.height=h+"px";
}
inkPanelResizeGrip.addEventListener("pointerdown",e=>{
 if(e.button!==0||inkPanelResize)return;
 e.preventDefault();e.stopPropagation();
 const r=inkPanel.getBoundingClientRect(),br=get("boardContainer").getBoundingClientRect();
 inkPanelResize={id:e.pointerId,x:e.clientX,y:e.clientY,w:r.width,h:r.height,left:r.left-br.left,top:r.top-br.top};
 inkPanelResizeGrip.setPointerCapture(e.pointerId);
 inkPanel.classList.add("is-resizing");
});
inkPanelResizeGrip.addEventListener("pointermove",e=>{
 const d=inkPanelResize;if(!d||d.id!==e.pointerId)return;
 resizeInkPanel(d.w+e.clientX-d.x,d.h+e.clientY-d.y,d.left,d.top);
});
function finishInkPanelResize(e){
 if(!inkPanelResize||inkPanelResize.id!==e.pointerId)return;
 inkPanelResize=null;inkPanel.classList.remove("is-resizing");
 if(inkPanelResizeGrip.hasPointerCapture(e.pointerId))inkPanelResizeGrip.releasePointerCapture(e.pointerId);
}
for(const type of ["pointerup","pointercancel","lostpointercapture"])inkPanelResizeGrip.addEventListener(type,finishInkPanelResize);
inkPanelResizeGrip.addEventListener("keydown",e=>{
 const delta={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[e.key];
 if(!delta)return;e.preventDefault();
 const r=inkPanel.getBoundingClientRect(),br=get("boardContainer").getBoundingClientRect();
 resizeInkPanel(r.width+delta[0],r.height+delta[1],r.left-br.left,r.top-br.top);
});
window.addEventListener("resize",()=>{
 if(inkPanel.hidden||!inkPanel.style.height){
  inkPanel.style.left="";inkPanel.style.top="";inkPanel.style.bottom="";
  if(inkPanel.hidden){inkPanel.style.width="";inkPanel.style.height="";inkPanel.style.maxHeight="";}
 }else{
  const r=inkPanel.getBoundingClientRect(),br=get("boardContainer").getBoundingClientRect();
  resizeInkPanel(r.width,r.height,r.left-br.left,r.top-br.top);
 }
});
