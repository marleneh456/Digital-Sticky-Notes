/* Offline board export. No CDN or external service is required. */
(() => {
    'use strict';
    const canvasOf = (w,h) => Object.assign(document.createElement('canvas'), {width:w,height:h});
    const pause = () => new Promise(resolve => setTimeout(resolve,0));
    const imageFrom = src => new Promise((resolve,reject) => {
        const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('Cannot open image.')); img.src = src;
    });
    function cover(ctx, img, w, h) {
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        const scale = Math.max(w/iw,h/ih), dw = iw*scale, dh = ih*scale;
        ctx.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);
    }
    function base(ctx, design, w,h) {
        ctx.fillStyle = design.color || '#fff'; ctx.fillRect(0,0,w,h);
        if (design.id === 'grid') {
            ctx.fillStyle = '#cbd8e7';
            const x = ((w-24)/2)%24, y = ((h-24)/2)%24;
            for(let i=x-24;i<w;i+=24) ctx.fillRect(i,0,1,h);
            for(let i=y-24;i<h;i+=24) ctx.fillRect(0,i,w,1);
        } else if (design.id === 'cork' || design.id === 'sunrise') {
            const angle=(design.id==='cork'?125:135)*Math.PI/180, dx=Math.sin(angle),dy=-Math.cos(angle);
            const len=(Math.abs(w*dx)+Math.abs(h*dy))/2;
            const g=ctx.createLinearGradient(w/2-dx*len,h/2-dy*len,w/2+dx*len,h/2+dy*len);
            if(design.id==='cork'){g.addColorStop(0,'#e0b789');g.addColorStop(1,'#bd8855');}
            else {g.addColorStop(0,'#fff0bd');g.addColorStop(.55,'#f5c9d7');g.addColorStop(1,'#d6d8fa');}
            ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
        }
    }
    // Use the same local fonts and line layout for the board, PNG and every GIF frame.
    const fonts = Object.freeze({
        'Arial': 'Arial, sans-serif',
        'Calibri': 'Calibri, Carlito, Arial, sans-serif',
        'Aptos': 'Aptos, Calibri, Arial, sans-serif',
        'Verdana': 'Verdana, sans-serif',
        'Tahoma': 'Tahoma, sans-serif',
        'Trebuchet MS': '"Trebuchet MS", sans-serif',
        'Segoe UI': '"Segoe UI", Arial, sans-serif',
        'Georgia': 'Georgia, serif',
        'Times New Roman': '"Times New Roman", serif',
        'Cambria': 'Cambria, Georgia, serif',
        'Courier New': '"Courier New", monospace',
        'Consolas': 'Consolas, monospace',
        'Comic Sans MS': '"Comic Sans MS", cursive',
        'Impact': 'Impact, sans-serif',
        'Serif': 'serif', 'Sans Serif': 'sans-serif', 'Monospace': 'monospace'
    });
    window.stickyFonts = fonts;
    const textMeasure = canvasOf(1,1).getContext('2d');
    // Character ranges for text styles; paragraph ranges for lists (including the end sentinel).
    const validHighlight = value => typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
    const formatBase = (n,key) => key==='fontFamily' ? (Object.hasOwn(fonts,n.fontFamily)?n.fontFamily:'Arial') : key==='textColor' ? (validHighlight(n.type==='text'?n.color:n.textColor)?(n.type==='text'?n.color:n.textColor).toLowerCase():'#000000') : key==='highlight' ? (validHighlight(n.highlight)?n.highlight.toLowerCase():'') : key==='listStyle' ? (['bullet','number','checkbox','checked'].includes(n.listStyle)?n.listStyle:'none') : key==='indent' ? Math.max(0,Math.min(8,Math.floor(Number(n.indent)||0))) : key==='align' ? (['left','center','right'].includes(n.align)?n.align:n.type==='text'?'left':'center') : key==='bold' ? (n.bold ?? n.type!=='text') : !!n[key];
    function expandedFormat(n,key) {
        const len=String(n.text??'').length+(['listStyle','indent','align'].includes(key)?1:0);
        const values=Array(len).fill(formatBase(n,key));
        for(const r of n.formatRuns?.[key]||[]) {
            if(!Number.isInteger(r.start)||!Number.isInteger(r.end)||r.start<0||r.end<=r.start)continue;
            if(key==='fontFamily'?!Object.hasOwn(fonts,r.value):key==='textColor'?!validHighlight(r.value):key==='highlight'?(r.value!==''&&!validHighlight(r.value)):key==='listStyle'?!['none','bullet','number','checkbox','checked'].includes(r.value):key==='indent'?(!Number.isInteger(r.value)||r.value<0||r.value>8):key==='align'?!['left','center','right'].includes(r.value):typeof r.value!=='boolean')continue;
            values.fill(['highlight','textColor'].includes(key)?r.value.toLowerCase():r.value,Math.min(len,r.start),Math.min(len,r.end));
        }
        return values;
    }
    window.stickyFormatBase=formatBase;
    window.stickyExpandedFormat=expandedFormat;
    // Mixed-size text uses one measured layout for the live board and both export formats.
    function mixedTextLayout(n) {
        const isText=n.type==='text', size=Math.max(8,Math.min(144,Number(n.fontSize)||(isText?24:16)));
        const family=Object.hasOwn(fonts,n.fontFamily)?fonts[n.fontFamily]:fonts.Arial;
        const fontFor=(z,b=formatBase(n,'bold'),i=formatBase(n,'italic'),f=formatBase(n,'fontFamily'))=>`${i?'italic':'normal'} ${b?'bold':'normal'} ${z}px ${fonts[f]||family}`;
        const padding=isText?6:15, width=Number(isText?n.width:n.size)||150, height=Number(isText?n.height:n.size)||150;
        const fullWidth=Math.max(1,width-2*padding);
        const text=String(n.text??''), sizes=Array(text.length).fill(size);
        for(const r of n.sizeRuns||[]) {
            if(!Number.isInteger(r.start)||!Number.isInteger(r.end)||!Number.isFinite(r.size))continue;
            sizes.fill(Math.max(8,Math.min(144,r.size)),Math.max(0,r.start),Math.min(sizes.length,r.end));
        }
        const bold=expandedFormat(n,'bold'), italic=expandedFormat(n,'italic'), strike=expandedFormat(n,'strike'), lists=expandedFormat(n,'listStyle'), highlights=expandedFormat(n,'highlight'), colors=expandedFormat(n,'textColor'), families=expandedFormat(n,'fontFamily'),underlines=expandedFormat(n,'underline'),indents=expandedFormat(n,'indent'),alignments=expandedFormat(n,'align');
        const list=lists.some(v=>v!=='none');
        const makeSeg=(text,z,b=formatBase(n,'bold'),i=formatBase(n,'italic'),st=formatBase(n,'strike'),highlight='',color=formatBase(n,'textColor'),f=formatBase(n,'fontFamily'),underline=false)=>{
            const font=fontFor(z,b,i,f);textMeasure.font=font;
            const m=textMeasure.measureText(text);
            return {text,size:z,font,strike:st,underline,highlight,color,width:m.width,ascent:m.fontBoundingBoxAscent??z*.8,descent:m.fontBoundingBoxDescent??z*.2};
        };
        const base=makeSeg('',size);
        const count=text.split('\n').filter(p=>p.trim()).length;
        const rows=[];
        const align=formatBase(n,'align');
        function segments(chars) {
            const groups=[];
            for(const c of chars) {
                const prev=groups[groups.length-1];
                if(prev&&prev.size===c.size&&prev.bold===c.bold&&prev.italic===c.italic&&prev.strike===c.strike&&prev.underline===c.underline&&prev.highlight===c.highlight&&prev.color===c.color&&prev.family===c.family)prev.text+=c.text;else groups.push({...c});
            }
            return groups.map(g=>makeSeg(g.text,g.size,g.bold,g.italic,g.strike,g.highlight,g.color,g.family,g.underline));
        }
        const measure=chars=>segments(chars).reduce((a,b)=>a+b.width,0);
        let offset=0,index=0,previousList='none',paragraphIndex=0;
        for(const paragraph of text.split('\n')) {
            let line=[],first=true;
            const style=lists[offset+paragraph.length]||'none';
            const lineAlign=alignments[offset+paragraph.length]||align;
            if(style!==previousList)index=0;
            previousList=style;
            const paragraphList=style!=='none';
            const checkbox=style==='checkbox'||style==='checked';
            const paragraphIndent=Math.min(fullWidth*.65,(indents[offset+paragraph.length]||0)*18);
            const markerIndent=paragraphList?Math.min((fullWidth-paragraphIndent)*.6,checkbox?Math.ceil(size*1.3):Math.ceil(makeSeg(style==='number'?`${Math.max(1,count)}. `:'• ',size).width+size*.25)):0;
            const indent=paragraphIndent+markerIndent;
            const max=Math.max(1,fullWidth-indent);
            const markerText=paragraphList&&/[^\s\u200b-\u200d\u2060\ufeff]/u.test(paragraph)?(checkbox?(style==='checked'?'☑':'☐'):style==='number'?`${++index}.`:'•'):'';
            // Resolve the marker color from this paragraph's first visible character.
            // Do this before wrapping advances offset, and share it with canvas export.
            const firstVisible=paragraph.search(/[^\s\u200b-\u200d\u2060\ufeff]/u);
            const markerColor=firstVisible<0?base.color:colors[offset+firstVisible]||base.color;
            const push=()=>{
                while(line.length&&/^\s$/u.test(line[line.length-1].text))line.pop();
                const segs=segments(line), marker=first&&markerText?{...makeSeg(markerText,size),color:markerColor}:null;
                if(marker&&checkbox)Object.assign(marker,{checkbox:true,checked:style==='checked',boxSize:Math.max(1,Math.min(size*.82,markerIndent*.82)),hitWidth:markerIndent});
                const all=[...segs,...(marker?[marker]:[])];if(!all.length)all.push(base);
                const asc=Math.max(...all.map(v=>v.ascent)),desc=Math.max(...all.map(v=>v.descent));
                const rowHeight=Math.max(asc+desc,Math.max(...all.map(v=>v.size))*(isText?1.25:1.125));
                const total=segs.reduce((a,b)=>a+b.width,0);
                const x=paragraphList||paragraphIndent>0?indent:lineAlign==='left'?0:lineAlign==='right'?fullWidth-total:(fullWidth-total)/2;
                rows.push({segments:segs,marker,height:rowHeight,baseline:asc+(rowHeight-asc-desc)/2,x,markerX:paragraphIndent,text:segs.map(v=>v.text).join(''),paragraphIndex});
                first=false;line=[];
            };
            for(const token of paragraph.match(/\s+|\S+/gu)||[]) {
                const chars=[];
                for(const ch of token) {
                    const z=sizes[offset]||size, fmt={size:z,bold:bold[offset],italic:italic[offset],strike:strike[offset],underline:underlines[offset],highlight:highlights[offset],color:colors[offset],family:families[offset]};offset+=ch.length;
                    if(ch==='\t')for(let j=0;j<4;j++)chars.push({text:' ',...fmt});
                    else chars.push({text:ch,...fmt});
                }
                if(line.length&&!/^\s+$/u.test(token)&&measure(line.concat(chars))>max)push();
                for(const c of chars) {
                    if(line.length&&measure(line.concat(c))>max){push();if(/^\s$/u.test(c.text))continue;}
                    line.push(c);
                }
            }
            push();offset++;paragraphIndex++;
        }
        const totalHeight=rows.reduce((a,b)=>a+b.height,0);
        const top=isText||list?0:Math.max(0,(height-2*padding-totalHeight)/2);
        return {mixed:true,font:fontFor(size),size,padding,rows,top,color:(isText?n.color:n.textColor)||'#000000',align,list,strike:!!n.strike};
    }
    function textLayout(n) {
        if(['checkbox','checked'].includes(formatBase(n,'listStyle')) || formatBase(n,'highlight') || formatBase(n,'underline') || formatBase(n,'indent') || n.sizeRuns?.length || Object.values(n.formatRuns||{}).some(r=>r.length)) return mixedTextLayout(n);
        const isText = n.type === 'text';
        const size = Math.max(8, Math.min(144, Number(n.fontSize) || (isText ? 24 : 16)));
        const family = Object.hasOwn(fonts, n.fontFamily) ? fonts[n.fontFamily] : fonts.Arial;
        const bold = n.bold ?? !isText;
        const font = `${n.italic ? 'italic' : 'normal'} ${bold ? 'bold' : 'normal'} ${size}px ${family}`;
        const padding = isText ? 6 : 15, lineHeight = size * (isText ? 1.25 : 1.125);
        const width = Number(isText ? n.width : n.size) || 150;
        const height = Number(isText ? n.height : n.size) || 150;
        const paragraphs = String(n.text ?? '').replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n');
        const list = ['bullet','number'].includes(n.listStyle);
        textMeasure.font = font;
        const count = paragraphs.filter(p => p.trim()).length;
        const fullWidth = Math.max(1, width - 2*padding);
        const indent = list ? Math.min(fullWidth * .6, Math.ceil(textMeasure.measureText(n.listStyle === 'number' ? `${Math.max(1,count)}. ` : '• ').width + size*.25)) : 0;
        const max = Math.max(1, fullWidth - indent);
        const rows = [];
        let index = 0, paragraphIndex=0;
        for (const paragraph of paragraphs) {
            const marker = list && paragraph.trim() ? (n.listStyle === 'number' ? `${++index}.` : '•') : '';
            let first = true, line = '';
            const push = text => { rows.push({text, marker:first ? marker : '',paragraphIndex}); first = false; };
            for (const token of paragraph.match(/\s+|\S+/gu) || []) {
                if (line && textMeasure.measureText(line+token).width > max && !/^\s+$/u.test(token)) {
                    push(line.trimEnd()); line = '';
                }
                for (const char of token) {
                    if (line && textMeasure.measureText(line+char).width > max) {
                        push(line.trimEnd()); line = '';
                        if (/^\s$/u.test(char)) continue;
                    }
                    line += char;
                }
            }
            push(line);paragraphIndex++;
        }
        const align = list ? 'left' : formatBase(n,'align');
        const top = isText || list ? 0 : Math.max(0, (height - 2*padding - rows.length*lineHeight)/2);
        const color = (isText ? n.color : n.textColor) || '#000000';
        return {font, size, lineHeight, padding, rows, lines:rows.map(r=>r.text), align, top, color, list, indent, strike:!!n.strike};
    }
    function noteImageLayout(note,images=[]){
        const layout=textLayout(note);
        if(!images.length)return {...layout,imageSlots:[],requiredSize:0};
        const rows=[], imageSlots=[];
        const paragraphs=String(note.text??'').split('\n').length;
        const groups=new Map();
        for(const image of images){
            if(!Number.isInteger(image.lineAfter))continue;
            const line=Math.max(0,Math.min(paragraphs,image.lineAfter));
            if(!groups.has(line))groups.set(line,[]);
            groups.get(line).push(image);
        }
        let y=layout.padding;
        function insertImages(line){
            for(const item of groups.get(line)||[]){
                const room=Math.max(1,note.size-layout.padding*2),ratio=Math.min(1,room/item.width);
                const width=item.width*ratio,height=item.height*ratio,gap=6;
                imageSlots.push({item,x:(note.size-width)/2,y:y+gap,width,height});
                rows.push({imageGap:true,height:height+gap*2});y+=height+gap*2;
            }
        }
        insertImages(0);
        for(let i=0;i<layout.rows.length;i++){
            const row=layout.rows[i];rows.push(row);y+=row.height||layout.lineHeight;
            if(i===layout.rows.length-1||layout.rows[i+1].paragraphIndex!==row.paragraphIndex)insertImages(row.paragraphIndex+1);
        }
        return {...layout,top:0,rows,imageSlots,requiredSize:Math.ceil(y+layout.padding)};
    }
    window.stickyNoteImageLayout=noteImageLayout;
    function paintTextRows(ctx, layout, w, h) {
        if(layout.mixed) {
            ctx.fillStyle=layout.color;ctx.textAlign='left';ctx.textBaseline='alphabetic';
            const left=-w/2+layout.padding;let y=-h/2+layout.padding+layout.top;
            for(const row of layout.rows) {
                if(row.imageGap){y+=row.height;continue;}
                const baseline=y+row.baseline;
                const paint=(seg,x,marker=false)=>{
                    if(seg.highlight&&!marker&&seg.width>0){
                        ctx.fillStyle=seg.highlight;
                        ctx.fillRect(left+x,baseline-seg.ascent,seg.width,seg.ascent+seg.descent);
                    }
                    ctx.fillStyle=seg.color||layout.color;ctx.font=seg.font;ctx.fillText(seg.text,left+x,baseline);
                    if(seg.strike&&!marker&&seg.text)ctx.fillRect(left+x,baseline-seg.size*.29,seg.width,Math.max(1,seg.size/16));
                    if(seg.underline&&!marker&&seg.text)ctx.fillRect(left+x,baseline+Math.max(1,seg.size*.10),seg.width,Math.max(1,seg.size/16));
                };
                if(row.marker?.checkbox){
                    const m=row.marker,z=m.boxSize,x=left+(row.markerX||0),top=y+(row.height-z)/2,stroke=Math.max(.8,z*.08);
                    ctx.save();ctx.strokeStyle=m.color||layout.color;ctx.lineWidth=stroke;ctx.lineCap='round';ctx.lineJoin='round';
                    ctx.strokeRect(x+stroke/2,top+stroke/2,z-stroke,z-stroke);
                    if(m.checked){
                        ctx.beginPath();ctx.moveTo(x+z*.22,top+z*.49);ctx.lineTo(x+z*.43,top+z*.70);ctx.lineTo(x+z*.79,top+z*.29);ctx.stroke();
                    }
                    ctx.restore();
                }else if(row.marker)paint(row.marker,row.markerX||0,true);
                let x=row.x;for(const seg of row.segments){paint(seg,x);x+=seg.width;}
                y+=row.height;
            }
            return;
        }
        ctx.font=layout.font; ctx.fillStyle=layout.color; ctx.textAlign=layout.align; ctx.textBaseline='middle';
        const left = -w/2+layout.padding;
        const x = layout.align==='left' ? left+layout.indent : layout.align==='right' ? w/2-layout.padding : 0;
        let cursorY=-h/2+layout.padding+layout.top;
        layout.rows.forEach(row=>{
            if(row.imageGap){cursorY+=row.height;return;}
            const y=cursorY+layout.lineHeight/2;
            cursorY+=layout.lineHeight;
            if (layout.list && row.marker) ctx.fillText(row.marker,left,y);
            ctx.fillText(row.text,x,y);
            if (layout.strike && row.text) {
                const width=ctx.measureText(row.text).width;
                const start=layout.align==='center'?x-width/2:layout.align==='right'?x-width:x;
                const thickness=Math.max(1,layout.size/16);
                ctx.fillRect(start,y-thickness/2,width,thickness);
            }
        });
    }
    window.stickyTextLayout = textLayout;
    function paintNotes(ctx, notes, w,h, images) {
        ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
        for(const n of notes){
            if (n.type === 'image') {
                const img = images.get(n.source);
                if (!img) throw new Error('Board image is missing.');
                const iw = Number(n.width), ih = Number(n.height);
                ctx.save(); ctx.translate(Number(n.x)+iw/2,Number(n.y)+ih/2); ctx.rotate((Number(n.rotation)||0)*Math.PI/180);
                ctx.drawImage(img,-iw/2,-ih/2,iw,ih); ctx.restore(); continue;
            }
            if (n.type === 'text') {
                const tw = Number(n.width), th = Number(n.height), layout = textLayout(n);
                ctx.save(); ctx.translate(Number(n.x)+tw/2,Number(n.y)+th/2); ctx.rotate((Number(n.rotation)||0)*Math.PI/180);
                ctx.beginPath(); ctx.rect(-tw/2+layout.padding,-th/2+layout.padding,Math.max(0,tw-2*layout.padding),Math.max(0,th-2*layout.padding)); ctx.clip();
                paintTextRows(ctx,layout,tw,th);
                ctx.restore(); continue;
            }
            const s=Number(n.size)||150;
            ctx.save();ctx.translate(Number(n.x)+s/2,Number(n.y)+s/2);ctx.rotate((Number(n.rotation)||0)*Math.PI/180);
            ctx.fillStyle=n.color||'#fff740';ctx.shadowColor='rgba(0,0,0,.2)';ctx.shadowOffsetX=5;ctx.shadowOffsetY=5;ctx.shadowBlur=10;
            ctx.fillRect(-s/2,-s/2,s,s);ctx.shadowColor='transparent';
            const layout = textLayout(n);
            ctx.beginPath();ctx.rect(-s/2+layout.padding,-s/2+layout.padding,Math.max(0,s-2*layout.padding),Math.max(0,s-2*layout.padding));ctx.clip();
            paintTextRows(ctx,layout,s,s);ctx.restore();
        }
        ctx.restore();
    }
    // Read GIF89a/GIF87a blocks, including frame delays, palettes, interlacing and disposal.
    function readGif(buffer){
        const a=new Uint8Array(buffer);let p=0;const byte=()=>{if(p>=a.length)throw new Error('Incomplete GIF.');return a[p++];};
        const u16=()=>byte()|(byte()<<8), take=n=>{if(p+n>a.length)throw new Error('Incomplete GIF.');const v=a.subarray(p,p+n);p+=n;return v;};
        const str=n=>String.fromCharCode(...take(n));const header=str(6);if(!/^GIF8[79]a$/.test(header))throw new Error('Invalid GIF file.');
        const width=u16(),height=u16(),flags=byte(),bg=byte();byte();
        if(!width||!height||width*height>20000000)throw new Error('GIF dimensions are too large.');
        const global=flags&128?take(3*(2<<(flags&7))):null;
        const blocks=()=>{let n, chunks=[],len=0;while((n=byte())){const b=take(n);chunks.push(b);len+=n;}const out=new Uint8Array(len);let pos=0;for(const b of chunks){out.set(b,pos);pos+=b.length;}return out;};
        let gce={delay:0,disposal:0,transparent:-1},loop=null;const frames=[];
        while(p<a.length){const tag=byte();if(tag===0x3b)break;
            if(tag===0x21){const ext=byte();if(ext===0xf9){if(byte()!==4)throw new Error('Invalid GIF control block.');const f=byte(),delay=u16(),trans=byte();byte();gce={delay,disposal:(f>>2)&7,transparent:f&1?trans:-1};}
                else if(ext===0xff){const name=str(byte()),data=blocks();if((name==='NETSCAPE2.0'||name==='ANIMEXTS1.0')&&data.length>=3&&data[0]===1)loop=data[1]|data[2]<<8;}
                else {blocks();if(ext===0x01)gce={delay:0,disposal:0,transparent:-1};}continue;}
            if(tag!==0x2c)throw new Error('Unsupported GIF block.');
            const x=u16(),y=u16(),w=u16(),h=u16(),f=byte();if(!w||!h||w*h>20000000)throw new Error('GIF frame is too large.');
            const palette=f&128?take(3*(2<<(f&7))):global;if(!palette)throw new Error('Missing GIF color table.');
            const min=byte(),data=blocks();frames.push({x,y,w,h,palette,min,data,interlaced:!!(f&64),...gce});gce={delay:0,disposal:0,transparent:-1};
        }
        if(!frames.length)throw new Error('GIF has no frames.');return {width,height,bg,global,frames,loop};
    }
    function decodeLZW(frame){
        const {min,data,w,h}=frame;if(min<2||min>8)throw new Error('Invalid GIF compression.');
        const clear=1<<min,end=clear+1,prefix=new Int16Array(4096),suffix=new Uint8Array(4096),stack=new Uint8Array(4097),out=new Uint8Array(w*h);
        for(let i=0;i<clear;i++)suffix[i]=i;
        let next=end+1,bits=min+1,bit=0,pos=0,old=-1,first=0;
        const read=()=>{let v=0;for(let i=0;i<bits;i++,bit++)v|=((data[bit>>3]>>(bit&7))&1)<<i;return v;};
        while(bit+bits<=data.length*8&&pos<out.length){let code=read();if(code===clear){next=end+1;bits=min+1;old=-1;continue;}if(code===end)break;
            const current=code;let top=0;if(code===next&&old>=0){stack[top++]=first;code=old;}else if(code>=next)throw new Error('Invalid GIF code.');
            while(code>=clear){if(top>=4096||code>=next)throw new Error('Invalid GIF dictionary.');stack[top++]=suffix[code];code=prefix[code];}
            first=suffix[code];stack[top++]=first;while(top&&pos<out.length)out[pos++]=stack[--top];
            if(old>=0&&next<4096){prefix[next]=old;suffix[next]=first;next++;if(next===(1<<bits)&&bits<12)bits++;}old=current;
        }
        if(pos!==out.length)throw new Error('Incomplete GIF frame.');return out;
    }
    function* composeGif(gif){
        const surface=canvasOf(gif.width,gif.height),ctx=surface.getContext('2d',{willReadFrequently:true});
        const background=(f,x,y,w,h)=>{ctx.clearRect(x,y,w,h);if(f.transparent<0&&gif.global&&gif.bg*3+2<gif.global.length){const i=gif.bg*3;ctx.fillStyle=`rgb(${gif.global[i]},${gif.global[i+1]},${gif.global[i+2]})`;ctx.fillRect(x,y,w,h);}};
        background(gif.frames[0],0,0,gif.width,gif.height);
        for(const f of gif.frames){
            const backup=f.disposal===3?ctx.getImageData(0,0,gif.width,gif.height):null;
            const pixels=decodeLZW(f), patch=canvasOf(f.w,f.h), pc=patch.getContext('2d'), im=pc.createImageData(f.w,f.h);let src=0;
            const row=y=>{for(let x=0;x<f.w;x++){const c=pixels[src++];if(c===f.transparent)continue;const i=(y*f.w+x)*4,j=c*3;im.data[i]=f.palette[j];im.data[i+1]=f.palette[j+1];im.data[i+2]=f.palette[j+2];im.data[i+3]=255;}};
            if(f.interlaced){for(const [start,step] of [[0,8],[4,8],[2,4],[1,2]])for(let y=start;y<f.h;y+=step)row(y);}else for(let y=0;y<f.h;y++)row(y);
            pc.putImageData(im,0,0);ctx.drawImage(patch,f.x,f.y);yield {surface,delay:f.delay};
            if(f.disposal===2)background(f,f.x,f.y,f.w,f.h);else if(backup)ctx.putImageData(backup,0,0);
        }
    }
    // Median-cut palette, local to each frame. Retain exact colors when <=256.
    function quantize(rgba){
        const n=rgba.length/4,indices=new Uint8Array(n),palette=new Uint8Array(768),exact=new Map();let overflow=false;
        for(let i=0,j=0;i<rgba.length;i+=4,j++){const key=(rgba[i]<<16)|(rgba[i+1]<<8)|rgba[i+2];let idx=exact.get(key);if(idx===undefined){idx=exact.size;if(idx===256){overflow=true;break;}exact.set(key,idx);palette.set([rgba[i],rgba[i+1],rgba[i+2]],idx*3);}indices[j]=idx;}
        if(!overflow)return {indices,palette};
        const count=new Uint32Array(32768),rs=new Uint32Array(32768),gs=new Uint32Array(32768),bs=new Uint32Array(32768),keys=[];
        const bin=(r,g,b)=>((r>>3)<<10)|((g>>3)<<5)|(b>>3);
        for(let i=0;i<rgba.length;i+=4){const r=rgba[i],g=rgba[i+1],b=rgba[i+2],k=bin(r,g,b);if(!count[k]++)keys.push(k);rs[k]+=r;gs[k]+=g;bs[k]+=b;}
        function box(ks){let lo=[31,31,31],hi=[0,0,0],total=0;for(const k of ks){const v=[k>>10,(k>>5)&31,k&31];total+=count[k];for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],v[i]);hi[i]=Math.max(hi[i],v[i]);}}const ranges=hi.map((v,i)=>v-lo[i]);const axis=ranges.indexOf(Math.max(...ranges));return {ks,total,axis,score:ks.length>1?ranges[axis]*Math.sqrt(total):0};}
        const boxes=[box(keys)];while(boxes.length<256){let b=0;for(let i=1;i<boxes.length;i++)if(boxes[i].score>boxes[b].score)b=i;const chosen=boxes[b];if(!chosen.score)break;const shift=[10,5,0][chosen.axis];chosen.ks.sort((a,b)=>((a>>shift)&31)-((b>>shift)&31));let sum=0,cut=0;while(cut<chosen.ks.length-1&&sum<chosen.total/2)sum+=count[chosen.ks[cut++]];cut=Math.max(1,cut);boxes.splice(b,1,box(chosen.ks.slice(0,cut)),box(chosen.ks.slice(cut)));}
        const map=new Uint8Array(32768);boxes.forEach((b,i)=>{let r=0,g=0,bl=0;for(const k of b.ks){map[k]=i;r+=rs[k];g+=gs[k];bl+=bs[k];}palette.set([Math.round(r/b.total),Math.round(g/b.total),Math.round(bl/b.total)],i*3);});
        for(let i=0,j=0;i<rgba.length;i+=4,j++)indices[j]=map[bin(rgba[i],rgba[i+1],rgba[i+2])];return {indices,palette};
    }
    function encodeLZW(indices){
        const bytes=[];let buffer=0,used=0,size=9,next=258,dict=new Map();
        const emit=code=>{buffer|=code<<used;used+=size;while(used>=8){bytes.push(buffer&255);buffer>>>=8;used-=8;}};
        emit(256);let prefix=indices[0];
        for(let i=1;i<indices.length;i++){const v=indices[i],key=(prefix<<8)|v,found=dict.get(key);if(found!==undefined){prefix=found;continue;}
            emit(prefix);if(next<4096){dict.set(key,next++);if(next>(1<<size)&&size<12)size++;}else{emit(256);dict.clear();next=258;size=9;}prefix=v;
        }
        emit(prefix);if(next===(1<<size)&&size<12)size++;emit(257);if(used)bytes.push(buffer&255);return Uint8Array.from(bytes);
    }
    const word=n=>[n&255,(n>>8)&255];const arr=(...n)=>Uint8Array.from(n);const ascii=s=>Uint8Array.from(s,c=>c.charCodeAt(0));
    function gifWriter(w,h,loop){
        const parts=[ascii('GIF89a'),arr(...word(w),...word(h),0x70,0,0)];
        if(loop!==null)parts.push(arr(0x21,0xff,11),ascii('NETSCAPE2.0'),arr(3,1,...word(loop),0));
        return {add(rgba,delay){const {indices,palette}=quantize(rgba),compressed=encodeLZW(indices);
            parts.push(arr(0x21,0xf9,4,4,...word(delay),0,0,0x2c,0,0,0,0,...word(w),...word(h),0x87),palette,arr(8));
            for(let i=0;i<compressed.length;i+=255){const chunk=compressed.subarray(i,i+255);parts.push(arr(chunk.length),chunk);}parts.push(arr(0));},
            finish(){return new Blob([...parts,arr(0x3b)],{type:'image/gif'});}};
    }
    function download(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    const gcd=(a,b)=>b?gcd(b,a%b):a;
    const gifDelay=f=>f.delay<=1?10:f.delay; // Browser-equivalent timing for very short frames in mixed GIFs.
    function makeTimeline(gifs) {
        if (gifs.length===1) return {single:true, loop:gifs[0].loop, count:gifs[0].frames.length};
        const durations=gifs.map(g=>g.frames.reduce((sum,f)=>sum+gifDelay(f),0));
        let cycle=1;
        for(const d of durations){cycle=cycle/gcd(cycle,d)*d;if(cycle>6000)break;}
        // Avoid huge least-common-multiple animations. Use the longest cycle when necessary.
        if(cycle>6000)cycle=Math.max(...durations);
        const states=gifs.map(g=>({i:0,next:gifDelay(g.frames[0])}));
        const events=[];let time=0;
        while(time<cycle){
            const next=Math.min(cycle,...states.map(s=>s.next));
            const advance=[];
            states.forEach((s,i)=>{if(s.next===next){advance.push(i);s.i=(s.i+1)%gifs[i].frames.length;s.next+=gifDelay(gifs[i].frames[s.i]);}});
            events.push({delay:next-time,advance});time=next;
            if(events.length>2000)throw new Error('This combination produces more than 2,000 GIF frames. Try fewer or shorter GIFs.');
        }
        return {single:false,loop:0,count:events.length,events};
    }
    window.exportStickyBoard=async ({wallpaper,design,notes,width,height,boardNumber,source,progress})=>{
        const wallpaperGif=wallpaper.startsWith('gif:')||wallpaper.startsWith('data:image/gif');
        const items=new Map();
        if(source)items.set(source,wallpaperGif);
        for(const n of notes)if(n.type==='image')items.set(n.source,n.isGif);
        const images=new Map(), gifs=[];
        progress('Reading board images…');await pause();
        for(const [src,isGif] of items){
            if(isGif){const response=await fetch(src);if(!response.ok)throw new Error('Cannot read a GIF.');gifs.push({src,gif:readGif(await response.arrayBuffer())});}
            else images.set(src,await imageFrom(src));
        }
        const paint=ctx=>{base(ctx,design,width,height);if(source)cover(ctx,images.get(source),width,height);paintNotes(ctx,notes,width,height,images);};
        if(gifs.length){
            const timeline=makeTimeline(gifs.map(g=>g.gif));
            const scale=Math.min(1,1280/Math.max(width,height),Math.sqrt(80000000/(width*height*timeline.count)));
            const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale)),c=canvasOf(w,h),ctx=c.getContext('2d',{willReadFrequently:true});
            ctx.scale(w/width,h/height);const writer=gifWriter(w,h,timeline.loop);let i=0;
            const frame=async delay=>{paint(ctx);writer.add(ctx.getImageData(0,0,w,h).data,delay);progress(`Creating GIF: ${++i} / ${timeline.count} frames`);await pause();};
            if(timeline.single){const g=gifs[0];for(const f of composeGif(g.gif)){images.set(g.src,f.surface);await frame(f.delay);}}
            else {
                const iterators=gifs.map(g=>composeGif(g.gif));
                const nextFrame=j=>{let n=iterators[j].next();if(n.done){iterators[j]=composeGif(gifs[j].gif);n=iterators[j].next();}images.set(gifs[j].src,n.value.surface);};
                gifs.forEach((_,j)=>nextFrame(j));
                for(const event of timeline.events){await frame(event.delay);for(const j of event.advance)nextFrame(j);}
            }
            download(writer.finish(),`board-${boardNumber}.gif`);return 'gif';
        }else{
            progress('Creating PNG…');await pause();const scale=Math.min(2,4096/Math.max(width,height),Math.sqrt(16000000/(width*height))),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
            const c=canvasOf(w,h),ctx=c.getContext('2d');ctx.scale(w/width,h/height);paint(ctx);
            const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));if(!blob)throw new Error('PNG could not be created.');download(blob,`board-${boardNumber}.png`);return 'png';
        }
    };
})();
