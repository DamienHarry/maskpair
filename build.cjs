"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");
const raw=name=>fs.readFileSync(path.join(__dirname,name));
const read=name=>raw(name).toString("utf8").replace(/\r\n/g,"\n").trimEnd();
const digest=text=>createHash("sha256").update(text).digest();
function build(){
  const vendor=read("vendor/pixelmatch.mjs");
  if(digest(vendor+"\n").toString("hex")!=="5b8583627704b4e1fe4fea472c283c8ca03d10ae4c94e5e029ea3b271a998ee6"){
    throw Error("Unexpected pixelmatch version. See THIRD_PARTY.md.");
  }
  const legal=read("LICENSE")+"\n\npixelmatch 8.0.0 · https://github.com/mapbox/pixelmatch\n\n"+read("vendor/PIXELMATCH-LICENSE");
  const fixture=JSON.stringify({before:raw("examples/before.png").toString("base64"),
    shifted:raw("examples/shifted.png").toString("base64"),shiftLayout:JSON.parse(read("examples/shifted-layout.json")),
    after:raw("examples/after.png").toString("base64"),layout:JSON.parse(read("examples/layout.json"))});
  const core=read("src/core.mjs").replace('import pixelmatch from "../vendor/pixelmatch.mjs";',"")
    .replace(/^export \{([^}]+)\};$/m,"return {$1};");
  const code=[
    "\n/*\n"+legal+"\n*/",'(() => {', '"use strict";',
    "const pixelmatch = (()=>{",vendor.replace("export default function pixelmatch(","function pixelmatch("),
    "return pixelmatch;})();","const engine = (()=>{",core,"})();",
    "const sample = "+fixture+";",read("src/labels.js"),read("src/app.js"),"})();\n"
  ].join("\n");
  if(/<\/script/i.test(code)||/<\/style/i.test(read("src/style.css")))throw Error("Unexpected closing tag");
  const fields={STYLE:read("src/style.css"),JS:code,HASH:digest(code).toString("base64")};
  return read("src/index.html").replace(/@@([A-Z]+)@@/g,(_,name)=>{
    if(!(name in fields))throw Error("Unknown marker");
    return fields[name];
  })+"\n";
}
if(require.main===module){
  const result=build();
  if(process.argv.includes("--check")){
    if(read("index.html")+"\n"!==result)throw Error("Rebuild with node build.cjs");
  }else fs.writeFileSync(path.join(__dirname,"index.html"),result);
}
module.exports=build;
