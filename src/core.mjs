import pixelmatch from "../vendor/pixelmatch.mjs";

const MAX_SIDE = 8192;
const MAX_PIXELS = 8388608;
const MAX_BYTES = 24 * 1024 * 1024;
const MAX_MASKS = 128;
const MAX_LAYOUT = 64 * 1024;
const FILL = Object.freeze([32,38,53,255]);
const HIGHLIGHT = Object.freeze([228,54,47]);
const VERSION = "maskpair-layout/1";
const integer = Number.isSafeInteger;

function dimensions(width, height) {
  if (!integer(width) || !integer(height) || width < 1 || height < 1 ||
      width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw Error("dimensions");
  }
}

// Check dimensions before decoding. Accept a single static, non-interlaced PNG.
// Limiting the decoded size avoids relying on the compressed file size alone.
function pngSize(bytes) {
  const sig = [137,80,78,71,13,10,26,10];
  if (!(bytes instanceof Uint8Array) || bytes.length < 45 || bytes.length > MAX_BYTES ||
      sig.some((value,i) => bytes[i] !== value)) throw Error("png");
  const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const width = v.getUint32(16), height = v.getUint32(20);
  dimensions(width,height);
  let data = false, end = false, count = 0;
  for (let i=8; i<bytes.length;) {
    if (i+12>bytes.length || ++count>20000) throw Error("png");
    const n = v.getUint32(i);
    const type = String.fromCharCode(...bytes.subarray(i+4,i+8));
    if (n > bytes.length-i-12 || (count===1) !== (type==="IHDR")) throw Error("png");
    if (type==="IHDR" && (n!==13 || bytes[i+20]!==0 || bytes[i+19]!==0 || bytes[i+18]!==0)) {
      throw Error("png");
    }
    if (["acTL","fcTL","fdAT"].includes(type)) throw Error("animated");
    if (type==="IDAT") data=true;
    i += n+12;
    if (type==="IEND") {
      if (n || i!==bytes.length) throw Error("png");
      end=true;
    }
  }
  if (!data || !end) throw Error("png");
  return {width,height};
}

function box(rect,width,height) {
  if (!Array.isArray(rect) || rect.length!==4 || !rect.every(integer)) throw Error("box");
  const [x,y,w,h] = rect;
  if (x<0 || y<0 || w<1 || h<1 || x+w>width || y+h>height) throw Error("box");
  return [x,y,w,h];
}

function layout(width,height,masks=[],threshold=0.1,includeAA=false) {
  dimensions(width,height);
  if (!Array.isArray(masks) || masks.length>MAX_MASKS ||
      !Number.isFinite(threshold) || threshold<0 || threshold>1 || typeof includeAA!=="boolean") {
    throw Error("settings");
  }
  return {format:VERSION,width,height,threshold,includeAA,
          masks:masks.map(r=>box(r,width,height))};
}

