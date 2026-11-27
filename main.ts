// Halcyon Sortie — make.fun best-game entry (Node 22, stdlib only).
// The game is the static folder game/ beside this file: plain HTML +
// JS that a desktop browser loads offline (game/index.html, no library,
// no network). This program stages game/ and screenshots/ into the
// output directory and writes dossier.json, the summary the judge
// reads, using the vendored make.fun library.
//
// Run it locally with MAKEFUN_OUTPUT_DIR=out node main.ts (the
// grader's container uses /output), then serve `out` and open
// game/index.html in a desktop browser.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function stageFolder(name) {
  const src = join(repoRoot, name);
  const dst = join(outDir, name);
  if (!existsSync(src)) return false;
  cpSync(src, dst, { recursive: true });
  return true;
}

mkdirSync(outDir, { recursive: true });
stageFolder('game');
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
stageFolder('screenshots');

// The scorer's own caps (reference/gate.json). Only text_max_bytes
// shapes the bytes; the rest refuse an entry the scorer would refuse:
// more than 4 screenshots or one over 256 KiB; more than 993 files
// under game/ or 48 MiB of game files in all; a path under game/ over
// 1000 bytes.
const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log('Halcyon Sortie staged in ' + outDir);
console.log('dossier bytes: ' + dossier.length);
