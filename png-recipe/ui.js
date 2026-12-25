"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const state = {a: null, b: null};
  const revision = {a: 0, b: 0};
  let different = true;

  // The two demo panels are vector illustrations, unrelated to a real model run.
  function scenery(cool) {
    const ns = "http://www.w3.org/2000/svg";
    function add(parent, type, attrs) {
      const child = document.createElementNS(ns, type);
      for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
      if (parent) parent.append(child);
      return child;
    }
    const svg = add(null, "svg", {viewBox: "0 0 600 244", preserveAspectRatio: "xMidYMid slice"});
    const colors = cool
      ? ["#416397", "#aacdcc", "#f1d7ac", "#859bb7", "#4d7a8f", "#315869", "#153948", "#0c2836", "#f6ebbd"]
      : ["#da795e", "#ffc08c", "#ffe09d", "#d58d70", "#ad5c54", "#674853", "#3a3749", "#242732", "#ffe8a7"];
    const id = cool ? "cool" : "warm";
    const defs = add(svg, "defs", {});
    const sky = add(defs, "linearGradient", {id: id+"sky", x2:"0%", y2:"100%"});
    [0, 1, 2].forEach(i => add(sky, "stop", {offset: ["0%", "42%", "76%"][i], "stop-color":colors[i]}));
    const lake = add(defs, "linearGradient", {id:id+"lake", x1:"0%", y1:"0%", x2:"0%", y2:"100%"});
    add(lake,"stop",{offset:"0%","stop-color":colors[1]});
    add(lake,"stop",{offset:"100%","stop-color":colors[4]});
    add(svg, "rect", {x:0, y:0, width:600, height:244, fill:"url(#"+id+"sky)"});
    const sun = cool ? 238 : 350;
    add(svg,"circle",{cx:sun,cy:cool?70:94,r:cool?27:36,fill:colors[8]});
    let seed = cool ? 2529 : 418;
    function value() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (let i = 0; i < 26; i++) {
      add(svg, "rect", {x:value()*620-32, y:40+value()*78, width:16+value()*140, height:1+value()*2.8,
                         rx:2, fill:colors[8], opacity:.08+value()*.22});
    }
    function ridge(anchors, color, jitter) {
      const points = [];
      for (let i=0; i<anchors.length-1; i++) {
        const [left, y] = anchors[i], [right, next] = anchors[i+1];
        for (let x=left; x<right; x+=3) {
          const h=y+(next-y)*(x-left)/(right-left)+(value()-.5)*jitter;
          points.push(x+","+h.toFixed(1));
        }
      }
      points.push("600,"+anchors.at(-1)[1], "600,244", "0,244");
      add(svg,"polygon",{points:points.join(" "), fill:color});
    }
    ridge([[0,85],[95,112],[170,80],[202,102],[229,86],[274,113],[368,138],
           [435,85],[460,89],[524,56],[600,109]],colors[3],6);
    ridge([[0,68],[74,92],[126,85],[203,127],[255,134],[325,161],[424,118],
           [447,124],[527,102],[600,65]],colors[4],4);
    ridge([[0,89],[57,109],[105,105],[162,132],[225,150],[266,170],[333,174],
           [414,154],[544,103],[599,98]],colors[5],3);
    add(svg,"rect",{x:0,y:160,width:600,height:95,fill:"url(#"+id+"lake)"});
    for(let i=0;i<150;i++) {
      const t=value();
      add(svg,"rect",{x:sun+(value()-.6)*(52+t*96), y:160+t*88, width:value()*(15+26*t),
                      height:.4+value()*1.2,fill:colors[8],opacity:value()*.66});
    }
    ridge([[0,115],[92,142],[112,158],[144,163],[164,175],[211,192],[257,229],[293,249],
           [362,251],[401,206],[431,193],[476,183],[533,165],[600,135]],colors[6],3);
    ridge([[0,123],[44,163],[121,182],[182,217],[248,249],[350,258],
           [420,240],[484,221],[567,188],[600,174]],colors[7],5);
    for(let i=0;i<63;i++){
      const left=i%2===0;
      const x=left?value()*113:521+value()*86;
      const y=left?167+x*.31:205-(x-520)*.32;
      const size=(left?66-x*.35:32+(x-520)*.26)*(.26+value()*.83);
      const w=size*.16;
      add(svg,"path",{d:"M"+x+" "+(y-size)+"l"+w+" "+size+"h"+(-w*2)+"Z",fill:colors[7]});
    }
    for (const [x,y,w] of [[304,53,12],[323,43,8],[282,56,6]]) {
      add(svg,"path",{d:"M"+x+" "+y+"q"+w*.6+" -3 "+w+" 2 q"+w*.5+" -5 "+w+" -4",
          fill:"none", stroke:colors[6],"stroke-width":1.4,"stroke-linecap":"round"});
    }
    return svg;
  }

  function demo(cool) {
    const graph = {
      1:{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:"coast-v2.safetensors"}},
      2:{class_type:"CLIPTextEncode",inputs:{text:cool?"a still lake at dawn, cool mist":"a still lake at dusk, warm light"}},
      3:{class_type:"CLIPTextEncode",inputs:{text:"letters, watermark"}},
      5:{class_type:"KSampler",inputs:{
        model:["1",0],positive:["2",0],negative:["3",0],seed:cool?731946:731945,
        steps:cool?32:24,cfg:cool?6.5:7.5,sampler_name:"dpmpp_2m",scheduler:"karras",denoise:1,
      }},
    };
    return {recipe:Recipe.fromMetadata({prompt:JSON.stringify(graph)},1536,640),
      name:cool?"晨雾 · 示例":"晚霞 · 示例",sample:true,cool};
  }

  function hint(text, failed = false) {
    $("message").textContent=text;
    $("message").classList.toggle("error", failed);
  }

  function paint(side) {
    const slot=$("slot-"+side), current=state[side], art=slot.querySelector(".art");
    art.replaceChildren();
    if (current?.sample) art.append(scenery(current.cool));
    else if (current?.url) {
      const img = document.createElement("img");
      img.alt="";
      img.src=current.url;
      img.onerror=()=>{ if(state[side]===current) slot.querySelector(".note").textContent="预览解码失败，仍可查看已读到的参数。"; };
      art.append(img);
    }
    const drop=slot.querySelector(".drop");
    drop.hidden=Boolean(current?.sample||current?.url);
    drop.textContent=current?"大图仅显示参数":"拖入 PNG 或点这里选择";
    slot.querySelector(".pick-label").textContent=current?"更换 PNG":"选择 PNG";
    slot.querySelector("strong").textContent=current?.name || "未选择文件";
    slot.querySelector(".strip span").textContent=current
      ? current.recipe.format+" · "+current.recipe.width+" × "+current.recipe.height : "";
    slot.querySelector(".note").textContent=current?.recipe.note || "";
  }

  function replace(side, next) {
    if (state[side]?.url) URL.revokeObjectURL(state[side].url);
    state[side]=next;
    paint(side);
  }

  function render() {
    const a=state.a?.recipe, b=state.b?.recipe;
    const rows=a && b ? Recipe.diff(a,b) : [];
    const modified=rows.filter(r=>r.kind!=="same");
    const showing=different?modified:rows;
    $("rows").replaceChildren();
    $("all").setAttribute("aria-pressed",String(!different));
    $("changed").setAttribute("aria-pressed",String(different));
    $("all").querySelector("b").textContent=rows.length;
    $("changed").querySelector("b").textContent=modified.length;
    $("download").disabled=!(a && b);
    $("columns").hidden=!showing.length;
    $("empty").hidden=Boolean(showing.length);
    $("empty").textContent=a&&b
      ? (a.fields.size===1||b.fields.size===1?"没有足够的出图参数可以比较。":"读到的参数相同。切到“全部”查看明细。")
      : "选好两张图后，这里会列出差异。";
    for (const r of showing) {
      const item=document.createElement("div");
      item.className="line grid "+r.kind;
      const label=document.createElement("span");
      label.textContent=r.label;
      if(r.node){
        const tag=document.createElement("small");tag.textContent=r.node;label.append(tag);
      }
      item.append(label);
      for(const value of [r.a,r.b]) {
        const cell=document.createElement("span");
        if(value===null) cell.textContent="—";
        else if(r.sensitive&&!$("reveal").checked){
          cell.className="masked";cell.textContent="已隐藏";
        } else cell.textContent=value;
        item.append(cell);
      }
      $("rows").append(item);
    }
  }

  function reset(samples) {
    ++revision.a; ++revision.b;
    $("reveal").checked=false; different=true;
    replace("a",samples?demo(false):null);
    replace("b",samples?demo(true):null);
    render();
    hint(samples?"当前是两组示例参数，配图为示意。拖入自己的 PNG 试试。":"可以同时拖入两张 PNG。提示词默认隐藏。");
  }

  async function load(side,file) {
    const turn=++revision[side];
    try{
      if(!file || file.size>Recipe.MAX_BYTES) throw new Error("请选择不超过 48 MiB 的 PNG。");
      const recipe=await Recipe.parsePNG(await file.arrayBuffer());
      if(turn!==revision[side])return "";
      // A first real file clears the other demo, never mix samples with user inputs.
      const other=side==="a"?"b":"a";
      if(state[other]?.sample) replace(other,null);
      const preview=recipe.width*recipe.height<=16777216;
      const url=preview?URL.createObjectURL(file.slice(0,file.size,"image/png")):null;
      $("reveal").checked=false;
      replace(side,{recipe,name:file.name,url});
      render();
      return "";
    } catch(e) {
      return turn===revision[side]?side.toUpperCase()+" · "+e.message:"";
    }
  }

  let action=0;
  async function take(side,files) {
    if(!files.length)return;
    if(files.length>2) { hint("一次只能比较两张 PNG。",true); return; }
    const op=++action;
    hint("读取中…");
    const a=files.length===2?["a","b"]:[side];
    const errors=(await Promise.all(a.map((value,i)=>load(value,files[i])))).filter(Boolean);
    if (op!==action) return;
    if(errors.length)hint(errors.join("　")+"　读取失败的那一侧未加载新文件。",true);
    else hint(state.a && state.b?"左右两张已读取。差异以 PNG 内保存的字段为准。":"还差一张 PNG，就能对比了。");
  }

  for(const side of ["a","b"]){
    const input=$("input-"+side),slot=$("slot-"+side);
    slot.querySelector(".picker").onclick=()=>input.click();
    input.onchange=()=>{const files=Array.from(input.files);input.value="";take(side,files)};
    slot.ondragover=e=>{e.preventDefault();slot.classList.add("dragging")};
    slot.ondragleave=e=>{if(!slot.contains(e.relatedTarget))slot.classList.remove("dragging")};
    slot.ondrop=e=>{e.preventDefault();slot.classList.remove("dragging");take(side,Array.from(e.dataTransfer.files))};
  }
  for (const event of ["dragover","drop"]) window.addEventListener(event,e=>e.preventDefault());
  $("sample").onclick=()=>{++action;reset(true)};
  $("clear").onclick=()=>{++action;reset(false)};
  $("swap").onclick=()=>{
    ++action; ++revision.a; ++revision.b;
    [state.a,state.b]=[state.b,state.a];paint("a");paint("b");render();
    hint("已交换左右两张。");
  };
  $("all").onclick=()=>{different=false;render()};
  $("changed").onclick=()=>{different=true;render()};
  $("reveal").onchange=render;
  $("download").onclick=()=>{
    if(!state.a || !state.b)return;
    const report=Recipe.safeReport(state.a.recipe,state.b.recipe);
    const body=new Blob([JSON.stringify(report,null,2)+"\n"],{type:"application/json"});
    const link=document.createElement("a");
    link.href=URL.createObjectURL(body);
    link.download="png-diff.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    hint("已导出可见参数的对照表。文件名和正负提示词均已省略。");
  };
  reset(true);
})();
