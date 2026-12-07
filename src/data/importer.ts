// 画面で選んだ ZIP / CSV を読み取り、店・日・階層・時間帯の表に組み立てる
import { unzipSync } from 'fflate';

/** 展開後の大きさの上限 */
const MAX_FILE = 200e6, MAX_TOTAL = 600e6;
import { parseSalesCsv, type Rec } from './csv';
import { coversOf, inCovers, type Cover, type ImportAudit } from '../lib/coverage';

export type Dataset = {
  stores: string[]; // 店コード
  dates: { ymd: string; label: string }[];
  /** 階層 0=部門 1=ライン 2=クラス 3=商品。[名前, 親の番号, コード] */
  levels: [string, number, string][][];
  /** 時間帯ごとの行（列ごとの配列） */
  facts: {
    store: Int16Array; d: Int16Array; dept: Int32Array; line: Int32Array; cls: Int32Array; item: Int32Array;
    h: Int8Array; q: Int32Array; a: Float64Array; disc: Float64Array; discEx: Float64Array;
  };
  hours: number[]; // データにある時間帯（開始時刻）
  importedAt: string;
  files: string[];
  /** 取り込んだファイルごとの取得範囲（店・期間）。前の版で保存したデータには無い（lib/coverage.ts） */
  cover?: import('../lib/coverage').Cover[];
  /** 同じ単品をまとめたときの目印（集計に使うデータにだけ付く。保存するデータには無い。lib/groups.ts） */
  groups?: import('../lib/groups').GroupInfo[];
};

/** ファイルの間でひと息つく（進み具合を画面に出せるように） */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

const decoder = () => new TextDecoder('shift_jis');

/** フォルダが1段だけ（まとめのフォルダ/ファイル.csv）の形。店のフォルダか、まとめのフォルダか見分けられないので受け付けない */
export class FolderShapeError extends Error {}

/**
 * ZIP の中のパスから店コードを決める
 *  ・まとめのフォルダ/店コード/ファイル.csv（2段以上）→ ファイルのすぐ上のフォルダ名
 *  ・ファイル.csv（フォルダなし）→ ファイル名の「_」の前
 *  ・フォルダが1段だけ → 受け付けない（取り違えて別の店として読むのを防ぐ）
 *  ・店コードは数字だけ。フォルダ名とファイル名の頭（「_」の前）が両方あって食い違えば受け付けない
 *  ・店コードが決まらないファイルは受け付けない（ファイル名を店として読むと、同じ明細を別の店として二重に数えてしまう）
 */
export function storeOf(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 2) throw new FolderShapeError(`フォルダが1段だけのファイルは読み込めません：${path}\n「まとめのフォルダ／店コードのフォルダ／ファイル.csv」の形の ZIP にしてください（例：data/26/26_2601.csv）`);
  const file = parts[parts.length - 1];
  const pre = file.match(/^(\d+)_/)?.[1];
  if (parts.length >= 3) {
    const dir = parts[parts.length - 2];
    if (!/^\d+$/.test(dir)) throw new FolderShapeError(`店コードのフォルダ名が数字ではありません：${path}\nファイルのすぐ上のフォルダは、店コード（例：26）にしてください`);
    if (pre && pre !== dir) throw new FolderShapeError(`フォルダの店コード（${dir}）とファイル名の店コード（${pre}）が違います：${path}`);
    return dir;
  }
  if (!pre) throw new FolderShapeError(`店コードが分かりません：${path}\nファイル名を「店コード_….csv」（例：26_2601.csv）にするか、店コードのフォルダに入れてください`);
  return pre;
}

/**
 * 1ファイル分の取得範囲を作る：ファイルにあった最初の日〜最後の日。
 * ファイル名が「店コード_年月.csv」（26_2601.csv＝2026年1月）で、明細がその月の中なら、始まりはその月の1日にする
 * （月の初めに明細の無い日があっても、その月のファイルは取り込んでいるので「未取込」ではなく「記録なし」。正月休みなど）。
 * 終わりはファイルにあった最後の日のまま（月の途中で出したファイルの、まだ来ていない日を「記録なし」にしない）
 */
export function coverOf(rs: Rec[], store: string, file: string, hours: number[]): Cover | null {
  if (!rs.length) return null;
  let from = rs[0].ymd, to = rs[0].ymd;
  for (const r of rs) { if (r.ymd < from) from = r.ymd; if (r.ymd > to) to = r.ymd; }
  const m = file.match(/_(\d{2})(\d{2})\.csv$/i);
  if (m) { const ym = `20${m[1]}-${m[2]}`; if (from.startsWith(ym) && to.startsWith(ym)) from = `${ym}-01`; }
  return { store, from, to, file, h0: Math.min(...hours), h1: Math.max(...hours) };
}

