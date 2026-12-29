"use strict";
// Make a registration fixture from the synthetic shop result. No real receipts or user inputs.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {PNG}=require("pngjs");
const m=require("../src/core.mjs");
const file=name=>path.join(__dirname,"../examples",name);
const read=name=>PNG.sync.read(fs.readFileSync(file(name)));
const b=read("after.png"),w=b.width,h=b.height;
const dx=6,dy=4,fixture=new PNG({width:w,height:h});
fixture.data.fill(255);
PNG.bitblt(b,fixture,0,0,w-dx,h-dy,dx,dy);
const layout=m.layout(w,h,[[508,112,328+dx,46+dy]]);
if(process.argv.includes("--check")){
  const current=read("shifted.png");
  assert.deepEqual([current.width,current.height],[w,h]);
  assert.deepEqual(current.data,fixture.data);
  assert.deepEqual(JSON.parse(fs.readFileSync(file("shifted-layout.json"),"utf8")),layout);
}else{
  fs.writeFileSync(file("shifted.png"),PNG.sync.write(fixture));
  fs.writeFileSync(file("shifted-layout.json"),JSON.stringify(layout,null,2)+"\n");
}
