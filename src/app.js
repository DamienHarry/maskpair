const $=id=>document.getElementById(id);
const all=query=>Array.from(document.querySelectorAll(query));
const listen=(id,event,fn)=>$(id).addEventListener(event,fn);
const click=(id,fn)=>listen(id,"click",fn);
const modal=$("modal");
const contexts=new Map();
const ctx=canvas=>{
  if(!contexts.has(canvas))contexts.set(canvas,canvas.getContext("2d",{alpha:false}));
  return contexts.get(canvas);
};
function fit(canvas,w,h){
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  return ctx(canvas);
}
let state=null, result=null, mode="pair", selected=0, page="", hold=null;
let revision=0, pending=0, timer, slot=-1, inputs=[null,null], pendingFiles=[0,0];
let previewTicket=0, previewLink="", locator=null;
const undo=[], redo=[];
function number(n){return n.toLocaleString(zh?"zh-CN":"en-US");}
function dims(s){return number(s.width)+" × "+number(s.height);}
function show(message) {
  if(modal.open){$("dialogStatus").textContent=message;return;}
  clearTimeout(timer);
  $("notice").textContent=message;
  timer=setTimeout(()=>$("notice").textContent="",3500);
}
function problem(e,fallback="invalid"){
  const key=e.message==="settings"?"badLayout":e.message;
  const text=t(Object.hasOwn(words,key)?key:fallback);
  if(modal.open)show(text);
  else {$("error").hidden=false;$("error").textContent=text;}
}
function resetMessage(){
  $("error").hidden=true;$("error").textContent="";
  $("dialogStatus").textContent="";
  $("notice").textContent="";
}
function language(){
  document.documentElement.lang=zh?"zh-CN":"en";
  document.title="MaskPair · "+t("heading");
  for(const element of all("[data-t]"))element.textContent=t(element.dataset.t);
  for(const element of all("[data-title]")){
    const text=t(element.dataset.title);
    element.setAttribute("aria-label",text);element.title=text;
  }
  $("saveApp").setAttribute("aria-label",t("save"));
  $("desk").setAttribute("aria-label",t("heading"));
  document.querySelector(".modes").setAttribute("aria-label",t("pair")+" / "+t("diff"));
  $("lang").textContent=zh?"English":"中文";
  $("lang").lang=zh?"en":"zh-CN";
  $("preview").setAttribute("aria-label",t("shareInfo"));
}
function rectangle(node,r,w,h){
  const [x,y,d,e]=r;
  Object.assign(node.style,{left:x*100/w+"%",top:y*100/h+"%",width:d*100/w+"%",height:e*100/h+"%"});
}
function layer(node,kind){
  const el=document.createElement("span");
  el.className=kind;
  node.append(el);
  return el;
}
function overlays(temp=null){
  if(!state)return;
  const {width:w,height:h}=state.config;
  for(const pane of all(".pane")){
    const host=pane.querySelector(".feedback");
    host.replaceChildren();
    if(pane.hidden)continue;
    if(mode==="swipe"){
      layer(host,"seam").style.left=$("swipePos").value+"%";
      continue;
    }
    if(!temp&&locator){
      rectangle(layer(host,"spotBox"),pane.id==="paneB"&&locatorB?locatorB:locator,w,h);
      continue;
    }
    if(!temp&&result){
      const ids=result.regions.length<=8?result.regions.map((_,i)=>i):[selected];
      for(const i of ids){
        const r=result.regions[i];
        if(!r)continue;
        const edge=layer(host,i===selected?"area active":"area");
        const dxPad=Math.min(Math.max(8,Math.ceil(r.height*1.7)),56,w/14);
        const dyPad=Math.min(Math.max(7,Math.ceil(r.height*0.32)),18,h/16);
        const x=Math.max(0,r.x-dxPad),y=Math.max(0,r.y-dyPad);
        rectangle(edge,[x,y,Math.min(w-x,r.width+2*dxPad),Math.min(h-y,r.height+2*dyPad)],w,h);
        const marker=layer(host,"marker");
        marker.textContent=String(i+1);
        const px=x/w*host.clientWidth, py=y/h*host.clientHeight;
        const dx=px>30?px-24:px+(r.width+2*dxPad)*host.clientWidth/w+4;
        marker.style.left=Math.max(1,Math.min(dx,host.clientWidth-24))+"px";
        marker.style.top=Math.max(1,Math.min(py,host.clientHeight-20))+"px";
      }
    }
    if(temp)rectangle(layer(host,"pending"),temp,w,h);
  }
}
function renderSingle(){
  if(mode==="pair"||!result)return;
  const {width:w,height:h}=state.config;
  const context=fit($("one"),w,h);
  if(mode==="diff"){
    context.putImageData(new ImageData(result.diff,w,h),0,0);
    $("singleName").textContent=t("diff");
  }else{
    context.drawImage($("right"),0,0);
    const edge=Math.round(w*Number($("swipePos").value)/100);
    if(edge)context.drawImage($("left"),0,0,edge,h,0,0,edge,h);
    $("singleName").textContent="A / B";
  }
  $("one").setAttribute("aria-label",t(mode));
}
function inspector(){
  const count=result?.regions.length||0;
  $("inspect").hidden=!count;
  if(!count)return;
  selected=Math.max(0,Math.min(selected,count-1));
  const r=result.regions[selected];
  const {width:w,height:h}=state.config;
  $("position").textContent=number(selected+1)+" / "+number(count);
  $("areaSize").textContent=dims(r)+" px · "+number(r.pixels)+(zh?" 个变化像素":" changed px");
  $("prev").disabled=$("next").disabled=count<=1;
  const sizeX=Math.min(w,Math.ceil(Math.max(152,r.width+40,(r.height+24)*2.2)));
  const sizeY=Math.min(h,Math.ceil(Math.max(68,r.height+28,sizeX/2.5)));
  const x=Math.max(0,Math.min(w-sizeX,Math.floor(r.x+(r.width-sizeX)/2)));
  const y=Math.max(0,Math.min(h-sizeY,Math.floor(r.y+(r.height-sizeY)/2)));
  const scale=Math.min(4,860/sizeX,425/sizeY);
  const tw=Math.max(1,Math.round(sizeX*scale)), th=Math.max(1,Math.round(sizeY*scale));
  const tmp=document.createElement("canvas");
  tmp.width=sizeX; tmp.height=sizeY;
  const buffer=tmp.getContext("2d");
  buffer.putImageData(new ImageData(result.diff,w,h),-x,-y,x,y,sizeX,sizeY);
  for(const [name,source] of [["cropLeft",$("left")],["cropRight",$("right")],["cropDiff",tmp]]){
    const c=fit($(name),tw,th);
    c.imageSmoothingEnabled=scale<1.6;
    c.drawImage(source,source===tmp?0:x,source===tmp?0:y,sizeX,sizeY,0,0,tw,th);
  }
}
function moveSelection(dir){
  if(!result?.regions.length)return;
  clearLocator();
  selected=(selected+dir+result.regions.length)%result.regions.length;
  inspector();overlays();
}
function display(){
  const live=!!result&&!!state;
  $("empty").hidden=live;
  $("stage").hidden=$("summary").hidden=$("inspect").hidden=!live;
  for(const node of all(".tools button,#map,#shift,#export,#swap,#clear"))node.disabled=!live;
  $("maskLabel").textContent=t("masks");
  $("sampleBadge").hidden=!state?.demo;
  $("hint").textContent="";
  if(!live)return;
  const config=state.config, counts=result.counts;
  for(const node of all(".canvasBox")){
    node.style.maxWidth=Math.max(1,Math.ceil(1050*config.width/config.height))+"px";
  }
  for(const node of all("[data-mode]"))node.setAttribute("aria-pressed",String(node.dataset.mode===mode));
  for(const node of all(".resolution"))node.textContent=dims(config)+" px";
  $("undo").disabled=!undo.length;$("redo").disabled=!redo.length;
  $("paneA").hidden=$("paneB").hidden=mode!=="pair";
  $("single").hidden=mode==="pair";
  $("single").classList.toggle("swipe",mode==="swipe");
  $("swipeControl").hidden=mode!=="swipe";
  $("maskLabel").textContent=counts.rectangles+" "+t(counts.rectangles===1?"maskOne":"maskMany");
  const ratio=counts.fraction===null?"—":counts.fraction===0?"0%":counts.fraction<0.00001?"<0.001%":
    new Intl.NumberFormat(zh?"zh-CN":"en-US",{style:"percent",maximumFractionDigits:3}).format(counts.fraction);
  $("regions").textContent=number(counts.regions);
  $("changed").textContent=number(counts.changed);
  $("hidden").textContent=number(counts.hidden);
  $("ratio").textContent=ratio;
  const original=state.demo&&JSON.stringify(config)===JSON.stringify(sample.layout);
  const hint=!counts.visible?"allHidden":mode==="swipe"?"slideHint":mode==="diff"?"diffHint":
    !counts.rectangles?"unmasked":original?"hint":"editHint";
  $("hint").textContent=t(hint);
  $("shift").disabled=$("map").disabled=$("export").disabled=!counts.visible;
  renderSingle();inspector();overlays();
}
function recompute(newState,computed=null){
  const {before,after,config}=newState;
  const r=computed||engine.compare(before,after,config);
  clearLocator();state=newState;result=r;
  selected=0;revision++;
  for(const side of ["left","right"]){
    fit($(side),config.width,config.height).putImageData(new ImageData(r[side],config.width,config.height),0,0);
  }
  display();
}
function change(config,remember=true){
  if(!state||JSON.stringify(config)===JSON.stringify(state.config))return;
  const r=engine.compare(state.before,state.after,config);
  if(remember){
    undo.push(state.config);
    if(undo.length>100)undo.shift();
    redo.length=0;
  }
  recompute({...state,config},r);
}
function travel(reverse){
  const from=reverse?redo:undo,to=reverse?undo:redo;
  if(!from.length||!state)return;
  const previous=state.config,target=from.at(-1);
  try{
    const r=engine.compare(state.before,state.after,target);
    from.pop();to.push(previous);
    recompute({...state,config:target},r);
  }catch(e){problem(e);}
}

