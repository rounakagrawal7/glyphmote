import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

const outfile = "viewer/glyphmote-viewer.js";
await build({
  entryPoints: ["viewer/glyphmote-viewer.ts"],
  bundle: true,
  format: "iife",
  target: ["es2020"],
  minify: true,
  legalComments: "none",
  banner: {
    js: "/*! Glyphmote embeddable viewer — MIT — https://github.com/rounakagrawal7/glyphmote */",
  },
  outfile,
});
mkdirSync("docs/viewer", { recursive: true });
copyFileSync(outfile, "docs/viewer/glyphmote-viewer.js");
console.log(`Built ${outfile} and docs/viewer/glyphmote-viewer.js`);