function parseLayout(text,width,height) {
  if (typeof text!=="string" || text.length > MAX_LAYOUT) throw Error("settings");
  let raw;
  try {
    raw=JSON.parse(text.replace(/^\uFEFF/,""));
    // This format allows exactly one flat object. No nested keys or duplicate
    // spelling (including alternate escapes) can shadow an earlier mask array.
    const names = [...text.matchAll(/("(?:\\.|[^"\\])*")\s*:/g)].map(m=>JSON.parse(m[1]));
    if (names.length!==6 || new Set(names).size!==6 ||
        Object.keys(raw).sort().join()!=="format,height,includeAA,masks,threshold,width" ||
        raw.format!==VERSION) throw Error();
  } catch { throw Error("settings"); }
  if (width!==raw.width || height!==raw.height) throw Error("size");
  return layout(width,height,raw.masks,raw.threshold,raw.includeAA);
}

function fromDrag(a,b,width,height) {
  dimensions(width,height);
  const values = [a.x,a.y,b.x,b.y];
  if (!values.every(Number.isFinite)) return null;
  const left = Math.floor(Math.max(0,Math.min(a.x,b.x)));
  const top = Math.floor(Math.max(0,Math.min(a.y,b.y)));
  const right = Math.ceil(Math.min(width,Math.max(a.x,b.x)));
  const bottom = Math.ceil(Math.min(height,Math.max(a.y,b.y)));
  return left<right && top<bottom ? [left,top,right-left,bottom-top] : null;
}

function union(config) {
  const {width,height,masks}=config;
  const blocked=new Uint8Array(width*height);
  for (const [x,y,w,h] of masks) {
    for (let i=y*width+x; i<(y+h)*width+x; i+=width) blocked.fill(1,i,i+w);
  }
  return blocked;
}

function flatten(rgba,blocked) {
  if (!(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray) ||
      rgba.length!==blocked.length*4) throw Error("size");
  const out = new Uint8ClampedArray(rgba.length);
  for (let p=0, i=0; p<blocked.length; p++, i+=4) {
    out[i+3]=255;
    if (blocked[p]) {
      out[i]=FILL[0]; out[i+1]=FILL[1]; out[i+2]=FILL[2];
      continue;
    }
    const a=rgba[i+3];
    if (a===255) {
      out[i]=rgba[i]; out[i+1]=rgba[i+1]; out[i+2]=rgba[i+2];
    } else {
      for (let k=0;k<3;k++) out[i+k]=255-Math.round((255-rgba[i+k])*a/255);
    }
  }
  return out;
}

// Summarize 8-connected clusters of occupied 12 px tiles. The exact count
// always comes from the pixel mask. Bounds are for navigation only.
function regionsAndDiff(diff,left,blocked,width,height) {
  const tile=12, columns=Math.ceil(width/tile), rows=Math.ceil(height/tile);
  const n=columns*rows;
  // Independent from the 12 px navigation tiles. Store one bit per coarse
  // cell, never a crop, pixel value, mask shape or exact pixel count.
  const cols=Math.max(1,Math.min(16,Math.floor(width/32)));
  const bands=Math.max(1,Math.min(10,Math.floor(height/32)));
  const activity=new Uint8Array(cols*bands);
  const columnIndex=Uint8Array.from({length:width},(_,x)=>Math.floor(x*cols/width));
  const counts=new Uint16Array(n), xmin=new Uint16Array(n), xmax=new Uint16Array(n);
  const ymin=new Uint16Array(n), ymax=new Uint16Array(n);
  let hidden=0;
  for (let y=0,p=0; y<height; y++) {
    const base=Math.floor(y/tile)*columns, mapBase=Math.floor(y*bands/height)*cols;
    for (let x=0; x<width; x++,p++) {
      const i=p*4;
      if (blocked[p]) {
        hidden++;
        diff[i]=FILL[0];diff[i+1]=FILL[1];diff[i+2]=FILL[2];
      } else if (diff[i+3]) {
        activity[mapBase+columnIndex[x]]=1;
        const j=base+Math.floor(x/tile);
        if (counts[j]++===0) {
          xmin[j]=xmax[j]=x;
          ymin[j]=y;
        } else {
          xmin[j]=Math.min(xmin[j],x);
          xmax[j]=Math.max(xmax[j],x);
        }
        ymax[j]=y;
      } else {
        const grey=Math.round(199+0.21*(left[i]*0.3+left[i+1]*0.59+left[i+2]*0.11));
        diff[i]=grey;diff[i+1]=grey+1;diff[i+2]=grey+2;
      }
      diff[i+3]=255;
    }
  }
  const found=[], stack=new Int32Array(n);
  const visited=new Uint8Array(n);
  for(let j=0;j<n;j++){
    if (!counts[j]||visited[j]) continue;
    let pixels=0,x0=width,x1=0,y0=height,y1=0,tail=1;
    stack[0]=j;visited[j]=1;
    while(tail){
      const k=stack[--tail], cx=k%columns, cy=Math.floor(k/columns);
      x0=Math.min(x0,xmin[k]);x1=Math.max(x1,xmax[k]);
      y0=Math.min(y0,ymin[k]);y1=Math.max(y1,ymax[k]);
      pixels+=counts[k];
      for(let yy=Math.max(0,cy-1); yy<=Math.min(rows-1,cy+1); yy++) {
        for(let xx=Math.max(0,cx-1); xx<=Math.min(columns-1,cx+1); xx++){
          const index=yy*columns+xx;
          if(counts[index] && !visited[index]) {
            visited[index]=1;
            stack[tail++]=index;
          }
        }
      }
    }
    found.push({x:x0,y:y0,width:x1-x0+1,height:y1-y0+1,pixels});
  }
  found.sort((a,b)=>b.pixels-a.pixels||a.y-b.y||a.x-b.x);
  const cells=[];
  for(const [i,value] of activity.entries())if(value)cells.push(cellName(i%cols,Math.floor(i/cols)));
  const map={format:MAP_VERSION,columns:cols,rows:bands,cells};
  return {regions:found,hidden,map};
}

const comparisonLayouts=new WeakMap();
function compare(before,after,settings) {
  const config=layout(settings.width,settings.height,settings.masks,settings.threshold,settings.includeAA);
  const {width,height,threshold,includeAA}=config;
  const blocked=union(config);
  // Replace private pixels in both copies BEFORE any comparison, including AA
  // neighbour inspection. The returned buffers never alias either input.
  const left=flatten(before,blocked);
  const right=flatten(after,blocked);
  const diff=new Uint8ClampedArray(left.length);
  const changed=pixelmatch(left,right,diff,width,height,{
    threshold,includeAA,diffMask:true,ignoreMask:blocked,diffColor:HIGHLIGHT
  });
  const {regions,hidden,map}=regionsAndDiff(diff,left,blocked,width,height);
  const visible=width*height-hidden;
  const counts={format:"maskpair-counts/1",width,height,threshold,includeAA,
    rectangles:config.masks.length,hidden,visible,changed,
    fraction:visible?changed/visible:null,regions:regions.length};
  const result={left,right,diff,regions,counts,map};
  comparisonLayouts.set(result,config);
  return result;
}

const MAP_VERSION="maskpair-map/1";
const cellName=(x,y)=>String.fromCharCode(65+x)+(y+1);

// Enumerate all valid addresses and require row-major order. Renderers never
// interpolate arbitrary labels or accept a layout or an image instead of a map.
function validatedMap(value){
  if(!value||value.format!==MAP_VERSION||Object.keys(value).length!==4||
     !integer(value.columns)||value.columns<1||value.columns>16||
     !integer(value.rows)||value.rows<1||value.rows>10||
     !Array.isArray(value.cells)||value.cells.length>value.columns*value.rows)throw Error("map");
  const {columns,rows}=value;
  const cells=[];
  for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
    const name=cellName(x,y);
    if(name===value.cells[cells.length])cells.push(name);
  }
  if(cells.length!==value.cells.length)throw Error("map");
  return {columns,rows,cells};
}
function mapMarkdown(value,zh=false){
  const {columns,rows,cells}=validatedMap(value);
  const grid=columns+" × "+rows;
  const roll=cells.length?cells.join(", "):(zh?"无":"None");
  return [
    zh?"## MaskPair · 变化位置图":"## MaskPair · Change map","",
    zh?"网格为 "+grid+"，有变化的格子共 "+cells.length+" 个。":
       "Grid "+grid+" · Active cells "+cells.length+" / "+(columns*rows),"",
    zh?"变化位置为 "+roll+"。":"Changed cells · "+roll,"",
    zh?"从左上角开始，列用字母，行用数字。每个标记的格子至少有一个可见像素改变。其余格子可能未变，也可能被遮挡。":
       "Columns start at A on the left and rows at 1 on top. Each marked cell contains at least one visible change. Other cells may be unchanged or covered.","",
    zh?"只包含相对位置。位置分布仍可能透露界面布局。":
       "Only relative locations are shown. A pattern can still identify a layout.",""
  ].join("\n");
}
function mapSVG(value,zh=false,scale=1){
  if(scale!==1 && scale!==2)throw Error("map");
  const {columns,rows,cells}=validatedMap(value);
  const active=new Set(cells),title=zh?"变化位置图":"Change map";
  const part=(x,y,w,h,r,fill)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'"/>';
  const label=(x,y,size,s,fill="#25314c",anchor="start",weight=500)=>
    '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+fill+'" font-size="'+size+'" font-weight="'+weight+'">'+s+'</text>';
  const ink="#1e2941",muted="#536078",marker="#cc4018";
  const list=cells.length?cells.join(", "):(zh?"无":"None");
  const out=['<svg xmlns="http://www.w3.org/2000/svg" width="'+(816*scale)+'" height="'+(600*scale)+'" viewBox="0 0 816 600" role="img" aria-labelledby="title description" lang="'+(zh?"zh-CN":"en")+'">',
    '<title id="title">MaskPair · '+title+'</title>',
    '<desc id="description">'+columns+" × "+rows+" · "+list+'</desc>',
    part(0,0,816,600,16,"#ffffff"),part(1,1,814,598,15,"none").replace("/>",' stroke="#d8deeb"/>'),
    '<g font-family="system-ui, sans-serif">',
    part(32,30,26,19,3,"#ff7848"),part(42,39,26,19,3,ink),
    label(83,53,23,"MaskPair",ink,"start",720),label(214,53,22,title,muted,"start",560),
    label(776,53,19,cells.length+" / "+(columns*rows)+(zh?" 格变化":" cells changed"),ink,"end",640),
    '<g font-family="monospace">'];
  const width=704/columns,height=390/rows;
  const round=v=>Math.round(v*100)/100;
  for(let col=0;col<columns;col++)
    out.push(label(round(70+(col+0.5)*width),98,17,String.fromCharCode(65+col),muted,"middle",650));
  for(let row=0;row<rows;row++){
    const y=round(111+(row+0.5)*height);
    out.push(label(44,y+6,16,String(row+1),muted,"middle",650));
    for(let col=0;col<columns;col++){
      const hit=active.has(cellName(col,row));
      const x=round(70+(col+0.5)*width);
      out.push(part(round(72+col*width),round(113+row*height),round(width-4),round(height-4),5,hit?marker:"#e9eef6"));
      if(hit)out.push('<circle cx="'+x+'" cy="'+y+'" r="5" fill="#ffffff"/>');
    }
  }
  out.push('</g>',part(35,531,19,19,4,marker),'<circle cx="44.5" cy="540.5" r="3" fill="#ffffff"/>',
    label(66,547,17,zh?"至少一处可见变化":"At least one visible change",ink,"start",620),
    part(385,531,19,19,4,"#e9eef6"),
    label(416,547,17,zh?"未变或已遮挡":"Unchanged or covered",ink,"start",620),
    label(35,577,15,zh?"仅显示大致位置。位置分布仍可能透露界面布局。":
      "Approximate locations only. A pattern can still identify a layout.",muted),"</g>","</svg>");
  return out.join("\n")+"\n";
}

