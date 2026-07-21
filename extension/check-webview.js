const fs = require("node:fs");
const vm = require("node:vm");

const extensionPath = require.resolve("./extension.js");
const source = fs.readFileSync(extensionPath, "utf8")
  .replace("module.exports = { activate, deactivate };", "module.exports = { VibeThriftChatProvider };");
const moduleForCheck = { exports: {} };

vm.runInNewContext(source, {
  require: (name) => name === "vscode" ? {} : require(name),
  module: moduleForCheck,
  exports: moduleForCheck.exports,
  console,
  URL,
  fetch: () => {}
});

const Provider = moduleForCheck.exports.VibeThriftChatProvider;
const html = new Provider({}).html({ cspSource: "vscode-webview://vibethrift-check" });
const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error("VibeThrift webview script was not generated.");
new Function(script);
console.log("Generated VibeThrift webview JavaScript parses successfully.");
