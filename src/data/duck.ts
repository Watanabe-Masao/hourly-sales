// ブラウザの中のデータベース（DuckDB-WASM）。読み込んだデータを表にして SQL で集計する
// ライブラリ本体は最初の問い合わせのときに読み込む（最初の表示を軽くする）
import type * as duckdb from '@duckdb/duckdb-wasm';
import mvpWasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvpWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import type { Dataset } from './importer';

let conn: duckdb.AsyncDuckDBConnection | null = null;
let dbInst: duckdb.AsyncDuckDB | null = null;

let initP: Promise<duckdb.AsyncDuckDBConnection> | null = null;
/** 同時に呼ばれても一度だけ立ち上げる */
function init() { return (initP ??= start().catch((e) => { initP = null; throw e; })); }
async function start() {
  const duck = await import('@duckdb/duckdb-wasm');
  const bundle = await duck.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const worker = new Worker(bundle.mainWorker!);
  dbInst = new duck.AsyncDuckDB(new duck.VoidLogger(), worker);
  await dbInst.instantiate(bundle.mainModule, bundle.pthreadWorker);
  conn = await dbInst.connect();
  return conn;
}

/** データセットを DuckDB の表に入れ直す */
export async function loadIntoDuck(ds: Dataset) {
  const c = await init();
  const { tableFromArrays } = await import('apache-arrow');
  for (const t of ['facts', 'nodes', 'dates', 'stores']) await c.query(`DROP TABLE IF EXISTS ${t}`);
  const f = ds.facts;
  await c.insertArrowTable(tableFromArrays({
    store: f.store, d: f.d, dept: f.dept, line: f.line, cls: f.cls, item: f.item, h: f.h, q: f.q, a: f.a, disc: f.disc, disc_ex: f.discEx,
  }), { name: 'facts', create: true });
  const lv: number[] = [], id: number[] = [], parent: number[] = [], name: string[] = [], code: string[] = [];
  ds.levels.forEach((arr, l) => arr.forEach(([n, p, cd], i) => { lv.push(l); id.push(i); parent.push(p); name.push(n); code.push(cd); }));
  await c.insertArrowTable(tableFromArrays({ level: Int8Array.from(lv), id: Int32Array.from(id), parent: Int32Array.from(parent), name, code }), { name: 'nodes', create: true });
  await c.insertArrowTable(tableFromArrays({ id: Int32Array.from(ds.dates.map((_, i) => i)), ymd: ds.dates.map((x) => x.ymd), label: ds.dates.map((x) => x.label) }), { name: 'dates', create: true });
  await c.insertArrowTable(tableFromArrays({ id: Int32Array.from(ds.stores.map((_, i) => i)), code: ds.stores }), { name: 'stores', create: true });
}

export type Row = Record<string, number | string | null>;

/** SQL を実行して、行の配列で返す（数値は number に直す） */
export async function query(sql: string): Promise<Row[]> {
  const c = await init();
  const t = await c.query(sql);
  const cols = t.schema.fields.map((f) => f.name);
  const out: Row[] = [];
  for (let i = 0; i < t.numRows; i++) {
    const r = t.get(i)!;
    const o: Row = {};
    for (const k of cols) {
      const v = (r as unknown as Record<string, unknown>)[k];
      o[k] = typeof v === 'bigint' ? Number(v) : (v as number | string | null);
    }
    out.push(o);
  }
  return out;
}
