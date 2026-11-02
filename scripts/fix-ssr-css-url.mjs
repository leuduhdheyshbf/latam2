#!/usr/bin/env node
/**
 * Repair the stale stylesheet URL that Nitro's `cloudflare-module` preset bakes
 * into the server bundle.
 *
 * WHY THIS EXISTS
 * `src/routes/__root.tsx` links the app stylesheet with
 * `import appCss from "../styles.css?url"` (the TanStack Start convention). The
 * client build emits the processed stylesheet under its content hash
 * (`public/assets/styles-<hash>.css`), but the SSR environment resolves `?url`
 * from the *raw source* and records a different hash in the server chunk. The
 * worker then renders:
 *
 *     <link rel="stylesheet" href="/assets/styles-<ssr-hash>.css">
 *
 * and that file is never emitted → HTTP 404 → the deployed site serves
 * completely unstyled pages. Verified in production on
 * `latam2.nyxaria.workers.dev` (stylesheet 404 while every JS chunk resolved),
 * and reproduced locally against a clean `rm -rf .output` rebuild, so it is a
 * preset integration bug — not a stale build cache.
 *
 * WHAT IT DOES
 * Runs after `vite build`: any `/assets/styles-*.css` reference in
 * `.output/server/**` whose file is missing from `.output/public/assets/` is
 * rewritten to the one emitted stylesheet. Nothing else is touched — JS chunk
 * names in the server bundle only appear in `//#region` comments, and the
 * rendered JS preloads already resolve.
 *
 * Idempotent: a correct build prints "nothing to fix" and changes nothing. Run
 * standalone (`node scripts/fix-ssr-css-url.mjs`) re-run after every build.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd();
const SERVER_DIR = join(ROOT, ".output", "server");
const ASSETS_DIR = join(ROOT, ".output", "public", "assets");

const TEXT_EXT = new Set([".mjs", ".js", ".cjs", ".html"]);
const SKIP_DIRS = new Set([".wrangler", "node_modules", ".cache", "observability"]);
const CSS_REF = /\/assets\/(styles-[A-Za-z0-9_.-]+\.css)/g;

function exists(path) {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
    } else if (entry.isFile() && TEXT_EXT.has(entry.name.slice(entry.name.lastIndexOf(".")))) {
      out.push(full);
    }
  }
  return out;
}

if (!exists(SERVER_DIR) || !exists(ASSETS_DIR)) {
  console.log("[fix-ssr-css-url] no Nitro .output/server + .output/public/assets — nothing to do");
  process.exit(0);
}

const emitted = readdirSync(ASSETS_DIR).filter((name) => /^styles-.*\.css$/.test(name));
if (emitted.length === 0) {
  console.log("[fix-ssr-css-url] no emitted stylesheet in .output/public/assets — nothing to do");
  process.exit(0);
}
if (emitted.length > 1) {
  console.warn(`[fix-ssr-css-url] ${emitted.length} stylesheets emitted (${emitted.join(", ")}) — leaving references untouched`);
  process.exit(0);
}
const emittedCss = emitted[0];

let filesChanged = 0;
let refsChanged = 0;

for (const file of walk(SERVER_DIR)) {
  const original = readFileSync(file, "utf8");
  if (!original.includes("/assets/styles-")) continue;

  let changed = 0;
  const next = original
    .split("\n")
    .map((line) => {
      // `//#region node_modules/.../assets/ssr-chunk.js` annotations are comments.
      if (line.trimStart().startsWith("//")) return line;
      return line.replace(CSS_REF, (match, name) => {
        if (exists(join(ASSETS_DIR, name))) return match;
        changed += 1;
        return `/assets/${emittedCss}`;
      });
    })
    .join("\n");

  if (changed > 0) {
    writeFileSync(file, next);
    filesChanged += 1;
    refsChanged += changed;
  }
}

if (refsChanged > 0) {
  console.log(
    `[fix-ssr-css-url] rewrote ${refsChanged} stale stylesheet reference(s) → /assets/${emittedCss} in ${filesChanged} server file(s)`,
  );
} else {
  console.log("[fix-ssr-css-url] stylesheet reference already correct — nothing to fix");
}