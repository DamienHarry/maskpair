"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {PNG}=require("pngjs");
const {layout,FILL}=require("./src/core.mjs");

function invoke(args,status=0){
  const r=spawnSync(process.execPath,["maskpair.cjs",...args],{cwd:__dirname,encoding:"utf8",timeout:10000});
  assert.equal(r.status,status,r.stderr);
  assert.doesNotMatch(r.stdout+r.stderr,/sensitive-fixture|private-host|example\.test|node_modules|Error: /);
  return r;
}
function folder(t){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"maskpair-check-"));
  t.after(()=>fs.rmSync(temp,{force:true,recursive:true}));
  return file=>path.join(temp,file);
}
function png(w,h,value=255) {
  return PNG.sync.write({width:w,height:h,data:Buffer.alloc(w*h*4,value)});
}
const pair=["examples/before.png","examples/after.png"];
const sample=[...pair,"--layout","examples/layout.json"];

test("example shows a shipping and total change with one shared mask",()=>{
  const counts=JSON.parse(invoke([...sample,"--max-changed","540"]).stdout);
  assert.equal(counts.changed,540);
  assert.equal(counts.hidden,15088);
  assert.equal(counts.regions,2);
  assert.equal(counts.visible,460112);
  const fail=invoke([...sample,"--max-changed","539"],1);
  assert.deepEqual(JSON.parse(fail.stdout),counts);
  assert.match(fail.stderr,/exceed budget/);
  assert.match(invoke([...sample,"--markdown","--zh"]).stdout,/变化区域 \| 2/);
  assert.ok(JSON.parse(invoke(pair).stdout).changed>540);
});

test("flattened output removes private bytes, masks both sides, never copies file names",t=>{
  const temp=folder(t);
  const path1=temp("sensitive-fixture.png"), path2=temp("private-host.png");
  const config=temp("plan.json"), dir1=temp("first"), dir2=temp("second");
  const data=PNG.sync.read(png(42,23));
  const write=(p,c)=>{
    data.data.fill(c,0,4*42*3);
    fs.writeFileSync(p,PNG.sync.write(data));
  };
  const save=(l,r,out)=>{
    write(path1,l);write(path2,r);
    return invoke([path1,path2,"--layout",config,"--out",out]);
  };
  fs.writeFileSync(config,JSON.stringify(layout(42,23,[[0,0,42,3]])));
  const result=JSON.parse(save(10,20,dir1).stdout);
  assert.equal(result.changed,0);
  assert.equal(result.hidden,126);
  save(59,178,dir2);
  const names=["after.png","before.png","changes.png","summary.json","summary.md"];
  assert.deepEqual(fs.readdirSync(dir1).sort(),names);
  for(const name of names){
    const bytes=fs.readFileSync(path.join(dir1,name));
    assert.deepEqual(bytes,fs.readFileSync(path.join(dir2,name)));
    if(!name.endsWith(".png"))continue;
    const output=PNG.sync.read(bytes);
    for(let i=0;i<126;i++) assert.deepEqual(Array.from(output.data.subarray(i*4,i*4+4)),FILL);
    let n=8;
    while(n<bytes.length){
      const chunk=bytes.toString("ascii",n+4,n+8);
      assert.ok(["IHDR","IDAT","IEND"].includes(chunk),chunk);
      n+=12+bytes.readUInt32BE(n);
    }
    assert.equal(n,bytes.length);
  }
});

test("a pre-existing output folder and no-mask export cannot silently succeed",t=>{
  const tmp=folder(t),dest=tmp("comparison");
  assert.match(invoke([...pair,"--out",dest],2).stderr,/No masks/);
  assert.ok(!fs.existsSync(dest));
  invoke([...pair,"--out",dest,"--allow-unmasked"]);
  const prior=fs.readFileSync(path.join(dest,"before.png"));
  assert.match(invoke([...sample,"--out",dest],2).stderr,/new directory/);
  assert.deepEqual(fs.readFileSync(path.join(dest,"before.png")),prior);
});

test("unusable layouts, differing dimensions and truncated PNG refuse with generic messages",t=>{
  const tmp=folder(t);
  const file=tmp("sensitive-fixture.png");
  const raw=tmp("private-host.json");
  fs.writeFileSync(file,png(25,32));
  assert.match(invoke([file,pair[1]],2).stderr,/identical dimensions/);
  fs.writeFileSync(raw,JSON.stringify(layout(25,32,[[0,0,25,32]])));
  assert.match(invoke([file,file,"--layout",raw],2).stderr,/All pixels/);
  invoke([...pair,"--layout",raw],2);
  fs.writeFileSync(raw,'{"private-host":42}');
  invoke([...pair,"--layout",raw],2);
  fs.writeFileSync(file,Buffer.from("private-host"));
  invoke([file,file],2);
  invoke([tmp("sensitive-fixture-missing.png"),pair[0]],2);
  for(const flags of [["--unknown"],["--max-changed","-1"],["--max-changed","1.5"],["--zh","--zh"]]){
    invoke([...sample,...flags],2);
  }
});

