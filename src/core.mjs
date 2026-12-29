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
  const counts=new Uint16Array(n), xmin=new Uint16Array(n), xmax=new Uint16Array(n);
  const ymin=new Uint16Array(n), ymax=new Uint16Array(n);
  let hidden=0;
  for (let y=0,p=0; y<height; y++) {
    const base=Math.floor(y/tile)*columns;
    for (let x=0; x<width; x++,p++) {
      const i=p*4;
      if (blocked[p]) {
        hidden++;
        diff[i]=FILL[0];diff[i+1]=FILL[1];diff[i+2]=FILL[2];
      } else if (diff[i+3]) {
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
  return {regions:found,hidden};
}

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
  const {regions,hidden}=regionsAndDiff(diff,left,blocked,width,height);
  const visible=width*height-hidden;
  const counts={format:"maskpair-counts/1",width,height,threshold,includeAA,
    rectangles:config.masks.length,hidden,visible,changed,
    fraction:visible?changed/visible:null,regions:regions.length};
  return {left,right,diff,regions,counts};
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

export {MAX_BYTES,MAX_LAYOUT,MAX_MASKS,FILL,HIGHLIGHT,dimensions,pngSize,layout,parseLayout,fromDrag,compare,markdown};
