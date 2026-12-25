"use strict";
const {readFileSync, writeFileSync} = require("node:fs");
const {createHash} = require("node:crypto");
const {join} = require("node:path");

function read(file) {
  return readFileSync(join(__dirname, file), "utf8").replace(/\r\n/g, "\n");
}

function build() {
  const hashes = [];
  let html = read("index.html");
  for (const name of ["recipe.js", "ui.js"]) {
    const source = read(name);
    if (/<\/script/i.test(source)) throw new Error("Unexpected closing script tag");
    const digest = createHash("sha256").update(source).digest("base64");
    hashes.push("'sha256-" + digest + "'");
    html = html.replace('<script src="' + name + '"></script>', () => "<script>" + source + "</script>");
  }
  html = html.replace("script-src 'self' 'unsafe-inline'", "script-src " + hashes.join(" "));
  html = html.replace('<link rel="stylesheet" href="style.css">', () => "<style>" + read("style.css") + "</style>");
  if (/<script src=|<link rel="stylesheet"/.test(html) || !html.includes(hashes.join(" ")))
    throw new Error("Template changed, expected the two local scripts and stylesheet");
  return html;
}

if (require.main === module) {
  const target = process.argv[2] || "PNG-Recipe.html";
  writeFileSync(target, build(), {flag:"wx", encoding:"utf8"});
  console.log(target);
}
module.exports = {build};