test("map-only output writes a reviewed diagram and coarse coordinates, without screenshots or counts",t=>{
  const temp=folder(t),dir=temp("grid");
  const args=[...sample,"--map-only",dir];
  const expected={format:"maskpair-map/1",columns:16,rows:10,cells:["O7","P7","N8","O8","N9","O9"]};
  const result=invoke([...args,"--max-changed","539"],1);
  assert.deepEqual(JSON.parse(result.stdout),expected);
  assert.deepEqual(fs.readdirSync(dir).sort(),["change-map.json","change-map.md","change-map.svg"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,"change-map.json"))),expected);
  const svg=fs.readFileSync(path.join(dir,"change-map.svg"),"utf8");
  assert.equal(svg,fs.readFileSync(path.join(__dirname,"docs/change-map.svg"),"utf8").replace(/\r\n/g,"\n"));
  assert.doesNotMatch(svg,/data:image|<image|<script|foreignObject|href|url\(|style=/i);
  assert.match(svg,/<desc id="description">16 × 10 · O7, P7, N8, O8, N9, O9<\/desc>/);
  assert.match(fs.readFileSync(path.join(dir,"change-map.md"),"utf8"),/O7, P7, N8, O8, N9, O9/);
  const zh=temp("zh");
  const translated=invoke([...sample,"--map-only",zh,"--zh","--markdown"]);
  assert.match(translated.stdout,/变化位置/);
  assert.equal(fs.readFileSync(path.join(zh,"change-map.svg"),"utf8"),
    fs.readFileSync(path.join(__dirname,"docs/change-map-zh-CN.svg"),"utf8").replace(/\r\n/g,"\n"));
  assert.equal(translated.stdout,fs.readFileSync(path.join(zh,"change-map.md"),"utf8"));
  invoke(args,2);
  const a=temp("unsafe"),b=temp("screenshots");
  invoke([...sample,"--map-only",a,"--out",b],2);
  invoke([...sample,"--map-only",a,"--allow-unmasked"],2);
  assert.ok(!fs.existsSync(a)&&!fs.existsSync(b));
  invoke([...pair,"--map-only",a]);
  assert.deepEqual(fs.readdirSync(a).sort(),["change-map.json","change-map.md","change-map.svg"]);
});

test("shift diagnostic leaves the budget on the original count and rejects image or map output modes",t=>{
  const shifted=["examples/before.png","examples/shifted.png","--layout","examples/shifted-layout.json"];
  const report=invoke([...shifted,"--shift"]);
  const value=JSON.parse(report.stdout);
  assert.deepEqual(value,JSON.parse(fs.readFileSync(path.join(__dirname,"docs/shift.json"))));
  assert.equal(value.format,"maskpair-shift/1");
  assert.deepEqual(value.original,JSON.parse(invoke(shifted).stdout));
  assert.equal(value.original.changed,18843);
  assert.equal(value.status,"estimated");
  const e=value.estimate;
  assert.deepEqual([e.dx,e.dy,e.compared,e.excluded,e.unshifted,e.residual],[6,4,450152,8348,18843,540]);
  assert.equal(e.unshiftedMap.cells.length,92);
  assert.deepEqual(e.map.cells,["O7","P7","N8","O8","N9","O9"]);
  assert.equal(invoke([...shifted,"--shift","--max-changed","540"],1).stdout,report.stdout);
  assert.equal(invoke([...shifted,"--shift","--max-changed","18843"]).stdout,report.stdout);
  assert.match(invoke([...shifted,"--shift","--zh","--markdown"]).stdout,/对齐后.*540/);
  assert.doesNotMatch(report.stdout,/base64|data:image|example\.test|layout\.json|\.png|bytes|masks|Robin/);
  const tmp=folder(t);
  for(const mode of ["--map-only","--out"]){
    const folderName=tmp("no-files");
    assert.equal(invoke([...shifted,"--shift",mode,folderName],2).stdout,"");
    assert.equal(fs.existsSync(folderName),false);
  }
  const stable=JSON.parse(invoke([...sample,"--shift"]).stdout);
  assert.equal(stable.status,"stationary");
  assert.equal(stable.estimate,null);
  assert.equal(invoke([...shifted,"--shift","--shift"],2).stdout,"");
});
test("both shifted example assets are reproducible from the synthetic receipt",()=>{
  const r=spawnSync(process.execPath,["tools/shift-example.cjs","--check"],{cwd:__dirname,encoding:"utf8"});
  assert.equal(r.status,0,r.stderr);
});
