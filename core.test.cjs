"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {layout,parseLayout,compare,fromDrag,dimensions,markdown,FILL,MAX_MASKS,pngSize}=require("./src/core.mjs");

function image(w,h,color=[255,255,255,255]){
  const a=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<a.length;i+=4)a.set(color,i);
  return a;
}
function paint(buf,w,x,y,width,height,color=[0,0,0,255]){
  for(let row=y;row<y+height;row++)
    for(let col=x;col<x+width;col++)buf.set(color,(row*w+col)*4);
  return buf;
}
function pixels(buf,p){return Array.from(buf.subarray(p*4,p*4+4));}
let seed=145;
const rand=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);

test("comparison is restricted to visible pixels, including region counts",()=>{
  const a=image(100,45), b=a.slice();
  paint(b,100,4,2,12,5);
  paint(b,100,88,41,10,2);
  const r=compare(a,b,layout(100,45,[[5,2,5,5],[7,2,6,5]],0,true));
  assert.deepEqual([r.counts.changed,r.counts.hidden,r.counts.visible],[40,40,4460]);
  assert.equal(r.counts.fraction,40/4460);
  assert.deepEqual(r.regions.map(r=>r.pixels),[20,20]);
  assert.deepEqual(r.regions[0],{x:4,y:2,width:12,height:5,pixels:20});
  assert.deepEqual(r.regions[1],{x:88,y:41,width:10,height:2,pixels:20});
  for(const buf of [r.left,r.right,r.diff])assert.deepEqual(pixels(buf,2*100+7),FILL);
  assert.deepEqual(pixels(b,2*100+7),[0,0,0,255]);
  assert.deepEqual(pixels(a,2*100+7),[255,255,255,255]);
});

test("a completely covered image has no visible denominator",()=>{
  const r=compare(image(10,12),image(10,12,[0,3,200,255]),layout(10,12,[[0,0,10,12]]));
  assert.equal(r.counts.fraction,null);
  assert.equal(r.counts.changed,0);
  assert.deepEqual(r.regions,[]);
  assert.match(markdown(r.counts),/No visible area/);
  assert.match(markdown(r.counts,true),/无可见区域/);
});

test("both hidden RGB and alpha are replaced, transparent background becomes white",()=>{
  const a=image(2,1,[254,10,37,0]), b=image(2,1,[0,70,70,0]);
  const r=compare(a,b,layout(2,1,[[0,0,1,1]]));
  assert.deepEqual(pixels(r.left,0),FILL);
  assert.deepEqual(pixels(r.right,1),[255,255,255,255]);
  assert.equal(r.counts.changed,0);
  assert.deepEqual(r.left,r.right);
  assert.notEqual(r.left.buffer,a.buffer);
});

test("drag endpoints round outwards in all directions and clip to the image",()=>{
  const a={x:12.8,y:25.1},b={x:0.1,y:5.999};
  assert.deepEqual(fromDrag(a,b,20,40),[0,5,13,21]);
  assert.deepEqual(fromDrag(b,a,20,40),[0,5,13,21]);
  assert.deepEqual(fromDrag({x:-1,y:-5},a,8,8),[0,0,8,8]);
  assert.equal(fromDrag({x:7,y:0},{x:9,y:0},10,20),null);
  assert.equal(fromDrag({x:-3,y:3},{x:-1,y:4},8,8),null);
  assert.equal(fromDrag({x:NaN,y:0},a,20,40),null);
});

test("layout import validates the exact shape, unique keys and original dimensions",()=>{
  const cfg=layout(320,180,[[0,4,3,8],[5,9,1,5]],0.02,true);
  const raw=JSON.stringify(cfg);
  assert.deepEqual(parseLayout("\uFEFF"+raw,320,180),cfg);
  assert.throws(()=>parseLayout(raw,320,181),/size/);
  for(const s of [
    raw.replace('"masks":','"masks":[],"masks":'),
    raw.replace('"masks":','"m\\u0061sks":[],"masks":'),
    raw.replace('"masks":','"other":"test","masks":'),
    raw.replace("true","null"), raw.replace("0.02","2"), raw.replace("0.02","-1"),
    raw.replace('"includeAA":true,',""), raw.replace('320','"320"'),
    raw.replace("320","1e500"),"[]","null","",raw+" ".repeat(67000)
  ])assert.throws(()=>parseLayout(s,320,180));
  for(const rect of [[0,0,1],[0,0,-1,1],[0,0,0,1],[0,0,9,1],[1.2,0,1,1],[8,0,1,1],[0,-1,1,1]])
    assert.throws(()=>layout(8,8,[rect]));
  assert.throws(()=>layout(100,100,Array(MAX_MASKS+1).fill([0,0,1,1])));
});