function markdown(counts, zh=false) {
  const c=counts;
  const pct=c.fraction===null ? (zh?"无可见区域":"No visible area") :
    Number((100*c.fraction).toPrecision(5))+"%";
  const rows=zh ? [
    ["图像尺寸",c.width+" × "+c.height+" px"],["遮挡像素",c.hidden],
    ["可见像素",c.visible],["变化像素",c.changed+" ("+pct+")"],["变化区域",c.regions],
    ["阈值",c.threshold],["计入抗锯齿差异",c.includeAA?"是":"否"]
  ] : [
    ["Image size",c.width+" × "+c.height+" px"],["Covered pixels",c.hidden],
    ["Visible pixels",c.visible],["Changed pixels",c.changed+" ("+pct+")"],["Change regions",c.regions],
    ["Threshold",c.threshold],["Count anti-aliasing",c.includeAA?"Yes":"No"]
  ];
  const bottom=zh?"比例只计算可见像素。遮挡位置由操作者指定。":"Percentages use visible pixels only. Masks were chosen by the operator.";
  return (zh?"## MaskPair 截图对比\n\n| 项目 | 结果 |":"## MaskPair screenshot comparison\n\n| Metric | Result |")+
    "\n| --- | ---: |\n"+rows.map(row=>"| "+row.join(" | ")+" |").join("\n")+"\n\n"+bottom+"\n";
}

