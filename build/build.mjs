// Build script: produces the single, self-contained room-copilot.html.
//
// 1. Bundles the official Anthropic TypeScript SDK (@anthropic-ai/sdk, pinned in
//    package.json) for the browser with esbuild, as a minified IIFE that sets
//    window.AnthropicSDK = { Anthropic }.
// 2. Inlines that bundle into src/room-copilot.src.html at the
//    /*__ANTHROPIC_SDK_BUNDLE__*/ placeholder.
// 3. Writes room-copilot.html at the project root.
//
// Why bundle instead of loading from a CDN: the page then works offline-first,
// doesn't depend on a third-party CDN being reachable, and is truly one file.
//
// Usage: npm run build

import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const result = await build({
  stdin: {
    contents: `import Anthropic from "@anthropic-ai/sdk"; window.AnthropicSDK = { Anthropic };`,
    resolveDir: root,
    loader: "js",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome100", "safari15", "firefox100"],
  minify: true,
  legalComments: "inline", // keep the SDK's MIT license notice
  write: false,
});

let sdk = result.outputFiles[0].text;
// A literal "</script" inside inline JS would end the <script> element early.
sdk = sdk.replace(/<\/script/gi, "<\\/script");

const srcPath = path.join(root, "src", "room-copilot.src.html");
const src = await readFile(srcPath, "utf8");
const marker = "/*__ANTHROPIC_SDK_BUNDLE__*/";
if (!src.includes(marker)) throw new Error(`Placeholder ${marker} not found in ${srcPath}`);

// Function replacement so "$&"-style sequences in the bundle aren't interpreted.
const out = src.replace(marker, () => sdk);
const outPath = path.join(root, "room-copilot.html");
await writeFile(outPath, out);

const kb = (n) => (n / 1024).toFixed(0) + " KB";
console.log(`Built ${path.relative(root, outPath)} (${kb(out.length)}; SDK bundle ${kb(sdk.length)})`);
