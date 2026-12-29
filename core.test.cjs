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

const {mapSVG,mapMarkdown}=require("./src/core.mjs");
test("map output depends only on active cells even when every background pixel and resolution changes",()=>{
  const example=(w,h,background,editSize)=>{
    const a=image(w,h,background), b=a.slice();
    paint(b,w,11,8,editSize,editSize,[2,3,5,255]);
    paint(b,w,w-2,h-1,1,1,[0,0,0,255]);
    return compare(a,b,layout(w,h,[[w-10,h-10,10,10]],0,true));
  };
  const a=example(700,480,[240,200,255,255],1),b=example(975,604,[150,200,50,255],28);
  assert.notEqual(a.counts.changed,b.counts.changed);
  assert.deepEqual(a.map,{format:"maskpair-map/1",columns:16,rows:10,cells:["A1"]});
  assert.deepEqual(a.map,b.map);
  for(const zh of [true,false]){
    assert.equal(mapSVG(a.map,zh),mapSVG(b.map,zh));
    assert.equal(mapMarkdown(a.map,zh),mapMarkdown(b.map,zh));
  }
  const all=compare(image(34,22),image(34,22,[0,0,0,255]),layout(34,22,[[0,0,34,22]]));
  assert.deepEqual(all.map.cells,[]);
  assert.match(mapMarkdown(all.map),/None/);
});
test("the map renderers reject unknown fields, alternate ordering and markup",()=>{
  const good={format:"maskpair-map/1",columns:2,rows:2,cells:["A1","B2"]};
  for(const change of [{columns:17},{rows:11},{rows:-1},{columns:2.1},{file:"sensitive"},{format:"bad"},
     {cells:1},{cells:["<script>"]},{cells:["C1"]},{cells:["B3"]},{cells:["B1","A1"]},
     {cells:["A1","A1"]},{cells:[null]},{cells:["A1","B1","A2","B2","B2"]}]){
    for(const fn of [mapSVG,mapMarkdown])assert.throws(()=>fn({...good,...change}),/map/);
  }
});
test("240 irregular sizes place every visible change in exactly the expected coarse cell",()=>{
  for(let i=0;i<240;i++){
    const w=1+rand(621),h=1+rand(400),a=image(w,h),b=a.slice();
    const x0=rand(w),y0=rand(h),mw=1+rand(w-x0),mh=1+rand(h-y0);
    const points=[[0,0],[w-1,h-1],[x0,y0],...Array.from({length:rand(25)},()=>[rand(w),rand(h)])];
    for(const [x,y] of points)paint(b,w,x,y,1,1);
    const {map}=compare(a,b,layout(w,h,[[x0,y0,mw,mh]],0,true));
    assert.ok(map.columns<=16&&map.rows<=10&&map.columns>=1&&map.rows>=1);
    assert.ok(map.columns===1||Math.floor(w/map.columns)>=32);
    assert.ok(map.rows===1||Math.floor(h/map.rows)>=32);
    const expected=[];
    for(let row=0;row<map.rows;row++)for(let col=0;col<map.columns;col++){
      const x1=Math.ceil(col*w/map.columns),x2=Math.ceil((col+1)*w/map.columns);
      const y1=Math.ceil(row*h/map.rows),y2=Math.ceil((row+1)*h/map.rows);
      if(points.some(([x,y])=>x>=x1&&x<x2&&y>=y1&&y<y2&&
         (x<x0||y<y0||x>=x0+mw||y>=y0+mh)))expected.push(String.fromCharCode(65+col)+(row+1));
    }
    assert.deepEqual(map.cells,expected);
  }
});

