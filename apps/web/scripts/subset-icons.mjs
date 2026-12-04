// Builds app/fonts/MaterialSymbolsOutlined-Subset.woff2 with only the icons
// the storefront uses (the full font is 1.1 MB, the subset a few KB).
//
// Run after adding a new icon:  node scripts/subset-icons.mjs
// Behind a proxy:               NODE_USE_ENV_PROXY=1 HTTPS_PROXY=... node scripts/subset-icons.mjs
//
// It scans app/, components/, context/ and lib/ for words that are Material
// Symbols names (in strings and JSX text of files using the icon font), then
// asks Google Fonts for a font holding just those icons, all axes kept.

import { Buffer } from 'node:buffer';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODEPOINTS_URL =
  'https://raw.githubusercontent.com/google/material-design-icons/master/variablefont/MaterialSymbolsOutlined%5BFILL%2CGRAD%2Copsz%2Cwght%5D.codepoints';
const OUTPUT = path.join(root, 'app/fonts/MaterialSymbolsOutlined-Subset.woff2');
// Icons the code builds at runtime and the scan cannot see.
const ALWAYS = ['dark_mode', 'light_mode', 'expand_less', 'expand_more'];

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(full);
      return /\.(tsx?|jsx?)$/.test(entry.name) ? [full] : [];
    }),
  );
  return files.flat();
}

const known = new Set(
  (await (await fetch(CODEPOINTS_URL)).text())
    .split('\n')
    .map((line) => line.split(' ')[0])
    .filter(Boolean),
);

const used = new Set(ALWAYS);
for (const dir of ['app', 'components', 'context', 'lib']) {
  for (const file of await sourceFiles(path.join(root, dir)).catch(() => [])) {
    const source = await readFile(file, 'utf8');
    if (!source.includes('material-symbols-outlined')) continue;
    const literals = source.match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`|>[^<>{}]*</g) ?? [];
    for (const literal of literals) {
      for (const word of literal.match(/[a-z][a-z0-9_]*/g) ?? []) {
        if (known.has(word)) used.add(word);
      }
    }
  }
}

const names = [...used].sort();
const css = await (
  await fetch(
    `https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&icon_names=${names.join(',')}&display=block`,
    // A modern browser user agent gets woff2.
    { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' } },
  )
).text();
const fontUrl = css.match(/url\((https:[^)]+)\)/)?.[1];
if (!fontUrl) throw new Error(`Google Fonts answered without a font:\n${css.slice(0, 500)}`);
const font = Buffer.from(await (await fetch(fontUrl)).arrayBuffer());
await writeFile(OUTPUT, font);
console.log(`${names.length} icons, ${(font.length / 1024).toFixed(1)} KB -> ${path.relative(root, OUTPUT)}`);
console.log(names.join(' '));