// A separate diagnostic. Neither the reported pixel count nor the budget uses a fitted alignment.
// A vector points from A to B. Positive x goes right, positive y goes down.
const SHIFT_RADIUS=16;
const SHIFT_VERSION="maskpair-shift/1";
function shiftMask(config,pad){
  const {width,height}=config;
  const masks=config.masks.map(([x,y,w,h])=>{
    const x0=Math.max(0,x-pad),y0=Math.max(0,y-pad);
    return [x0,y0,Math.min(x+w+pad,width)-x0,Math.min(y+h+pad,height)-y0];
  });
  return union({width,height,masks});
}
function colourGap(data,p,q){
  return Math.abs(data[p]-data[q])+Math.abs(data[p+1]-data[q+1])+Math.abs(data[p+2]-data[q+2]);
}
function shiftAnchors(data,blocked,width,height){
  // One high-contrast corner per bucket. Exclude the whole search square if ANY
  // candidate patch could reach a covered pixel or leave the image.
  const margin=SHIFT_RADIUS+3,gridX=32,gridY=24;
  const score=new Uint16Array(gridX*gridY),at=new Int32Array(gridX*gridY);
  for(let y=margin;y<height-margin;y++){
    const row=Math.floor(y*gridY/height)*gridX;
    for(let x=margin;x<width-margin;x++){
      const p=y*width+x,i=p*4;
      if(blocked[p])continue;
      const across=Math.max(colourGap(data,i,i-4),colourGap(data,i,i+4));
      if(across<78)continue;
      const down=Math.max(colourGap(data,i,i-4*width),colourGap(data,i,i+4*width));
      if(down<78)continue;
      const k=row+Math.floor(x*gridX/width);
      const value=Math.min(across,down)*2+across+down;
      if(value>score[k]){score[k]=value;at[k]=p;}
    }
  }
  const choices=[];
  for(let i=0;i<score.length;i++)if(score[i]){
    const p=at[i],x=p%width,y=Math.floor(p/width);
    const zone=Math.floor(4*y/height)*4+Math.floor(4*x/width);
    choices.push({i:p*4,bit:1<<zone});
  }
  return choices;
}
function patchEqual(a,b,i,j,steps){
  for(let k=0;k<steps.length;k++){
    const u=i+steps[k],v=j+steps[k];
    if(Math.abs(a[u]-b[v])>8||Math.abs(a[u+1]-b[v+1])>8||Math.abs(a[u+2]-b[v+2])>8)return false;
  }
  return true;
}
function shiftVotes(from,to,blocked,width,height){
  const anchors=shiftAnchors(from,blocked,width,height);
  const r=SHIFT_RADIUS,v=width*4;
  const steps=[0,-4,4,-v,v,-12,12,-3*v,3*v,-v-4,-v+4,v-4,v+4,-2*v-8,-2*v+8,2*v-8,2*v+8];
  let best=0,next=0,zones=0,dx=0,dy=0;
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){
    const offset=(y*width+x)*4;
    let votes=0,bits=0;
    for(let k=0;k<anchors.length;k++){
      const {i,bit}=anchors[k];
      if(patchEqual(from,to,i,i+offset,steps)){votes++;bits|=bit;}
    }
    if(votes>best){
      next=best;best=votes;dx=x;dy=y;zones=bits;
    }else if(votes>next)next=votes;
  }
  let spread=0,columns=0,rows=0;
  for(let n=0;n<16;n++)if(zones&(1<<n)){
    spread++;columns|=1<<(n%4);rows|=1<<(n>>2);
  }
  const distributed=spread>=4&&(columns&(columns-1))!==0&&(rows&(rows-1))!==0;
  // One small moving object can straddle four zone boundaries. The central
  // 80% of supporting locations must also span a substantial part of both axes.
  const xs=[],ys=[],offset=(dy*width+dx)*4;
  for(const {i} of anchors)if(patchEqual(from,to,i,i+offset,steps)){
    const p=i/4;
    xs.push(p%width);ys.push(Math.floor(p/width));
  }
  function wideEnough(values,size){
    if(values.length<12)return false;
    values.sort((a,b)=>a-b);
    const trim=Math.floor(values.length*.10);
    return values[values.length-1-trim]-values[trim]>=.35*size;
  }
  const dispersed=distributed&&wideEnough(xs,width)&&wideEnough(ys,height);
  const evidence={anchors:anchors.length,support:best,runnerUp:next,zones:spread,dispersed};
  // Text rasterization or a separate edit can break exact patches. A narrow
  // majority is usable only with at least 100 votes spread over 12 of 16 zones
  // and at least ten times the next-best candidate. The reverse pass must agree.
  const dense=best>=100&&spread>=12&&best*2>anchors.length&&next*10<=best;
  const pass=dispersed&&best>=12&&(best>=anchors.length*.60||dense)&&best-next>=Math.max(4,.15*anchors.length);
  return {dx,dy,evidence,pass};
}
function alignedCounts(left,right,config,dx,dy){
  const {width,height,threshold,includeAA}=config;
  const blocked=union(config);
  // Compare A(x), B(x), B(x+d) at the exact same centers. Paint all three
  // copies with the same opaque fill outside the common set, including AA neighbours.
  // The two-row halo keeps pixelmatch's neighbour-of-neighbour checks exact at seams.
  const stripe=Math.max(1,Math.floor(262144/width));
  const capacity=Math.min(height,stripe+4)*width;
  const a=new Uint8ClampedArray(4*capacity),b=new Uint8ClampedArray(4*capacity);
  const mask=new Uint8Array(capacity),diff=new Uint8ClampedArray(4*capacity);
  const left32=new Uint32Array(left.buffer,left.byteOffset,left.length/4);
  const right32=new Uint32Array(right.buffer,right.byteOffset,right.length/4);
  const outA=new Uint32Array(a.buffer),outB=new Uint32Array(b.buffer);
  const fill=new Uint32Array(Uint8Array.from(FILL).buffer)[0];
  const columns=Math.max(1,Math.min(16,Math.floor(width/32)));
  const rows=Math.max(1,Math.min(10,Math.floor(height/32)));
  const activity=new Uint8Array(columns*rows),original=new Uint8Array(columns*rows);
  function markGrid(D,activity,top,bottom,start){
    for(let y=top;y<bottom;y++){
      const base=Math.floor(y*rows/height)*columns;
      for(let x=0;x<width;x++)if(D[((y-start)*width+x)*4+3])activity[base+Math.floor(x*columns/width)]=1;
    }
  }
  let compared=0,unshifted=0,residual=0;
  for(let top=0;top<height;top+=stripe){
    const bottom=Math.min(top+stripe,height),start=Math.max(0,top-2),end=Math.min(height,bottom+2);
    const h=end-start,n=h*width;
    const A=a.subarray(0,4*n),B=b.subarray(0,4*n),D=diff.subarray(0,4*n);
    D.fill(0);
    const opts={threshold,includeAA,ignoreMask:mask.subarray(0,n),diffMask:true,diffColor:HIGHLIGHT};
    for(let y=start,j=0;y<end;y++){
      const halo=y<top||y>=bottom;
      for(let x=0;x<width;x++,j++){
        const p=y*width+x,q=p+dy*width+dx;
        const omit=x+dx<0||x+dx>=width||y+dy<0||y+dy>=height||blocked[p]||blocked[q];
        outA[j]=omit?fill:left32[p];
        outB[j]=omit?fill:right32[p];
        mask[j]=Number(!!omit||halo);
        if(!mask[j])compared++;
      }
    }
    unshifted+=pixelmatch(A,B,D,width,h,opts);
    markGrid(D,original,top,bottom,start);D.fill(0);
    for(let y=start,j=0;y<end;y++)for(let x=0;x<width;x++,j++){
      const p=y*width+x,q=p+dy*width+dx;
      if(x+dx>=0&&x+dx<width&&y+dy>=0&&y+dy<height&&!blocked[p]&&!blocked[q])outB[j]=right32[q];
    }
    residual+=pixelmatch(A,B,D,width,h,opts);
    markGrid(D,activity,top,bottom,start);
  }
  function toMap(bits){
    const cells=[];
    for(let i=0;i<bits.length;i++)if(bits[i])cells.push(cellName(i%columns,Math.floor(i/columns)));
    return {format:MAP_VERSION,columns,rows,cells};
  }
  return {compared,unshifted,residual,unshiftedMap:toMap(original),map:toMap(activity)};
}
function explainShift(comparison){
  const config=comparisonLayouts.get(comparison);
  if(!config)throw Error("size");
  const {width,height}=config,{left,right,counts}=comparison;
  if(!counts||counts.width!==width||counts.height!==height||counts.threshold!==config.threshold||
    counts.includeAA!==config.includeAA||counts.rectangles!==config.masks.length||
    left.length!==width*height*4||right.length!==left.length)throw Error("size");
  const basic={format:SHIFT_VERSION,radius:SHIFT_RADIUS,original:{...counts},status:"unchanged",
    forward:null,reverse:null,estimate:null};
  if(!counts.visible)return {...basic,status:"covered"};
  if(!counts.changed)return basic;
  const blocked=shiftMask(config,SHIFT_RADIUS+3);
  const ab=shiftVotes(left,right,blocked,width,height);
  const ba=shiftVotes(right,left,blocked,width,height);
  basic.forward=ab.evidence;basic.reverse=ba.evidence;
  if(Math.min(ab.evidence.anchors,ba.evidence.anchors)<12)return {...basic,status:"sparse"};
  if(!ab.pass||!ba.pass||ab.dx!==-ba.dx||ab.dy!==-ba.dy)return {...basic,status:"ambiguous"};
  const {dx,dy}=ab;
  if(!dx&&!dy)return {...basic,status:"stationary"};
  const {compared,unshifted,residual,unshiftedMap,map}=alignedCounts(left,right,config,dx,dy);
  if(compared<counts.visible*.75)return {...basic,status:"overlap"};
  if(!unshifted||residual*2>unshifted)return {...basic,status:"weak"};
  return {...basic,status:"estimated",estimate:{dx,dy,compared,excluded:counts.visible-compared,unshifted,residual,unshiftedMap,map}};
}