const {explainShift,shiftMarkdown}=require("./src/core.mjs");
function texture(w,h,seed=72){
  const out=image(w,h);
  let v=seed;
  for(let i=0;i<out.length;i+=4){
    v=(Math.imul(1664525,v)+1013904223)>>>0;
    out[i]=v>>>24;out[i+1]=(v>>>16)&255;out[i+2]=(v>>>8)&255;
    if(i%28===0)out[i+3]=(v>>>4)&255;
  }
  return out;
}
function translated(data,w,h,dx,dy){
  const out=image(w,h);
  for(let y=Math.max(-dy,0);y<Math.min(h,h-dy);y++){
    const x=Math.max(-dx,0),stop=Math.min(w,w-dx);
    out.set(data.subarray((y*w+x)*4,(y*w+stop)*4),((y+dy)*w+x+dx)*4);
  }
  return out;
}
// Independent whole-frame reference. Use the normal comparison API and a second
// copy of the masks translated into A, then remove the borders explicitly.
function referenceShift(a,b,cfg,dx,dy){
  const {width:w,height:h,threshold,includeAA}=cfg;
  const masks=[...cfg.masks];
  for(const [x,y,s,t] of cfg.masks){
    const u=Math.max(x-dx,0),v=Math.max(y-dy,0);
    const width=Math.min(w,x+s-dx)-u,height=Math.min(h,y+t-dy)-v;
    if(width>0&&height>0)masks.push([u,v,width,height]);
  }
  if(dx)masks.push([dx>0?w-dx:0,0,Math.abs(dx),h]);
  if(dy)masks.push([0,dy>0?h-dy:0,w,Math.abs(dy)]);
  const shared=layout(w,h,masks,threshold,includeAA);
  return [compare(a,b,shared),compare(a,translated(b,w,h,-dx,-dy),shared)];
}
test("signed integer shifts and both common-area grids agree with a whole-frame reference, including AA stripe seams",()=>{
  let seed=300;
  for(const [dx,dy,w,h] of [[6,4,201,159],[-9,15,250,155],[0,-16,232,173],[16,0,218,195],
      [2,-1,785,487],[-13,-14,943,707],[1,1,1024,596]]){
    const a=texture(w,h,++seed),b=translated(a,w,h,dx,dy);
    const masks=[[1,2,14,15],[55,61,20,14],[57,66,27,19],[w-10,h-13,10,13]];
    for(const y of [48,Math.floor(262144/w),2*Math.floor(262144/w)]){
      if(y<h-20)paint(b,w,Math.floor(0.64*w),y-3+dy,9,8,[255,255,255,255]);
    }
    for(const includeAA of [true,false]){
      const cfg=layout(w,h,masks,0.13,includeAA);
      const original=compare(a,b,cfg);
      const untouched=JSON.stringify([original.counts,original.map,cfg]);
      const report=explainShift(original);
      assert.equal(report.status,"estimated");
      assert.equal(JSON.stringify([original.counts,original.map,cfg]),untouched);
      const [before,after]=referenceShift(a,b,cfg,dx,dy);
      const e=report.estimate;
      assert.deepEqual([e.dx,e.dy],[dx,dy]);
      assert.equal(e.compared,after.counts.visible);
      assert.equal(e.compared+e.excluded,original.counts.visible);
      assert.equal(e.unshifted,before.counts.changed);
      assert.equal(e.residual,after.counts.changed);
      assert.deepEqual(e.unshiftedMap,before.map);
      assert.deepEqual(e.map,after.map);
      assert.ok(e.residual>0);
    }
    const reverse=explainShift(compare(b,a,layout(w,h,masks)));
    assert.deepEqual([reverse.estimate.dx,reverse.estimate.dy],[-dx||0,-dy||0]);
  }
});
test("a pure translation leaves zero residual, without relaxing the original comparison",()=>{
  const a=texture(260,179),b=translated(a,260,179,12,-10),cfg=layout(260,179,[],0.1,true);
  const report=explainShift(compare(a,b,cfg));
  assert.ok(report.original.changed>30000);
  assert.equal(report.estimate.residual,0);
  assert.deepEqual(report.estimate.map.cells,[]);
  assert.equal(report.estimate.compared,(260-12)*(179-10));
  assert.equal(report.estimate.unshiftedMap.cells.length>0,true);
  assert.match(shiftMarkdown(report),/original comparison and budget/);
});
test("blank, periodic, small, stationary, split and out-of-range scenes make no unsupported claim",()=>{
  const w=240,h=156;
  const a=texture(w,h,63);
  const scenarios=[
    [a,a,"unchanged"],
    [image(w,h),image(w,h,[1,1,1,255]),"sparse"],
    [a,paint(a.slice(),w,50,40,30,45),"stationary"],
    [a,translated(a,w,h,17,1),"ambiguous"],
    [a,texture(w,h,773),"ambiguous"]
  ];
  const checker=image(w,h);
  for(let y=0;y<h;y+=6)for(let x=0;x<w;x+=6)
    if((x+y)%12===0)paint(checker,w,x,y,6,6);
  scenarios.push([checker,translated(checker,w,h,3,3),"ambiguous"]);
  const mixed=translated(a,w,h,5,2);
  mixed.set(translated(a,w,h,-4,2).subarray(w*h*2),w*h*2);
  scenarios.push([a,mixed,"ambiguous"]);
  for(const [left,right,expected] of scenarios){
    const report=explainShift(compare(left,right,layout(w,h)));
    assert.equal(report.status,expected);
    assert.equal(report.estimate,null);
    assert.ok(shiftMarkdown(report,true));
  }
  assert.equal(explainShift(compare(a,a,layout(w,h,[[0,0,w,h]]))).status,"covered");
  assert.equal(explainShift(compare(image(18,30),texture(18,30),layout(18,30))).status,"sparse");
  const small=texture(65,65);
  assert.equal(explainShift(compare(small,translated(small,65,65,16,16),layout(65,65))).status,"ambiguous");
  const narrow=texture(80,80);
  assert.equal(explainShift(compare(narrow,translated(narrow,80,80,16,16),layout(80,80))).status,"overlap");
  assert.throws(()=>explainShift({left:a,right:a}),/size/);
});
test("partial motion and single-region matches do not masquerade as a global translation",()=>{
  const w=360,h=300,scene=image(w,h),piece=texture(65,55);
  for(let y=0;y<55;y++)scene.set(piece.subarray(y*260,y*260+260),((y+36)*w+38)*4);
  const cfg=layout(w,h);
  assert.equal(explainShift(compare(scene,translated(scene,w,h,4,6),cfg)).estimate,null);
  const a=texture(w,h),b=translated(a,w,h,4,6);
  const row=8*w*4;
  for(let y=0;y<h;y+=56)b.set(a.subarray(y*w*4,Math.min(a.length,y*w*4+row)),y*w*4);
  const report=explainShift(compare(a,b,cfg));
  assert.ok(report.estimate===null||report.estimate.residual>1000);
});
test("changing covered pixels cannot change anchors, votes, aligned metrics, grids or exported shift notes",()=>{
  const w=270,h=183,a=texture(w,h),b=translated(a,w,h,6,-2);
  const masks=[[98,63,50,62],[121,41,67,61],[0,110,52,32]];
  const cfg=layout(w,h,masks);
  const expected=explainShift(compare(a,b,cfg));
  assert.equal(expected.status,"estimated");
  assert.equal(expected.estimate.residual,0);
  for(let i=0;i<12;i++){
    for(const box of masks){
      paint(a,w,...box,[i*11,199,33,i*13]);
      paint(b,w,...box,[253-i,9,i,i*21]);
    }
    const actual=explainShift(compare(a,b,cfg));
    assert.deepEqual(actual,expected);
    assert.equal(shiftMarkdown(actual),shiftMarkdown(expected));
  }
});

test("dense distributed evidence recovers a small shift when a third of the content also changes",()=>{
  const w=155,h=132;
  let s=9;
  const fill=()=>Uint32Array.from({length:w*h},()=>((s=Math.imul(s,1664525)+1013904223)>>>0)|0xff000000);
  const a=fill(),b=fill();
  for(let y=0;y<h-4;y++)for(let x=0;x<w-7;x++){
    if((Math.floor(x/26)+4*Math.floor(y/24))%3!==0)b[(y+4)*w+x+7]=a[y*w+x];
  }
  const report=explainShift(compare(new Uint8Array(a.buffer),new Uint8Array(b.buffer),layout(w,h)));
  assert.equal(report.status,"estimated");
  assert.deepEqual([report.estimate.dx,report.estimate.dy],[7,4]);
  assert.ok(report.estimate.residual>5000);
  for(const votes of [report.forward,report.reverse]){
    assert.ok(votes.support*2>votes.anchors&&votes.support<votes.anchors*.60);
    assert.ok(votes.zones>=12&&votes.dispersed&&votes.runnerUp*10<=votes.support);
  }
});
