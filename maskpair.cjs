#!/usr/bin/env node
"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {TextDecoder}=require("node:util");
const {parseArgs}=require("node:util");
const m=require("./src/core.mjs");

const usage=[
  "Usage: node maskpair.cjs BEFORE.png AFTER.png [options]",
  "  --layout PLAN.json   Apply a saved MaskPair layout to this exact resolution",
  "  --shift              Report a possible integer offset and residual counts",
  "                       without changing the original budget verdict.",
  "                       Use separately from --out or --map-only.",
  "  --max-changed N      Exit 1 if more than N visible pixels differ",
  "  --out DIR            Write 3 flattened PNGs and 2 reports to a NEW directory",
  "  --map-only DIR       Write a coarse change map (SVG, JSON, Markdown) to",
  "                       a NEW directory. No screenshot or pixel counts.",
  "  --allow-unmasked     Permit image output with no masks after manual review",
  "  --markdown           Print a Markdown summary instead of counts JSON",
  "  --zh                 Chinese Markdown",
  "  -h, --help           Show this help",
  "",
  "Exit 0 for success, 1 for an exceeded pixel budget, 2 for invalid input.",
  "The --out images show ALL unmasked content. Check layouts before sharing.",
  "The --map-only option replaces counts on stdout with relative locations.",
  "A pattern can identify a layout even without screenshots."
].join("\n");
const errors={
  usage, png:"Use complete, non-interlaced PNGs up to 24 MiB each.",
  animated:"Animated PNGs are unsupported. Export a single frame.",
  dimensions:"Use images up to 8,192 pixels per side and 8,388,608 pixels total.",
  size:"Use two images and a layout with identical dimensions.",
  box:"A mask falls outside the source image.",
  settings:"Use a valid maskpair-layout/1 file up to 64 KiB.",
  file:"Cannot read a file. Check paths and permissions.",
  deps:"Install the CLI dependency with npm ci --ignore-scripts.",
  destination:"The output must be a new directory with an existing writable parent.",
  write:"Output interrupted. Check the new directory for incomplete files.",
  empty:"All pixels are covered. No visual comparison is possible.",
  masks:"No masks selected. Review the files and supply a layout or --allow-unmasked."
};

function load(file,limit,code) {
  let fd;
  try {
    fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NONBLOCK||0));
    const s=fs.fstatSync(fd);
    if(!s.isFile()||s.size>limit||s.size===0)throw Error(code);
    const data=Buffer.alloc(s.size);
    let used=0;
    while(used<data.length) {
      const count=fs.readSync(fd,data,used,data.length-used,null);
      if(!count)throw Error("file");
      used+=count;
    }
    if(fs.readSync(fd,Buffer.alloc(1),0,1,null))throw Error("file");
    return data;
  }catch(e){
    throw Error(e.message===code?code:"file");
  }finally{if(fd!==undefined)fs.closeSync(fd);}
}
function read(file,PNG) {
  const bytes=load(file,m.MAX_BYTES,"png");
  const {width,height}=m.pngSize(bytes);
  try {
    const decoded=PNG.sync.read(bytes,{checkCRC:true});
    if (decoded.width!==width || decoded.height!==height) throw Error();
    return decoded;
  } catch {throw Error("png");}
}
function write(folder,PNG,result,zh) {
  try {fs.mkdirSync(folder,{mode:0o700});}
  catch {throw Error("destination");}
  const save=(name,bytes)=>fs.writeFileSync(path.join(folder,name),bytes,{flag:"wx",mode:0o600});
  const {counts}=result;
  try{
    for(const [name,key] of [["before","left"],["after","right"],["changes","diff"]]){
      const data=result[key];
      const image={width:counts.width,height:counts.height,
                   data:Buffer.from(data.buffer,data.byteOffset,data.byteLength)};
      save(name+".png",PNG.sync.write(image,{colorType:2,inputColorType:6}));
    }
    save("summary.json",JSON.stringify(counts,null,2)+"\n");
    save("summary.md",m.markdown(counts,zh));
  }catch{throw Error("write");}
}
function writeMap(folder,map,zh){
  try{fs.mkdirSync(folder,{mode:0o700});}catch{throw Error("destination");}
  const save=(ext,body)=>fs.writeFileSync(path.join(folder,"change-map."+ext),body,{flag:"wx",mode:0o600});
  try{
    save("svg",m.mapSVG(map,zh));
    save("json",JSON.stringify(map,null,2)+"\n");
    save("md",m.mapMarkdown(map,zh));
  }catch{throw Error("write");}
}
function main(args) {
  let parsed;
  try {
    parsed=parseArgs({args,allowPositionals:true,options:{
      layout:{type:"string"},out:{type:"string"},"max-changed":{type:"string"},
      shift:{type:"boolean"},"map-only":{type:"string"},"allow-unmasked":{type:"boolean"},markdown:{type:"boolean"},zh:{type:"boolean"},
      help:{type:"boolean",short:"h"}
    },tokens:true});
  }catch{throw Error("usage");}
  const {values:o,positionals:files}=parsed;
  if(o.help){console.log(usage);return 0;}
  const flags=parsed.tokens.filter(t=>t.kind==="option").map(t=>t.name);
  if(files.length!==2||new Set(flags).size!==flags.length||o.out===""||o.layout==="")throw Error("usage");
  const mapOnly=o["map-only"];
  if(o.shift&&(o.out||mapOnly))throw Error("usage");
  if(mapOnly===""||mapOnly&&(o.out||o["allow-unmasked"]))throw Error("usage");
  const budget=o["max-changed"];
  if(budget!==undefined&&(!/^\d+$/.test(budget)||!Number.isSafeInteger(Number(budget))))throw Error("usage");
  let PNG;
  try {PNG=require("pngjs").PNG;}catch{throw Error("deps");}
  const before=read(files[0],PNG),after=read(files[1],PNG);
  const {width,height}=before;
  if(width!==after.width||height!==after.height)throw Error("size");
  let config=m.layout(width,height);
  if(o.layout){
    const bytes=load(o.layout,m.MAX_LAYOUT,"settings");
    let raw;
    try {raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{throw Error("settings");}
    config=m.parseLayout(raw,width,height);
  }
  if(o.out&&!config.masks.length&&!o["allow-unmasked"])throw Error("masks");
  const result=m.compare(before.data,after.data,config);
  if(!result.counts.visible)throw Error("empty");
  if(o.out)write(o.out,PNG,result,o.zh);
  if(mapOnly)writeMap(mapOnly,result.map,o.zh);
  const data=o.shift?m.explainShift(result):mapOnly?result.map:result.counts;
  const summarize=o.shift?m.shiftMarkdown:mapOnly?m.mapMarkdown:m.markdown;
  process.stdout.write(o.markdown?summarize(data,o.zh):JSON.stringify(data,null,2)+"\n");
  if(budget!==undefined&&result.counts.changed>Number(budget)){
    console.error("MaskPair: changed pixels exceed budget.");
    return 1;
  }
  return 0;
}
try {process.exitCode=main(process.argv.slice(2));}
catch(err) {
  const reason=Object.hasOwn(errors,err.message)?errors[err.message]:"Check the input files and options.";
  console.error("MaskPair: "+reason);
  process.exitCode=2;
}