export async function readFiles(files: File[], onProgress?: (msg: string) => void): Promise<{ recs: Rec[]; names: string[]; cover: Cover[] }> {
  const recs: Rec[] = [];
  const names: string[] = [];
  const cover: Cover[] = [];
  const one = (text: string, path: string, label: string) => {
    const st = storeOf(path), hs: number[] = [];
    const rs = parseSalesCsv(text, st, label, hs);
    for (const r of rs) recs.push(r);
    const c = coverOf(rs, st, path, hs);
    if (c) cover.push(c);
  };
  const dec = decoder();
  for (const f of files) {
    const buf = new Uint8Array(await f.arrayBuffer());
    if (/\.zip$/i.test(f.name)) {
      // 展開したあとの大きさに上限（極端に大きい ZIP でタブが落ちないように）
      let total = 0;
      const ent = unzipSync(buf, { filter: (e) => {
        if (!/\.csv$/i.test(e.name) || e.name.startsWith('__MACOSX')) return false;
        total += e.originalSize;
        if (e.originalSize > MAX_FILE || total > MAX_TOTAL) throw new Error(`ZIP の中身が大きすぎます（1ファイル${MAX_FILE / 1e6}MB・合計${MAX_TOTAL / 1e6}MBまで）：${e.name}`);
        return true;
      } });
      const keys = Object.keys(ent).sort();
      for (const k of keys) {
        onProgress?.(`${k} を読み込み中…`);
        await tick();
        one(dec.decode(ent[k]), k, k);
        delete ent[k];
        names.push(k);
      }
    } else if (/\.csv$/i.test(f.name)) {
      onProgress?.(`${f.name} を読み込み中…`);
      await tick();
      const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      one(dec.decode(buf), path, f.name);
      names.push(path);
    }
  }
  return { recs, names, cover };
}

/**
 * 日付の表示。年をまたいで同じ月日が2回出るデータ（2025年と2026年の12/1 など）は、年の下2桁を付ける（「25/12/1(月)」）。
 * そうでなければ「12/1(月)」。曜日は日付から出し直す
 */
export function dateLabels(ymds: string[]): string[] {
  const md = new Set<string>();
  let dup = false;
  for (const y of ymds) { const k = y.slice(5); if (md.has(k)) dup = true; md.add(k); }
  return ymds.map((y) => {
    const w = '日月火水木金土'[new Date(y + 'T00:00:00Z').getUTCDay()];
    return `${dup ? y.slice(2, 4) + '/' : ''}${+y.slice(5, 7)}/${+y.slice(8, 10)}(${w})`;
  });
}

/** 保存してあったデータの日付の表示を、今の決まり（年をまたぐときは年を付ける）にそろえる。変わらなければ同じものを返す */
export function relabel(ds: Dataset): Dataset {
  const ls = dateLabels(ds.dates.map((d) => d.ymd));
  return ls.every((l, i) => l === ds.dates[i].label) ? ds : { ...ds, dates: ds.dates.map((d, i) => ({ ...d, label: ls[i] })) };
}

