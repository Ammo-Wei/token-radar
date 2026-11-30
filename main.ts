// Token launch radar: read the sealed snapshot, rank its pre-token
// protocols, and write the dashboard the judge reads.
//
//   node main.ts --input <snapshot file or its directory>
//
// Reads the snapshot (default /input/snapshot.json), scores every
// protocol with the model in lib/model.ts, and writes to the output
// directory (MAKEFUN_OUTPUT_DIR, or /output when it is not set):
//   board.json            the ranked board, 200 rows
//   data.js               the same board, as a script the page loads
//   dashboard/            the static page (index.html, app.css, app.js)
//   screenshots/          the three screenshots of the page
//   dossier.json          buildDossier's dossier of dashboard/ + shots
//
// The run is deterministic: the same snapshot always writes the same
// bytes, because no clock, no random value and no environment detail
// ever reaches an output file.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { buildRadar } from './lib/model.ts';
import type { Snapshot } from './lib/model.ts';

const DEFAULT_INPUT = '/input/snapshot.json';
const DEFAULT_OUTPUT = '/output';

function flagValue(argv: string[], flag: string): string | null {
  const at = argv.indexOf(flag);
  return at >= 0 && at + 1 < argv.length ? argv[at + 1]! : null;
}

function resolveInput(argv: string[]): string {
  const given = flagValue(argv, '--input') ?? DEFAULT_INPUT;
  const st = statSync(given);
  return st.isDirectory() ? join(given, 'snapshot.json') : given;
}

function resolveOutput(): string {
  return process.env.MAKEFUN_OUTPUT_DIR ?? DEFAULT_OUTPUT;
}

/** Copy a directory tree of regular files, creating folders as needed. */
function copyTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dst);
    else if (entry.isFile()) copyFileSync(src, dst);
  }
}

function main(): void {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const inputPath = resolveInput(process.argv.slice(2));
  const outDir = resolveOutput();
  const snapshot = JSON.parse(readFileSync(inputPath, 'utf8')) as Snapshot;
  if (!Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) {
    throw new Error(`snapshot at ${inputPath} has no protocols/watchlist arrays`);
  }

  const board = buildRadar(snapshot);
  const covered = board.rows.filter((r) => r.watchlist).length;

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify(board, null, 2)}\n`, 'utf8');
  // The page loads this from beside itself: dashboard/index.html reads
  // ../data.js, so the data stays out of the dossier's dashboard text.
  writeFileSync(
    join(outDir, 'data.js'),
    `window.TOKEN_RADAR = ${JSON.stringify(board, null, 2)};\n`,
    'utf8',
  );
  copyTree(join(here, 'dashboard'), join(outDir, 'dashboard'));
  copyTree(join(here, 'screenshots'), join(outDir, 'screenshots'));
  const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  const top = board.rows[0]!;
  console.log(`board: ${board.rows.length} rows, watchlist ${covered}/${snapshot.watchlist.length} covered`);
  console.log(`top: #1 ${top.name} at $${top.implied_value_usd.toLocaleString('en-US')}`);
  console.log(`wrote ${outDir}/board.json, data.js, dashboard/, screenshots/, dossier.json`);
}

main();