function shiftDescription(status,zh=false){
  const prose={
    unchanged:["No visible differences at this threshold.","在当前阈值下没有可见差异。"],
    stationary:["The strongest match is at the original position. Look for local changes.","两张图在原位最吻合，可检查局部差异。"],
    covered:["Both images are fully covered.","两张图都已完全遮挡。"],
    sparse:["Too few visible corners to estimate a shift.","可见的角点太少，无法估算位移。"],
    ambiguous:["The matches are scattered, repetitive or disagree across directions.","匹配分散、重复或两个方向的结果不一致，无法可靠判断。"],
    overlap:["Too little of the original visible area remains in common.","共同区域太小，无法可靠复核。"],
    weak:["A possible shift explains less than half of the common-area change or there is no change to explain there.","共同区域没有变化，或候选位移解释的差异不足一半。"],
    estimated:["A small shift could explain part of the difference.","小幅平移可能解释部分差异。"]
  };
  if(!Object.hasOwn(prose,status))throw Error("settings");
  return prose[status][zh?1:0];
}
function shiftMarkdown(report,zh=false){
  const e=report.estimate;
  const out=[zh?"## MaskPair · 位移检查":"## MaskPair · Shift check","",
    shiftDescription(report.status,zh),"",
    (zh?"原始变化像素（用于预算）":"Original changed pixels used for the budget")+" · "+report.original.changed,
    ""];
  if(e){
    const sign=x=>(x>0?"+":"")+x;
    const cells=validatedMap(e.map).cells;
    const lines=zh?[
      ["从 A 到 B（右、下为正）","x "+sign(e.dx)+" px, y "+sign(e.dy)+" px"],
      ["共同可见像素",e.compared],["额外排除的像素",e.excluded],
      ["同一区域，原位比较",e.unshifted],["同一区域，对齐后",e.residual],
      ["残留差异所在的 A 图格子",cells.join(", ")||"无"]
    ]:[
      ["A to B (right and down positive)","x "+sign(e.dx)+" px, y "+sign(e.dy)+" px"],
      ["Common visible pixels",e.compared],["Additional pixels left out",e.excluded],
      ["Same area at original positions",e.unshifted],["Same area after alignment",e.residual],
      ["Residual grid cells in A",cells.join(", ")||"None"]
    ];
    out.push(zh?"| 项目 | 结果 |":"| Measure | Result |","| --- | ---: |",...lines.map(r=>"| "+r.join(" | ")+" |"),"");
  }
  if(report.forward)out.push((zh?"支持该方向最佳候选的角点":"Corners supporting the best candidate per direction")+" · "+
    ["forward","reverse"].map((key,i)=>(i?"B → A ":"A → B ")+report[key].support+"/"+report[key].anchors).join(" · "),"");
  out.push(zh?"只检查每轴 ±16 像素内的整数平移。位移本身也可能是问题。原始差异与预算保持不变。":
    "Integer shifts only, up to 16 pixels on each axis. A shift can itself be a regression. The original comparison and budget still apply.");
  return out.join("\n")+"\n";
}
export {shiftDescription,shiftMarkdown,explainShift,MAX_BYTES,MAX_LAYOUT,MAX_MASKS,FILL,HIGHLIGHT,dimensions,pngSize,layout,parseLayout,fromDrag,compare,markdown,mapSVG,mapMarkdown};
