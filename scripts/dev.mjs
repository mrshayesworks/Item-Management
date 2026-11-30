// Development runner: Vite dev server for the UI + esbuild watch for the main process + Electron.
// Data is kept in ./.dev-data so development never touches real data.
import { spawn } from 'node:child_process';
import { context } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');
const outdir = 'dist/electron';
mkdirSync(outdir, { recursive: true });
copyFileSync(path.join(path.dirname(require.resolve('sql.js/dist/sql-wasm.js')), 'sql-wasm.wasm'), path.join(outdir, 'sql-wasm.wasm'));

const server = await createServer();
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/';

let child = null;
function startElectron() {
  if (child) {
    child.removeAllListeners('exit');
    child.kill();
  }
  child = spawn(electronBinary, ['.'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_RENDERER_URL: url,
      ITEM_MGMT_DATA_DIR: process.env.ITEM_MGMT_DATA_DIR || path.resolve('.dev-data'),
    },
  });
  child.on('exit', () => {
    void server.close();
    process.exit(0);
  });
}

const ctx = await context({
  entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
  outdir,
  bundle: true,
  platform: 'node',
  target: 'node16',
  format: 'cjs',
  external: ['electron'],
  logLevel: 'info',
  plugins: [
    {
      name: 'restart-electron',
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length === 0) startElectron();
        });
      },
    },
  ],
});
await ctx.watch();