async function decode(bytes){
  const {width,height}=engine.pngSize(bytes);
  const file=new Blob([bytes],{type:"image/png"});
  const bitmap=await createImageBitmap(file,{colorSpaceConversion:"none"});
  try{
    if(bitmap.width!==width||bitmap.height!==height)throw Error("size");
    const canvas=document.createElement("canvas");
    canvas.width=width;canvas.height=height;
    const context=canvas.getContext("2d",{willReadFrequently:true});
    context.drawImage(bitmap,0,0);
    const data=context.getImageData(0,0,width,height).data;
    canvas.width=canvas.height=1;
    return {data,width,height};
  }finally{bitmap.close();}
}
function setPair(left,right,config,demo=false){
  if(left.width!==right.width||left.height!==right.height)throw Error("size");
  const next={before:left.data,after:right.data,config,demo};
  const r=engine.compare(left.data,right.data,config);
  resetMessage();
  pending++;
  $("swipePos").value="50";mode="pair";
  undo.length=redo.length=0;
  recompute(next,r);
}
async function example(shifted=false){
  if(state&&!state.demo&&!confirm(t("replace")))return;
  const attempt=++pending;
  try{
    const buffers=await Promise.all([sample.before,shifted?sample.shifted:sample.after].map(data=>
      decode(Uint8Array.from(atob(data),ch=>ch.charCodeAt(0)))));
    if(attempt!==pending||modal.open)return;
    setPair(buffers[0],buffers[1],shifted?sample.shiftLayout:sample.layout,shifted?"shift":true);
    if(shifted)openPage("shift");
  }catch(e){if(attempt===pending)problem(e,"pickError");}
}
function clearSession(){
  if(state&&!state.demo&&!confirm(t("confirmClear")))return;
  pending++;revision++;
  clearLocator();hold=state=result=null;
  selected=0;
  undo.length=redo.length=0;
  inputs=[null,null];
  $("file").value=$("layoutFile").value="";
  $("maskRows").replaceChildren();
  for(const el of all("canvas"))el.width=el.height=1;
  for(const el of all(".feedback"))el.replaceChildren();
  for(const el of all(".resolution,#aState,#bState,#changed,#regions,#hidden,#ratio,#areaSize,#position,#shareInfo"))el.textContent="";
  resetMessage();display();show(t("cleared"));
}
function closePage(){
  if(page==="shift")clearShift();
  if(page==="grid"){
    previewTicket++;
    if(previewLink)URL.revokeObjectURL(previewLink);
    previewLink="";
    $("saveMapPNG").removeAttribute("href");$("saveMapPNG").hidden=true;
    $("mapHolder").replaceChildren();
    $("spot").replaceChildren();
  }
  if(page==="open"){
    pendingFiles[0]++;pendingFiles[1]++;
    inputs=[null,null];$("aState").textContent=$("bState").textContent="";
  }
  if(page==="export"){
    previewTicket++;
    if(previewLink)URL.revokeObjectURL(previewLink);
    previewLink="";
    $("savePair").removeAttribute("href");
    $("savePair").hidden=true;
    $("preview").width=$("preview").height=1;
    $("fullReview").width=$("fullReview").height=1;
  }
  if(page==="masks")pending++;
  page="";modal.close();
  $("dialogStatus").textContent="";
}
function openPage(name){
  cancelDrag();
  if(modal.open)closePage();
  resetMessage();page=name;
  for(const panel of all("[data-page]"))panel.hidden=panel.dataset.page!==name;
  $("dialogTitle").textContent=t(name);
  if(name==="open"){inputs=[null,null];showInputs();}
  if(name==="settings"){
    $("tolerance").value=state.config.threshold;
    $("level").textContent=state.config.threshold.toFixed(2);
    $("aa").checked=state.config.includeAA;
  }
  if(name==="masks"){
    const {width,height}=state.config;
    for(const [id,value] of [["mx",0],["my",0],["mw",Math.max(1,Math.round(width/4))],["mh",Math.max(1,Math.round(height/12))]]){
      $(id).value=value;
    }
    maskList();
  }
  if(name==="grid")openMap();
  if(name==="export"){
    $("shareInfo").textContent=t(result.counts.rectangles?"shareInfo":"noPrivacy");
    sheet();
    review("preview");
  }
  modal.showModal();
  if(name==="shift")openShift();
  modal.scrollTop=0;
}
function showInputs(){
  for(const [index,id] of ["aState","bState"].entries()){
    const item=inputs[index];
    $(id).textContent=item?.data?dims(item)+" px":t(item?"wait":"noImage");
  }
  const ok=inputs.every(e=>e?.data);
  const matched=ok&&inputs[0].width===inputs[1].width&&inputs[0].height===inputs[1].height;
  $("accept").disabled=!matched;
  if(ok)$("dialogStatus").textContent=matched?"":t("size");
}
async function readSlot(file,index){
  const token=++pendingFiles[index];
  inputs[index]={};
  showInputs();
  try{
    if(file.size>engine.MAX_BYTES)throw Error("png");
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(token!==pendingFiles[index])return;
    const image=await decode(bytes);
    if(token===pendingFiles[index]&&page==="open")inputs[index]=image;
  }catch(e){
    if(token===pendingFiles[index]&&page==="open"){
      inputs[index]=null;problem(e,"pickError");
    }
  }
  if(token===pendingFiles[index]&&page==="open")showInputs();
}
function takeFiles(files,index=-1){
  if(!files.length)return;
  if(page!=="open")openPage("open");
  $("dialogStatus").textContent="";
  if(files.length===2&&index===-1){
    readSlot(files[0],0);readSlot(files[1],1);
  }else if(files.length===1&&index>=0)readSlot(files[0],index);
  else if(files.length===1&&inputs.some(i=>!i)){
    readSlot(files[0],inputs[0]?1:0);
  }else show(t("twoFiles"));
}
function choose(index){
  slot=index;$("file").multiple=index===-1;$("file").value="";$("file").click();
}
function maskList(){
  const c=state.config;
  const list=$("maskRows");
  list.replaceChildren();
  for(const [i,rect] of c.masks.entries()){
    const row=document.createElement("div");row.className="bar";
    const coords=document.createElement("span");coords.textContent=(i+1)+". ("+rect[0]+", "+rect[1]+") · "+rect[2]+" × "+rect[3];
    const button=document.createElement("button");
    button.textContent=t("remove");button.setAttribute("aria-label",t("remove")+" "+(i+1));
    button.onclick=()=>{
      try{change({...c,masks:c.masks.filter((v,k)=>k!==i)});maskList();}
      catch(e){problem(e);}
    };
    row.append(coords,button);list.append(row);
  }
}
function addMask(rect){
  if(!rect)return;
  const c=state.config;
  change(engine.layout(c.width,c.height,[...c.masks,rect],c.threshold,c.includeAA));
}
async function applyLayout(file){
  if(!file||!state||page!=="masks")return;
  const rev=revision;
  const identity=++pending;
  try{
    if(file.size>engine.MAX_LAYOUT)throw Error("settings");
    const text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
    if(identity!==pending||rev!==revision||page!=="masks")return;
    const c=state.config;
    change(engine.parseLayout(text,c.width,c.height));
    closePage();show(t("restored"));
  }catch(e){
    if(rev===revision&&identity===pending&&page==="masks")problem(e,"badLayout");
  }
}
function point(event,canvas){
  const area=canvas.getBoundingClientRect();
  return {x:(event.clientX-area.left)*canvas.width/area.width,
          y:(event.clientY-area.top)*canvas.height/area.height};
}
function moveDrag(e){
  if(!hold||hold.id!==e.pointerId||!state)return;
  const {canvas,start}=hold, end=point(e,canvas);
  if(mode==="swipe"){
    $("swipePos").value=Math.round(end.x*100/canvas.width);
    renderSingle();overlays();return;
  }
  if(Math.hypot(e.clientX-hold.x,e.clientY-hold.y)<2)hold.rect=null;
  else hold.rect=engine.fromDrag(start,end,canvas.width,canvas.height);
  overlays(hold.rect);
}
function cancelDrag(){
  const old=hold;hold=null;
  if(old?.canvas.hasPointerCapture(old.id))old.canvas.releasePointerCapture(old.id);
  if(state)overlays();
}
for(const canvas of all(".canvasBox canvas")){
  canvas.onpointerdown=e=>{
    if(!state||hold||!e.isPrimary||e.button!==0)return;
    e.preventDefault();resetMessage();
    canvas.setPointerCapture(e.pointerId);
    hold={id:e.pointerId,canvas,start:point(e,canvas),x:e.clientX,y:e.clientY,rect:null};
    moveDrag(e);
  };
  canvas.onpointermove=moveDrag;
  canvas.onpointerup=e=>{
    if(!hold||e.pointerId!==hold.id)return;
    moveDrag(e);
    const rect=hold.rect;
    cancelDrag();
    try{if(mode!=="swipe")addMask(rect);}
    catch(error){problem(error);}
  };
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(e.pointerId===hold?.id)cancelDrag();};
}

