/* A single pixel with hand-written metadata for the reader tests. */
"use strict";
const {deflateSync} = require("node:zlib");
const {crc32} = require("./recipe.js");

function number32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(tag, data) {
  const body = Buffer.concat([Buffer.from(tag, "ascii"), Buffer.from(data)]);
  return Buffer.concat([number32(data.length), body, number32(crc32(body))]);
}

function png(...chunks) {
  const ihdr = Buffer.from([0,0,0,1, 0,0,0,1, 8,2,0,0,0]);
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    chunk("IHDR", ihdr), ...chunks,
    chunk("IDAT", deflateSync(Buffer.from([0,34,68,102]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function text(name, str, encoding="tEXt", compressed=false) {
  const key = Buffer.from(name + "\0", "latin1");
  const raw = Buffer.from(str, encoding === "iTXt" ? "utf8" : "latin1");
  if (encoding === "zTXt")
    return chunk(encoding, Buffer.concat([key, Buffer.from([0]), deflateSync(raw)]));
  if (encoding === "iTXt")
    return chunk(encoding, Buffer.concat([key, Buffer.from([compressed?1:0,0]),
      Buffer.from("zh-CN\0标题\0"), compressed ? deflateSync(raw) : raw]));
  return chunk(encoding, Buffer.concat([key, raw]));
}

function graph(seed=123) {
  return {
    1: {class_type: "CheckpointLoaderSimple", inputs: {ckpt_name: "coast.safetensors"}},
    2: {class_type: "LoraLoader", inputs: {lora_name: "sky.safetensors", strength_model: 0.7, model: ["1", 0]}},
    3: {class_type: "CLIPTextEncode", inputs: {text: "海风，薄雾"}},
    4: {class_type: "CLIPTextEncode", inputs: {text: "letters"}},
    9: {class_type: "KSampler", inputs: {
      seed, steps: 30, cfg: 6, sampler_name: "euler", scheduler: "normal",
      denoise: 0.86, model: ["2",0], positive: ["3",0], negative: ["4",0],
    }},
  };
}

function webui() {
  return 'sea wind\nmorning light\nNegative prompt: letters, people\nSteps: 28, Sampler: Euler, CFG scale: 7, Seed: 58304183012566019, Size: 1x1, Model: "shore, rev 2", Clip skip: 2';
}

module.exports = {chunk, png, text, graph, webui};
