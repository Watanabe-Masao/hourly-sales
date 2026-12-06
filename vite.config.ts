import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 本番だけ：
 *  ・CSP（読み込み・通信を自分のサイトだけに）。万一コードが混ざっても、売上データを外へ送れないように connect-src を 'self' に。
 *    DuckDB-WASM のワーカーは 'unsafe-eval' と 'wasm-unsafe-eval' がいる
 *  ・Service Worker に、ビルドごとの版の印と、この版の部品の一覧を入れる（使わなくなった部品だけを片付ける）
 */
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
function prodOnly(): Plugin {
  let outDir = 'dist';
  return {
    name: 'prod-only',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
    closeBundle() {
      const p = resolve(outDir, 'sw.js');
      // この版の部品（assets/。Worker の部品も含む）の一覧を渡し、使わなくなった部品だけを片付けられるようにする
      const assets = readdirSync(resolve(outDir, 'assets')).sort();
      writeFileSync(p, readFileSync(p, 'utf8').replace("'hs-v1'", `'hs-${Date.now().toString(36)}'`).replace('const ASSETS = [];', `const ASSETS = ${JSON.stringify(assets)};`));
    },
  };
}

// GitHub Pages では https://<user>.github.io/hourly-sales/ に置く
export default defineConfig({
  base: '/hourly-sales/',
  plugins: [react(), prodOnly()],
  optimizeDeps: { exclude: ['@duckdb/duckdb-wasm'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
