"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {graph, png, chunk, text, webui} = require("./fixtures.js");
const {crc32, MAX_TEXT, parsePNG, fromMetadata, diff, safeReport} = require("./recipe.js");

const field = (page, key) => page.fields.get(key)?.value;
const comfy = obj => fromMetadata({prompt:JSON.stringify(obj)}, 512, 768);

test("CRC-32 matches the standard check value", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});

test("an untagged PNG does not get invented settings", async () => {
  const a = await parsePNG(png());
  assert.equal(a.format,"PNG");
  assert.equal(a.fields.size,1);
  assert.equal(field(a,"图片尺寸"),"1 × 1");
  assert.match(a.note,/未找到/);
});

for (const [tag, compress] of [["tEXt",false],["zTXt",true],["iTXt",false],["iTXt",true]]) {
  test("read the same graph in "+tag+" compressed="+compress, async () => {
    let data = JSON.stringify(graph(0));
    if (tag !== "iTXt") data = data.replace(/[^\x00-\x7f]/g, c => "\\u"+c.charCodeAt().toString(16).padStart(4,"0"));
    const page = await parsePNG(png(text("prompt",data,tag,compress)));
    assert.equal(page.format,"ComfyUI");
    assert.equal(field(page,"正向提示词"),"海风，薄雾");
    assert.equal(field(page,"负向提示词"),"letters");
    assert.equal(field(page,"模型"),"coast.safetensors");
    assert.equal(field(page,"LoRA"),"sky.safetensors × 0.7");
    assert.equal(field(page,"Seed"),"0");
  });
}

test("unsafe integer tokens survive without rewriting quoted content", () => {
  const json = String.raw`{"9":{"class_type":"KSampler","inputs":{"seed":18446744073709551615,"cfg":6.25,"positive":"the seed is \"10000000000000000\""}}}`;
  const item=fromMetadata({prompt:json},20,30);
  assert.equal(field(item,"Seed"),"18446744073709551615");
  assert.equal(field(item,"CFG"),"6.25");
  assert.equal(field(item,"正向提示词"),'the seed is "10000000000000000"');
});

test("the reader honors a view's offset into an existing array", async () => {
  const a=png(text("parameters",webui()));
  const view=Buffer.concat([Buffer.alloc(31),a,Buffer.alloc(6)]).subarray(31,31+a.length);
  assert.equal(field(await parsePNG(view),"Seed"),"58304183012566019");
});

test("quoted commas and multiline prompts in WebUI", async () => {
  const a=await parsePNG(png(text("parameters",webui(),"zTXt")));
  assert.equal(field(a,"模型"),"shore, rev 2");
  assert.equal(field(a,"正向提示词"),"sea wind\nmorning light");
  assert.equal(field(a,"负向提示词"),"letters, people");
  assert.equal(field(a,"Clip skip"),"2");
});

test("two samplers stay separate even when they share a model", () => {
  const g=graph();
  g[10]={class_type:"KSamplerAdvanced",inputs:{...g[9].inputs,seed:undefined,noise_seed:444}};
  const item=comfy(g);
  assert.equal(field(item,"#9 Seed"),"123");
  assert.equal(field(item,"#10 Seed"),"444");
  assert.equal(field(item,"#10 模型"),"coast.safetensors");
});

test("cyclic links terminate and missing nodes do not leak into the comparison", () => {
  const g=graph();
  g[2].inputs.model=["2",0];
  g[9].inputs.negative=["absent",0];
  const item=comfy(g);
  assert.equal(field(item,"模型"),undefined);
  assert.equal(field(item,"负向提示词"),undefined);
  assert.equal(field(item,"LoRA"),"sky.safetensors × 0.7");
});

test("editor-only workflows show a count, never an inferred seed", () => {
  const item=fromMetadata({workflow:'{"nodes":[{"widgets_values":[123]}]}'},1,1);
  assert.equal(field(item,"节点数"),"1");
  assert.equal(field(item,"Seed"),undefined);
  assert.match(item.note,/编辑器/);
});

test("duplicates are accepted only when the values agree", async () => {
  const a=text("parameters",webui());
  assert.equal((await parsePNG(png(a,a))).format,"WebUI");
  await assert.rejects(parsePNG(png(a,text("parameters","Steps: 30"))),/多份/);
});

test("bad CRC, truncation, magic and trailing bytes are rejected", async () => {
  const bytes=png(text("parameters",webui()));
  const copy=Buffer.from(bytes);
  copy[56]^=0x20;
  await assert.rejects(parsePNG(copy),/校验失败/);
  await assert.rejects(parsePNG(bytes.subarray(0,-1)),/不完整|截断/);
  await assert.rejects(parsePNG(bytes.subarray(1)),/PNG/);
  await assert.rejects(parsePNG(Buffer.concat([bytes,Buffer.of(3)])),/结束块/);
});

test("truncated header fails instead of reading past the buffer", async () => {
  const empty=png().subarray(0,12);
  await assert.rejects(parsePNG(empty),/数据块不完整/);
});

test("invalid compression method, missing separator and invalid UTF-8", async () => {
  await assert.rejects(parsePNG(png(chunk("zTXt",Buffer.from("parameters\0\x03x")))),/压缩方法/);
  await assert.rejects(parsePNG(png(chunk("tEXt",Buffer.from("prompt")))),/结束符/);
  const blob=Buffer.concat([Buffer.from("prompt\0\0\0\0\0"),Buffer.of(255)]);
  await assert.rejects(parsePNG(png(chunk("iTXt",blob))),/UTF-8/);
});

test("a broken deflate stream fails closed", async () => {
  await assert.rejects(parsePNG(png(chunk("zTXt",Buffer.from("prompt\0\0junk")))),/损坏/);
});

test("the text limit covers multiple compressed fields combined", async () => {
  const unit="x".repeat(MAX_TEXT/2+1);
  await assert.rejects(parsePNG(png(text("parameters",unit,"zTXt"),text("workflow",unit,"iTXt",true))),/4 MiB/);
});

test("no external text field can introduce markup into the JSON report", () => {
  const g=graph();
  g[3].inputs.text='<img src="x" onerror="alert(1)">';
  const report=JSON.stringify(safeReport(comfy(g),comfy(graph())));
  for (const name of ["onerror","letters","海风","正向提示词","负向提示词"]) assert.ok(!report.includes(name));
  assert.ok(report.includes("coast.safetensors"));
});

test("handle an empty graph and explicit malformed metadata", () => {
  assert.match(comfy({}).note,/没有找到/);
  assert.throws(()=>fromMetadata({prompt:"}"},10,10),/JSON/);
  assert.throws(()=>fromMetadata({parameters:"nothing here"},10,10),/Steps/);
  assert.throws(()=>fromMetadata({parameters:'Steps: 12, Model: "abc'},10,10),/引号/);
});

test("diff reports added, removed, changed and unchanged fields", () => {
  const g=graph();
  delete g[9].inputs.denoise;
  g[9].inputs.end_at_step=30;
  const rows=diff(comfy(g),comfy(graph(999)));
  const flags=Object.fromEntries(rows.map(r=>[r.label,r.kind]));
  assert.equal(flags["降噪"],"added");
  assert.equal(flags["结束步"],"removed");
  assert.equal(flags.Seed,"changed");
  assert.equal(flags["图片尺寸"],"same");
});