function download(name,blob){
  const a=document.createElement("a");
  const url=URL.createObjectURL(blob);
  a.download="maskpair-"+name;a.href=url;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function saveText(name,content,type){
  download(name,new Blob([content],{type:type+";charset=utf-8"}));
}
function saveJSON(name,value){
  saveText(name,JSON.stringify(value,null,2)+"\n","application/json");
}
function saveImage(id,name){
  const rev=revision;
  if(!state||page!=="export"||!result.counts.visible)return;
  const done=blob=>{
    if(rev!==revision||page!=="export")return;
    if(blob)download(name+".png",blob);else show(t("exportError"));
  };
  try{
    if(id==="diff"){
      const canvas=document.createElement("canvas");
      canvas.width=state.config.width;canvas.height=state.config.height;
      canvas.getContext("2d").putImageData(new ImageData(result.diff,canvas.width,canvas.height),0,0);
      canvas.toBlob(done,"image/png");
    }else $(id).toBlob(done,"image/png");
  }catch{show(t("exportError"));}
}
let shiftReport=null,shiftTicket=0,locatorB=null;
function clearShift(){
  shiftTicket++;
  shiftReport=null;
  for(const id of ["shiftStatus","shiftSpot","shiftOriginal","shiftVotes","shiftVector","commonArea",
    "leftOut","atOriginal","aligned","originalGrid","alignedGrid"])$(id).replaceChildren();
  for(const id of ["originalGrid","alignedGrid"])$(id).removeAttribute("aria-label");
  $("shiftResult").hidden=true;
  $("shiftMD").disabled=$("shiftJSON").disabled=true;
}
function shiftGrid(id,map,label){
  const host=$(id),active=new Set(map.cells);
  host.style.gridTemplateColumns="repeat("+map.columns+", minmax(0,1fr))";
  host.style.gridTemplateRows="repeat("+map.rows+", minmax(0,1fr))";
  host.setAttribute("aria-label",label+" · "+(map.cells.join(", ")||t("noActive")));
  const fragment=document.createDocumentFragment();
  for(let y=0;y<map.rows;y++)for(let x=0;x<map.columns;x++){
    const cell=document.createElement("i"),ref=String.fromCharCode(65+x)+(y+1);
    if(active.has(ref))cell.className="on";
    cell.title=ref;fragment.append(cell);
  }
  host.replaceChildren(fragment);
}
function openShift(){
  clearShift();
  $("tryShift").hidden=state.demo==="shift";
  $("shiftStatus").textContent=t("shiftWait");
  const ticket=shiftTicket,snapshot=revision;
  requestAnimationFrame(()=>{
    if(ticket!==shiftTicket||snapshot!==revision||page!=="shift"||!modal.open)return;
    try{
      const report=engine.explainShift(result),e=report.estimate;
      $("shiftStatus").textContent=engine.shiftDescription(report.status,zh);
      $("shiftOriginal").textContent=(zh?"原始变化（用于预算） · ":"Original budget count · ")+number(report.original.changed)+" px";
      if(report.forward){
        const format=v=>number(v.support)+"/"+number(v.anchors);
        $("shiftVotes").textContent=(zh?"最佳候选匹配角点":"Corner matches for each best candidate")+
          " · A → B "+format(report.forward)+" · B → A "+format(report.reverse);
      }
      if(e){
        const sign=n=>(n>0?"+":"")+n;
        const pct=(1-e.residual/e.unshifted)*100;
        const reduction=e.residual&&pct>99.9?">99.9":String(Math.round(pct*10)/10);
        $("shiftStatus").textContent=zh?"对齐后，共同区域中的变化像素减少了 "+reduction+"%。":
          "Alignment reduces changed pixels in the common area by "+reduction+"%.";
        $("shiftVector").textContent="x "+sign(e.dx)+" · y "+sign(e.dy)+" px";
        $("commonArea").textContent=number(e.compared);
        $("leftOut").textContent=number(e.excluded);
        $("atOriginal").textContent=number(e.unshifted)+" px";
        $("aligned").textContent=number(e.residual)+" px";
        shiftGrid("originalGrid",e.unshiftedMap,t("atOriginal"));
        shiftGrid("alignedGrid",e.map,t("aligned"));
        $("shiftSpot").replaceChildren(...e.map.cells.map(label=>new Option(label,label)));
        $("shiftLocate").hidden=!e.map.cells.length;
        highlightShiftSpot();
        $("shiftResult").hidden=false;
      }
      shiftReport=report;
      $("shiftMD").disabled=$("shiftJSON").disabled=false;
    }catch(e){$("shiftStatus").textContent="";problem(e);}
  });
}
function highlightShiftSpot(){
  const selected=$("shiftSpot").value;
  for(const cell of all("#originalGrid i, #alignedGrid i"))cell.classList.toggle("pointed",cell.title===selected);
}
function shiftJump(){
  const e=shiftReport?.estimate;
  const address=$("shiftSpot").value;
  if(!e||!e.map.cells.includes(address))return;
  const col=address.charCodeAt(0)-65,row=Number(address.slice(1))-1;
  const {width:w,height:h}=state.config,{columns,rows}=e.map;
  // The locator is a navigation aid. It never changes either mask.
  const x=Math.max(0,-e.dx,Math.ceil(col*w/columns)),y=Math.max(0,-e.dy,Math.ceil(row*h/rows));
  const right=Math.min(w,w-e.dx,Math.ceil((col+1)*w/columns)),bottom=Math.min(h,h-e.dy,Math.ceil((row+1)*h/rows));
  locator=[x,y,right-x,bottom-y];
  locatorB=[x+e.dx,y+e.dy,right-x,bottom-y];
  closePage();mode="pair";
  $("cellName").textContent=address+" · A ("+x+", "+y+") → B ("+locatorB[0]+", "+locatorB[1]+")";
  $("cellHint").hidden=false;display();
  $("dismissCell").focus({preventScroll:true});$("stage").scrollIntoView({block:"center"});
}
function openMap(){
  const map=result.map;
  const preview=new Image(816,600);
  preview.id="mapImage";
  preview.alt=t("gridAlt")+" · "+(map.cells.join(", ")||t("noActive"));
  preview.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(engine.mapSVG(map,zh));
  $("mapHolder").replaceChildren(preview);
  $("spot").replaceChildren(...map.cells.map(address=>new Option(address,address)));
  $("locate").hidden=!map.cells.length;
  $("noActive").hidden=!!map.cells.length;
  prepareMapPNG();
}
function prepareMapPNG(){
  $("mapPending").textContent=t("rendering");$("mapPending").hidden=false;
  const fail=()=>{$("mapPending").textContent=t("exportError");};
  // The on-screen SVG uses object-fit and a viewport-dependent size.
  // Decode a separate intrinsic 2x image so resizing the preview cannot
  // change the downloaded map's coordinates in WebKit.
  const image=new Image(),ticket=++previewTicket;
  image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(engine.mapSVG(result.map,zh,2));
  const current=()=>ticket===previewTicket && page==="grid";
  // Start with a fresh bitmap populated only from the fixed SVG template.
  image.decode().then(()=>{
    if(!current())return;
    const canvas=document.createElement("canvas");
    canvas.width=1632;canvas.height=1200;
    const c=canvas.getContext("2d",{alpha:false});
    c.fillStyle="#ffffff";c.fillRect(0,0,canvas.width,canvas.height);
    if(image.naturalWidth!==canvas.width||image.naturalHeight!==canvas.height){fail();return;}
    c.drawImage(image,0,0);
    canvas.toBlob(blob=>{
      if(!current())return;
      if(!blob){fail();return;}
      previewLink=URL.createObjectURL(blob);
      $("saveMapPNG").href=previewLink;
      $("saveMapPNG").hidden=false;
      $("mapPending").hidden=true;
    },"image/png");
  }).catch(()=>{if(current())fail();});
}
function clearLocator(){
  locator=locatorB=null;
  $("cellName").textContent="";$("cellHint").hidden=true;
}
function locateCell(){
  const address=$("spot").value,{map:{cells,columns,rows}}=result;
  if(!cells.includes(address))return;
  const col=address.charCodeAt(0)-65,row=Number(address.slice(1))-1;
  const {width:w,height:h}=state.config;
  // Invert floor(x * columns / width) using half-open integer intervals.
  const x=Math.ceil(col*w/columns),right=Math.ceil((col+1)*w/columns);
  const y=Math.ceil(row*h/rows),bottom=Math.ceil((row+1)*h/rows);
  locatorB=null;locator=[x,y,right-x,bottom-y];
  closePage();mode="pair";
  $("cellName").textContent=address+" · x "+x+"–"+(right-1)+" · y "+y+"–"+(bottom-1);
  $("cellHint").hidden=false;display();
  $("dismissCell").focus({preventScroll:true});$("stage").scrollIntoView({block:"center"});
}
function dismissLocator(){
  const target=locatorB?"shift":"map";
  clearLocator();overlays();$(target).focus({preventScroll:true});
}

function review(key){
  const full=key!=="preview";
  for(const el of all("[data-review]"))el.setAttribute("aria-pressed",String(el.dataset.review===key));
  $("preview").hidden=full;
  $("fullReview").hidden=!full;
  $("previewBox").classList.toggle("full",full);
  if(full){
    const {width:w,height:h}=state.config;
    fit($("fullReview"),w,h).putImageData(new ImageData(result[key],w,h),0,0);
    $("fullReview").setAttribute("aria-label",t(key==="left"?"before":key==="right"?"after":"diff"));
  }
  $("previewBox").scrollTo(0,0);
}
for(const el of all("[data-review]"))el.onclick=()=>review(el.dataset.review);
function sheet(){
  const {width,height,changed,visible}=result.counts;
  const scale=Math.min(1,1800/width,2000/height);
  const w=Math.max(1,Math.round(width*scale)), h=Math.max(1,Math.round(height*scale));
  const slotWidth=Math.max(220,w), sheetWidth=slotWidth*2+78;
  const c=fit($("preview"),sheetWidth,h+131);
  c.fillStyle="#eff1f5";c.fillRect(0,0,sheetWidth,h+131);
  c.fillStyle="#1c2130";c.font="600 21px system-ui";
  c.fillText("A   "+t("before"),26,39);
  c.fillText("B   "+t("after"),52+slotWidth,39);
  c.fillStyle="white";
  c.fillRect(26,58,slotWidth,h);c.fillRect(52+slotWidth,58,slotWidth,h);
  const start=26+Math.floor((slotWidth-w)/2);
  c.imageSmoothingQuality="high";
  c.drawImage($("left"),start,58,w,h);c.drawImage($("right"),start+26+slotWidth,58,w,h);
  c.fillStyle="#515a70";c.font="500 16px system-ui";
  const caption=zh?"可见区域变化 "+number(changed)+" / "+number(visible)+" 像素":
    number(changed)+" / "+number(visible)+" visible pixels changed";
  c.fillText(caption,26,h+101,sheetWidth-180);
  c.font="700 18px system-ui";c.textAlign="right";c.fillText("MaskPair",sheetWidth-26,h+101);c.textAlign="left";
  // Prepare the reviewed contact sheet once. A normal download link preserves
  // the browser's click gesture even when PNG encoding takes a long time.
  const ticket=++previewTicket;
  $("rendering").hidden=false;
  $("rendering").textContent=t("rendering");
  $("preview").toBlob(blob=>{
    if(page!=="export"||ticket!==previewTicket)return;
    if(!blob){$("rendering").textContent=t("exportError");return;}
    previewLink=URL.createObjectURL(blob);
    $("savePair").href=previewLink;
    $("savePair").hidden=false;
    $("rendering").hidden=true;
  },"image/png");
}
const cleanApp="<!doctype html>\n"+document.documentElement.outerHTML+"\n";
$("license").textContent=$("runtime").textContent.split("/*")[1].split("*/")[0].trim();
modal.setAttribute("aria-labelledby","dialogTitle");
modal.addEventListener("cancel",e=>{e.preventDefault();closePage();});
click("close",closePage);
click("demo",()=>example());
click("shift",()=>openPage("shift"));
click("tryShift",()=>{closePage();example(true);});
click("shiftJump",shiftJump);
listen("shiftSpot","change",highlightShiftSpot);
click("shiftMD",()=>{if(shiftReport)saveText("shift.md",engine.shiftMarkdown(shiftReport,zh),"text/markdown");});
click("shiftJSON",()=>{if(shiftReport)saveJSON("shift.json",shiftReport);});
click("saveApp",()=>saveText("offline.html",cleanApp,"text/html"));
click("lang",()=>{cancelDrag();zh=!zh;resetMessage();language();display();});
click("clear",clearSession);
click("open",()=>openPage("open"));
click("pickA",()=>choose(0));
click("pickB",()=>choose(1));
click("chooseBoth",()=>choose(-1));
listen("file","change",()=>{
  const files=Array.from($("file").files);
  $("file").value="";
  if(page==="open")takeFiles(files,slot);
});
click("accept",()=>{
  try{
    if(!inputs.every(n=>n?.data))return;
    const [a,b]=inputs;
    setPair(a,b,engine.layout(a.width,a.height));
    closePage();
  }catch(e){problem(e);}
});
click("swap",()=>{
  if(!state)return;
  cancelDrag();recompute({...state,before:state.after,after:state.before});
});
for(const node of all("[data-mode]")){
  node.onclick=()=>{cancelDrag();clearLocator();mode=node.dataset.mode;display();};
}
listen("swipePos","input",()=>{renderSingle();overlays();});
click("prev",()=>moveSelection(-1));
click("next",()=>moveSelection(1));
click("undo",()=>travel(false));
click("redo",()=>travel(true));
click("maskButton",()=>openPage("masks"));
click("settings",()=>openPage("settings"));
listen("tolerance","input",()=>{$("level").textContent=Number($("tolerance").value).toFixed(2);});
click("defaults",()=>{$("tolerance").value="0.1";$("level").textContent="0.10";$("aa").checked=false;});
click("apply",()=>{
  try{
    change({...state.config,threshold:Number($("tolerance").value),includeAA:$("aa").checked});
    closePage();
  }catch(e){problem(e);}
});
click("add",()=>{
  try{
    addMask(["mx","my","mw","mh"].map(id=>$(id).valueAsNumber));
    closePage();
  }catch(e){problem(e);}
});
click("saveLayout",()=>saveJSON("layout.json",state.config));
click("loadLayout",()=>{$("layoutFile").value="";$("layoutFile").click();});
listen("layoutFile","change",()=>{const file=$("layoutFile").files[0];$("layoutFile").value="";applyLayout(file);});
click("map",()=>openPage("grid"));
click("mapFromExport",()=>openPage("grid"));
click("locateCell",locateCell);
click("dismissCell",dismissLocator);
click("saveMapSVG",()=>saveText("change-map.svg",engine.mapSVG(result.map,zh),"image/svg+xml"));
click("saveMapMD",()=>saveText("change-map.md",engine.mapMarkdown(result.map,zh),"text/markdown"));
click("saveMapJSON",()=>saveJSON("change-map.json",result.map));
click("export",()=>openPage("export"));
click("saveBefore",()=>saveImage("left","before"));
click("saveAfter",()=>saveImage("right","after"));
click("saveChanges",()=>saveImage("diff","changes"));
click("saveMD",()=>saveText("summary.md",engine.markdown(result.counts,zh),"text/markdown"));
click("saveJSON",()=>saveJSON("counts.json",result.counts));
click("copy",async()=>{
  try{await navigator.clipboard.writeText(engine.markdown(result.counts,zh));show(t("copied"));}
  catch{show(t("clipboard"));}
});
click("about",()=>openPage("about"));
window.addEventListener("resize",()=>{if(state)overlays(hold?.rect);});
window.addEventListener("blur",cancelDrag);
document.addEventListener("keydown",e=>{
  if(e.isComposing||modal.open||!state)return;
  if(e.key==="Escape"){cancelDrag();if(locator)dismissLocator();}
  if(hold||e.altKey||e.target.tagName==="INPUT")return;
  if(e.metaKey||e.ctrlKey){
    if(e.key.toLowerCase()==="z"){e.preventDefault();travel(e.shiftKey);}
    return;
  }
  if(e.key.toLowerCase()==="j")moveSelection(1);
  if(e.key.toLowerCase()==="k")moveSelection(-1);
});
document.addEventListener("dragover",e=>{
  if(e.dataTransfer?.types.includes("Files")){
    e.preventDefault();document.body.classList.add("dragging");
    if(!modal.open)$("notice").textContent=t("drop");
  }
});
function endDrop(){
  document.body.classList.remove("dragging");$("notice").textContent="";
}
document.addEventListener("dragleave",e=>{if(!e.relatedTarget)endDrop();});
document.addEventListener("drop",e=>{
  e.preventDefault();endDrop();
  if(modal.open&&page!=="open")return;
  takeFiles(Array.from(e.dataTransfer.files));
});
document.addEventListener("paste",e=>{
  if(modal.open&&page!=="open")return;
  const images=Array.from(e.clipboardData?.files||[]).filter(f=>f.type==="image/png");
  if(!images.length)return;
  e.preventDefault();takeFiles(images);
});
language();display();example(location.hash==="#shift");