/** 明細を番号付きの表にする。同じ店・日・商品が複数ファイルにあれば後のもので上書き */
export function buildDataset(recs: Rec[], names: string[], cover?: Cover[]): Dataset {
  const stores = [...new Set(recs.map((r) => r.store))].sort();
  const dmap = new Map<string, string>();
  recs.forEach((r) => dmap.set(r.ymd, r.label));
  const ymds = [...dmap.keys()].sort();
  const levels: [string, number, string][][] = [[], [], [], []];
  const idx: Map<string, number>[] = [new Map(), new Map(), new Map(), new Map()];
  const gid = (l: number, key: string, name: string, code: string, parent: number) => {
    let i = idx[l].get(key);
    if (i == null) { i = levels[l].length; idx[l].set(key, i); levels[l].push([name, parent, code]); }
    return i;
  };
  // 重複（同じ店・日・商品）は後のものを使う
  const uniq = new Map<string, Rec>();
  for (const r of recs) uniq.set(`${r.store}|${r.ymd}|${r.dept[0]}|${r.line[0]}|${r.cls[0]}|${r.item[0]}|${r.item[1]}`, r);
  let n = 0;
  for (const r of uniq.values()) n += r.hours.length;
  const f = {
    store: new Int16Array(n), d: new Int16Array(n), dept: new Int32Array(n), line: new Int32Array(n), cls: new Int32Array(n), item: new Int32Array(n),
    h: new Int8Array(n), q: new Int32Array(n), a: new Float64Array(n), disc: new Float64Array(n), discEx: new Float64Array(n),
  };
  const hourSet = new Set<number>();
  let k = 0;
  for (const r of uniq.values()) {
    const di = gid(0, r.dept[0] + r.dept[1], r.dept[1], r.dept[0], -1);
    const li = gid(1, `${di}|${r.line[0]}${r.line[1]}`, r.line[1], r.line[0], di);
    const ci = gid(2, `${li}|${r.cls[0]}${r.cls[1]}`, r.cls[1], r.cls[0], li);
    const ii = gid(3, `${ci}|${r.item[0]}${r.item[1]}`, r.item[1], r.item[0], ci);
    // 値引は税込で入っている。花き・包装資材は10%、そのほかは8%で税抜に直す
    const tx = /花き|包装資材/.test(r.dept[1]) ? 1.1 : 1.08;
    const si = stores.indexOf(r.store), dd = ymds.indexOf(r.ymd);
    for (const x of r.hours) {
      f.store[k] = si; f.d[k] = dd; f.dept[k] = di; f.line[k] = li; f.cls[k] = ci; f.item[k] = ii;
      f.h[k] = x.h; f.q[k] = x.q; f.a[k] = x.a; f.disc[k] = x.d; f.discEx[k] = x.d / tx;
      hourSet.add(x.h);
      k++;
    }
  }
  const hs = [...hourSet].sort((a, b) => a - b);
  const hours: number[] = [];
  if (hs.length) for (let h = hs[0]; h <= hs[hs.length - 1]; h++) hours.push(h);
  return {
    stores, dates: (() => { const ls = dateLabels(ymds); return ymds.map((y, i) => ({ ymd: y, label: ls[i] })); })(), levels, facts: f, hours,
    importedAt: new Date().toISOString(), files: names, ...(cover ? { cover } : {}),
  };
}

/** 保存してあるデータを明細に戻す（追加で読み込むとき、前のデータと合わせて組み立て直すため） */
export function datasetToRecs(ds: Dataset): Rec[] {
  const f = ds.facts, m = new Map<string, Rec>();
  const pair = (l: number, i: number): [string, string] => [ds.levels[l][i][2], ds.levels[l][i][0]];
  for (let k = 0; k < f.h.length; k++) {
    const key = `${f.store[k]}|${f.d[k]}|${f.item[k]}`;
    let r = m.get(key);
    if (!r) {
      const dt = ds.dates[f.d[k]];
      r = { store: ds.stores[f.store[k]], ymd: dt.ymd, label: dt.label, dept: pair(0, f.dept[k]), line: pair(1, f.line[k]), cls: pair(2, f.cls[k]), item: pair(3, f.item[k]), hours: [] };
      m.set(key, r);
    }
    r.hours.push({ h: f.h[k], q: f.q[k], a: f.a[k], d: f.disc[k] });
  }
  return [...m.values()];
}

/**
 * 前のデータに新しいファイルを足す。新しいファイルが含む期間（店ごと・最初の日〜最後の日）の前のデータは、すべて捨てて入れ替える
 * （商品ごとの上書きにすると、訂正した CSV で消えた商品が、前のデータから残ってしまう）。
 * 差し替えた店×日の数と、その前後の金額を返す（取り込みの記録。画面で知らせる）
 */
export function appendWithAudit(prev: Dataset, recs: Rec[], names: string[], cover: Cover[]): { ds: Dataset; audit: ImportAudit } {
  const hit = inCovers(cover);
  const old = datasetToRecs(prev);
  const keep: Rec[] = [], gone = new Set<string>();
  let before = 0;
  for (const r of old) {
    if (hit(r.store, r.ymd)) { gone.add(r.store + '|' + r.ymd); for (const x of r.hours) before += x.a; }
    else keep.push(r);
  }
  const now = new Set<string>();
  let after = 0;
  for (const r of recs) { const k = r.store + '|' + r.ymd; if (gone.has(k)) for (const x of r.hours) after += x.a; now.add(k); }
  let addedDays = 0;
  for (const k of now) if (!gone.has(k)) addedDays++;
  // 前の取得範囲は、そのまま残す（新しい範囲と重なっていても、店×日の状態は明細と範囲の和で決まる）
  const prevCover = coversOf(prev);
  return { ds: buildDataset([...keep, ...recs], [...prev.files, ...names], [...prevCover, ...cover]), audit: { replacedDays: gone.size, before, after, addedDays } };
}
export function appendDataset(prev: Dataset, recs: Rec[], names: string[], cover: Cover[] = []): Dataset {
  return appendWithAudit(prev, recs, names, cover).ds;
}