test("reject size errors before reading the source pixels",()=>{
  dimensions(3840,2160);
  for(const args of [[8193,1],[1,8193],[4000,4000],[1,0],[3.5,2],[-1,4]])
    assert.throws(()=>dimensions(...args));
  assert.throws(()=>compare(new Uint8Array(3),image(1,1),layout(1,1)));
  assert.throws(()=>compare(image(1,1),[1,2,3,4],layout(1,1)));
});

test("500 random unions and changed pixel counts match a separate point-by-point oracle",()=>{
  for(let i=0;i<500;i++){
    const w=1+rand(45),h=1+rand(42), a=image(w,h), b=a.slice();
    const masks=Array.from({length:rand(10)},()=>{
      const x=rand(w),y=rand(h);
      return [x,y,1+rand(w-x),1+rand(h-y)];
    });
    let changed=0, hidden=0;
    for(let p=0;p<w*h;p++){
      const x=p%w,y=(p/w)|0;
      const covered=masks.some(([l,t,d,e])=>l<=x&&t<=y&&x<l+d&&y<t+e);
      const edit=rand(5)<2;
      if(edit)b.set([0,0,0,255],p*4);
      if(covered)hidden++;
      else if(edit)changed++;
    }
    const result=compare(a,b,layout(w,h,masks,0,true));
    assert.equal(result.counts.changed,changed);
    assert.equal(result.counts.hidden,hidden);
    assert.equal(result.counts.visible+hidden,w*h);
    assert.equal(result.regions.reduce((sum,r)=>sum+r.pixels,0),changed);
  }
});

test("400 arbitrary pairs: changing only covered bytes never changes any returned value",()=>{
  for(let i=0;i<400;i++){
    const w=12+rand(35), h=9+rand(30);
    const a=image(w,h), b=image(w,h);
    for(let k=0;k<a.length;k++){
      a[k]=rand(257)&255;b[k]=rand(263)&255;
    }
    const x=rand(w),y=rand(h),cw=1+rand(w-x),ch=1+rand(h-y);
    const rules=layout(w,h,[[x,y,cw,ch]],rand(50)/100,i%2===1);
    const reference=compare(a,b,rules);
    paint(a,w,x,y,cw,ch,[52,20,130,238]);
    paint(b,w,x,y,cw,ch,[18,128,255,7]);
    assert.deepEqual(compare(a,b,rules),reference);
  }
});

test("region aggregation spans tile edges but keeps remote islands separate",()=>{
  const a=image(300,240), b=a.slice();
  paint(b,300,11,11,37,34);
  paint(b,300,299,239,1,1);
  const result=compare(a,b,layout(300,240,[],0,true));
  assert.deepEqual(result.regions,[{x:11,y:11,width:37,height:34,pixels:1258},
                                   {x:299,y:239,width:1,height:1,pixels:1}]);
  assert.match(markdown(result.counts),/Changed pixels \| 1259/);
  assert.doesNotMatch(JSON.stringify(result.counts),/path|file|masks|before|after/i);
});

test("example PNGs have matching dimensions and invalid chunks fail before decode",()=>{
  const data=readFileSync(join(__dirname,"examples/before.png"));
  assert.deepEqual(pngSize(data),pngSize(readFileSync(join(__dirname,"examples/after.png"))));
  for(const v of [data.subarray(0,38),data.subarray(0,-1),Buffer.concat([data,Buffer.alloc(10)])])
    assert.throws(()=>pngSize(v),/png/);
  const huge=Buffer.from(data);huge.writeUInt32BE(9000,16);
  assert.throws(()=>pngSize(huge),/dimensions/);
  const anim=Buffer.from(data);
  anim.write("acTL",37,"ascii");
  assert.throws(()=>pngSize(anim),/animated/);
  const interlaced=Buffer.from(data);interlaced[28]=1;
  assert.throws(()=>pngSize(interlaced),/png/);
});
