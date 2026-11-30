// Bundles the Electron main + preload scripts (TypeScript) into dist/electron for Node 16 (Electron 22).
import { build, context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const watch = process.argv.includes('--watch');
const outdir = 'dist/electron';
mkdirSync(outdir, { recursive: true });

// The SQLite engine (WebAssembly) is loaded from next to main.js at runtime.
const wasm = path.join(path.dirname(require.resolve('sql.js/dist/sql-wasm.js')), 'sql-wasm.wasm');
copyFileSync(wasm, path.join(outdir, 'sql-wasm.wasm'));

const options = {
  entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
  outdir,
  bundle: true,
  platform: 'node',
  target: 'node16',
  format: 'cjs',
  external: ['electron'],
  sourcemap: false,
  minify: false,
  legalComments: 'none',
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('[main] watching for changes...');
} else {
  await build(options);
}
