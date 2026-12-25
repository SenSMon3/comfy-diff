/* PNG recipe reader. The same code runs in a browser and in the Node tests. */
"use strict";
const Recipe = (() => {
  const MAX_BYTES = 48 * 1024 * 1024;
  const MAX_TEXT = 4 * 1024 * 1024;
  const magic = [137, 80, 78, 71, 13, 10, 26, 10];
  const keys = new Set(["parameters", "prompt", "workflow"]);
  const table = Uint32Array.from({length: 256}, (_, value) => {
    for (let i = 0; i < 8; i++) value = value & 1 ? (0xedb88320 ^ (value >>> 1)) : value >>> 1;
    return value;
  });

  function check(test, message) {
    if (!test) throw new Error(message);
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const b of bytes) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function latin1(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += 8192)
      parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    return parts.join("");
  }

  function utf8(bytes) {
    try {
      return new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    } catch {
      throw new Error("PNG 的国际文本不是有效的 UTF-8。");
    }
  }

  async function inflate(bytes, available) {
    check(typeof DecompressionStream === "function", "浏览器不支持解压文本，请用新版 Chrome 或 Firefox。");
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
    const chunks = [];
    let length = 0;
    try {
      for (;;) {
        let next;
        try { next = await reader.read(); }
        catch { throw new Error("PNG 中的压缩文本损坏了。"); }
        if (next.done) break;
        length += next.value.byteLength;
        if (length > available) {
          await reader.cancel().catch(() => {});
          throw new Error("解压后的参数超过 4 MiB。");
        }
        chunks.push(next.value);
      }
    } finally {
      reader.releaseLock();
    }
    const out = new Uint8Array(length);
    let pos = 0;
    for (const block of chunks) { out.set(block, pos); pos += block.length; }
    return out;
  }

  function endOfField(bytes, start) {
    const pos = bytes.indexOf(0, start);
    check(pos >= start, "PNG 文本字段缺少结束符。");
    return pos;
  }

  async function readText(type, bytes, remaining) {
    const end = endOfField(bytes, 0);
    check(end > 0 && end <= 79, "PNG 文本关键字长度不对。");
    const name = latin1(bytes.subarray(0, end));
    if (!keys.has(name)) return null;
    let begin = end + 1;
    let compressed = false;
    if (type === "zTXt") {
      check(bytes[begin++] === 0, "不认识这种 zTXt 压缩方法。");
      compressed = true;
    } else if (type === "iTXt") {
      const flag = bytes[begin++];
      check((flag === 0 || flag === 1) && bytes[begin++] === 0, "iTXt 压缩标志不正确。");
      compressed = flag === 1;
      begin = endOfField(bytes, begin) + 1; // language
      begin = endOfField(bytes, begin) + 1; // translated keyword
    }
    let raw = bytes.subarray(begin);
    if (compressed) raw = await inflate(raw, remaining);
    check(raw.length <= remaining, "参数文本超过 4 MiB。");
    return {name, length: raw.length, text: type === "iTXt" ? utf8(raw) : latin1(raw)};
  }

  async function parsePNG(input) {
    const raw = input instanceof Uint8Array ? input : new Uint8Array(input);
    check(raw.length <= MAX_BYTES, "文件超过 48 MiB。");
    check(magic.every((n, i) => n === raw[i]), "请选择原始 PNG 文件。");
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const meta = Object.create(null);
    let pos = 8, width = 0, height = 0, data = false, ended = false, chunks = 0;
    let available = MAX_TEXT;
    while (pos < raw.length) {
      check(++chunks <= 12000, "PNG 数据块过多。");
      check(pos + 12 <= raw.length, "PNG 数据块不完整。");
      const size = view.getUint32(pos);
      const type = latin1(raw.subarray(pos + 4, pos + 8));
      const end = pos + 8 + size;
      check(end + 4 <= raw.length, "PNG 数据块被截断了。");
      check(/^[a-zA-Z]{4}$/.test(type), "数据块类型无效。");
      check(crc32(raw.subarray(pos + 4, end)) === view.getUint32(end), type + " 校验失败。");
      const block = raw.subarray(pos + 8, end);
      if (type === "IHDR") {
        check(pos === 8 && size === 13, "PNG 文件头无效。");
        width = view.getUint32(pos + 8);
        height = view.getUint32(pos + 12);
        check(width > 0 && height > 0 && width <= 0x7fffffff && height <= 0x7fffffff, "尺寸无效。");
      } else {
        check(width > 0, "缺少 PNG 文件头。");
        if (type === "IDAT") data = true;
        if (["tEXt", "zTXt", "iTXt"].includes(type)) {
          const item = await readText(type, block, available);
          if (item) {
            check(!Object.hasOwn(meta, item.name) || meta[item.name] === item.text,
              "图片内有多份不同的 " + item.name + "，无法判断使用哪一份。");
            meta[item.name] = item.text;
            available -= item.length;
          }
        }
        if (type === "IEND") {
          check(size === 0 && end + 4 === raw.length, "PNG 结束块异常。");
          ended = true;
          break;
        }
      }
      pos = end + 4;
    }
    check(ended && data, "缺少图像数据或文件结尾。");
    return fromMetadata(meta, width, height);
  }

  // A seed may exceed the range of an exact JavaScript integer.
  function parseJSON(text) {
    const lexemes = /"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?/g;
    try {
      JSON.parse(text);
      const exact = text.replace(lexemes, token => {
        if (token.startsWith('"') || /[.eE]/.test(token)) return token;
        return Number.isSafeInteger(Number(token)) ? token : '"' + token + '"';
      });
      return JSON.parse(exact);
    } catch { throw new Error("工作流 JSON 读不出来。"); }
  }

  function isRecord(obj) { return obj !== null && typeof obj === "object" && !Array.isArray(obj); }
  function scalar(v) { return ["number", "string", "boolean"].includes(typeof v); }

  function put(output, key, value, prefix = "") {
    if (!scalar(value) || String(value).trim() === "") return;
    const id = prefix + key;
    check(output.size < 500, "可比较字段超过 500 个，请缩小工作流。");
    output.set(id, {key: id, label: key, node: prefix.trim(), value: String(value),
      sensitive: key === "正向提示词" || key === "负向提示词"});
  }

  function readGraph(prompt, output) {
    check(isRecord(prompt), "ComfyUI 的 prompt 需要是节点表。");
    const entries = Object.entries(prompt);
    check(entries.length <= 5000, "工作流超过 5000 个节点。");
    const samplers = entries.filter(([, n]) =>
      ["KSampler", "KSamplerAdvanced"].includes(n?.class_type) && isRecord(n.inputs));
    check(samplers.length <= 40, "采样器过多。");
    const directFields = {
      seed: "Seed", noise_seed: "Seed", steps: "Steps", cfg: "CFG",
      sampler_name: "采样器", scheduler: "调度器", denoise: "降噪",
      start_at_step: "起始步", end_at_step: "结束步",
    };
    function walk(link, mode) {
      const pending = [link], seen = new Set(), found = [];
      while (pending.length) {
        const edge = pending.pop();
        if (!Array.isArray(edge) || edge.length !== 2 || !scalar(edge[0]) || !Number.isInteger(edge[1])) continue;
        const id = String(edge[0]);
        if (seen.has(id) || !Object.hasOwn(prompt, id)) continue;
        seen.add(id);
        const node = prompt[id], inputs = node?.inputs;
        if (!isRecord(inputs)) continue;
        if (mode === "text") {
          if (node.class_type === "CLIPTextEncode" && typeof inputs.text === "string") found.push(inputs.text);
          for (const key of ["conditioning_2", "conditioning_1", "conditioning", "positive", "negative"])
            if (key in inputs) pending.push(inputs[key]);
        } else {
          if (mode === "model") {
            const model = inputs.ckpt_name ?? inputs.unet_name;
            if (typeof model === "string") found.push(model);
          } else if (typeof inputs.lora_name === "string") {
            const scale = scalar(inputs.strength_model) ? " × " + inputs.strength_model : "";
            found.push(inputs.lora_name + scale);
          }
          pending.push(inputs.model);
        }
        check(seen.size <= 1000 && found.length <= 100, "采样器上游节点太多。");
      }
      return found.join("\n");
    }
    for (const [id, sampler] of samplers) {
      const inputs = sampler.inputs;
      const prefix = samplers.length === 1 ? "" : "#" + id + " ";
      put(output, "模型", walk(inputs.model, "model"), prefix);
      put(output, "LoRA", walk(inputs.model, "lora"), prefix);
      for (const [key, field] of Object.entries(directFields)) put(output, field, inputs[key], prefix);
      for (const [key, label] of [["positive", "正向提示词"], ["negative", "负向提示词"]])
        put(output, label, typeof inputs[key] === "string" ? inputs[key] : walk(inputs[key], "text"), prefix);
    }
    return samplers.length;
  }

  function settings(line) {
    const tokens = [];
    let inString = false, escape = false, start = 0;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (escape) { escape = false; continue; }
      if (c === "\\" && inString) escape = true;
      else if (c === '"') inString = !inString;
      else if (!inString && c === ",") {
        tokens.push(line.slice(start, i).trim()); start = i + 1;
      }
    }
    check(!inString, "WebUI 参数中的引号没有闭合。");
    tokens.push(line.slice(start).trim());
    return tokens;
  }

  function readWebUI(text, output) {
    const rows = text.replace(/\r\n?/g, "\n").trim().split("\n");
    const final = rows.pop();
    check(/^Steps:\s*\d+/i.test(final), "没有找到以 Steps 开头的 WebUI 参数行。");
    const names = new Map(Object.entries({
      steps: "Steps", sampler: "采样器", seed: "Seed", model: "模型",
      "cfg scale": "CFG", "schedule type": "调度器", "denoising strength": "降噪",
      "clip skip": "Clip skip", "model hash": "模型标识", "vae": "VAE",
      "hires upscaler": "放大器", "hires steps": "放大步数",
    }));
    for (const field of settings(final)) {
      const cut = field.indexOf(":");
      if (cut <= 0) continue;
      const label = names.get(field.slice(0, cut).trim().toLowerCase());
      if (!label) continue;
      let value = field.slice(cut + 1).trim();
      if (value.startsWith('"')) {
        try { value = JSON.parse(value); } catch { /* retain literal field */ }
      }
      put(output, label, value);
    }
    const boundary = rows.findIndex(row => /^Negative prompt:/i.test(row));
    put(output, "正向提示词", rows.slice(0, boundary < 0 ? rows.length : boundary).join("\n"));
    if (boundary >= 0)
      put(output, "负向提示词", rows.slice(boundary).join("\n").replace(/^Negative prompt:\s*/i, ""));
  }

  function fromMetadata(meta, width, height) {
    const fields = new Map();
    put(fields, "图片尺寸", width + " × " + height);
    let format, note = "";
    if (Object.hasOwn(meta, "prompt")) {
      format = "ComfyUI";
      const count = readGraph(parseJSON(meta.prompt), fields);
      if (!count) note = "没有找到常见的 KSampler 节点。";
      if (count > 1) note = "有多个采样器，逐一按节点编号对齐。";
      if (Object.hasOwn(meta, "parameters")) note += " 同时有 WebUI 字段，优先读取 ComfyUI。";
    } else if (Object.hasOwn(meta, "parameters")) {
      format = "WebUI";
      readWebUI(meta.parameters, fields);
    } else if (Object.hasOwn(meta, "workflow")) {
      const flow = parseJSON(meta.workflow);
      check(Array.isArray(flow?.nodes), "工作流里没有 nodes 列表。");
      format = "ComfyUI";
      put(fields, "节点数", flow.nodes.length);
      note = "仅有编辑器工作流，无法可靠识别采样参数。";
    } else {
      format = "PNG";
      note = "未找到出图参数。图片可能在转发或导出时丢失了元数据。";
    }
    return {format, width, height, fields, note};
  }

  function diff(a, b) {
    const ids = new Set([...a.fields.keys(), ...b.fields.keys()]);
    return Array.from(ids, id => {
      const left = a.fields.get(id), right = b.fields.get(id);
      const meta = left || right;
      return {label: meta.label, node: meta.node, sensitive: meta.sensitive,
        a: left?.value ?? null, b: right?.value ?? null,
        kind: !left ? "added" : !right ? "removed" : left.value === right.value ? "same" : "changed"};
    });
  }

  function safeReport(a, b) {
    return {
      formats: [a.format, b.format], notes: [a.note, b.note],
      fields: diff(a, b).filter(v => !v.sensitive).map(({label, node, a, b, kind}) => ({label, node, a, b, kind})),
    };
  }

  return {MAX_BYTES, MAX_TEXT, crc32, parsePNG, fromMetadata, diff, safeReport};
})();
if (typeof module !== "undefined" && module.exports) module.exports = Recipe;
