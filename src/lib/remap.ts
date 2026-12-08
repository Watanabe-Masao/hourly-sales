import { periodDates } from './period';
// データを組み立て直すと、日・店・項目の番号が変わる。表の条件（階層・除外・期間・店）を、コードと日付で新しい番号に付け直す
import type { Dataset } from '../data/importer';
import type { View } from '../state/store';
import { exKey, exNode } from './sql';

/** 項目の目印：上の階層からのコードと名前のつながり */
const keyOf = (ds: Dataset, l: number, id: number) => {
  const p: string[] = [];
  let x = id;
  for (let k = l; k >= 0; k--) { const [n, par, c] = ds.levels[k][x]; p.unshift(c + ':' + n); x = par; }
  return l + '|' + p.join('/');
};

export function remapView(from: Dataset, to: Dataset, v: View): Partial<View> {
  const idx = new Map<string, number>();
  to.levels.forEach((arr, l) => arr.forEach((_, i) => idx.set(keyOf(to, l, i), i)));
  const node = (l: number, id: number) => (from.levels[l]?.[id] ? idx.get(keyOf(from, l, id)) : undefined);
  const day = (i: number) => { const y = from.dates[i]?.ymd; const j = to.dates.findIndex((d) => d.ymd === y); return j >= 0 ? j : undefined; };
  const out: Partial<View> = {};
  // 開いている階層：たどれるところまで
  const path: number[] = [];
  for (let l = 0; l < v.path.length; l++) { const j = node(l, v.path[l]); if (j == null) break; path.push(j); }
  out.path = path;
  out.ex = v.ex.map((e) => { const [l, id] = exNode(e); const j = node(l, id); return j == null ? null : exKey(l, j); }).filter((x): x is string => !!x);
  out.sel = [0, 1, 2, 3].map((l) => (v.sel?.[l] ?? []).map((id) => node(l, id)).filter((x): x is number => x != null));
  if (v.store >= 0) { const j = to.stores.indexOf(from.stores[v.store]); out.store = j; }
  // 日の番号で持っていた期間（d:・s:・custom）は、前のデータの暦の日に直す。新しいデータに無い日も、選んだ日・範囲のまま残す（UI75-08）
  const ymdOf = (i: number) => from.dates[i]?.ymd;
  if (v.period.startsWith('d:')) { const y = ymdOf(Number(v.period.slice(2))); out.period = y ? `r:${y}:${y}` : 'all'; }
  // 並べる相手のうち、日・店・項目の番号を持つものは、新しいデータの番号に付け直す（たどれなければ外す）
  if (v.cmp.startsWith('st:')) { const j = to.stores.indexOf(from.stores[Number(v.cmp.slice(3))]); out.cmp = j >= 0 ? `st:${j}` : 'off'; }
  if (v.cmp.startsWith('n:')) { const [l, id] = v.cmp.slice(2).split(':').map(Number); const j = l < 0 ? 0 : node(l, id); out.cmp = j == null ? 'off' : `n:${l}:${j}`; }
  if (v.cmp.startsWith('p:d:')) { const j = day(Number(v.cmp.slice(4))); out.cmp = j == null ? 'off' : `p:d:${j}`; }
  if (v.cmp.startsWith('p:s:')) { const js = v.cmp.slice(4).split(',').map((x) => day(Number(x))); out.cmp = js.some((x) => x == null) || !js.length ? 'off' : 'p:s:' + js.join(','); }
  if (v.period.startsWith('s:')) { const ys = v.period.slice(2).split(',').filter((x) => x !== '').map((x) => ymdOf(Number(x))).filter((x): x is string => !!x); out.period = 'y:' + ys.join(','); }
  if (v.period === 'custom') { const a = ymdOf(Math.min(v.from, v.to)), b = ymdOf(Math.max(v.from, v.to)); out.period = a && b ? `r:${a}:${b}` : 'all'; out.from = 0; out.to = 0; }
  return out;
}

/**
 * 表の条件がデータの範囲に収まっているかを確かめ、外れているものは外す（前のデータがない読み込み・起動のとき）。
 * 黙って間違った数字を見せないため：店・日・除外・階層が今のデータに無ければ、初めの状態に戻す
 */
export function sanitizeView(ds: Dataset, v: View): Partial<View> {
  const out: Partial<View> = {};
  const nD = ds.dates.length;
  if (v.store >= ds.stores.length) out.store = -1;
  if (v.period.startsWith('d:') && !(Number(v.period.slice(2)) < nD)) out.period = 'all';
  if (v.period === 'custom' && !(v.from < nD && v.to < nD && v.from >= 0 && v.to >= 0)) out.period = 'all';
  if (/^st:/.test(v.cmp) && !(Number(v.cmp.slice(3)) < ds.stores.length)) out.cmp = 'off';
  if (/^n:/.test(v.cmp)) { const [l, id] = v.cmp.slice(2).split(':').map(Number); if (!ds.levels[l]?.[id]) out.cmp = 'off'; }
  if (/^p:/.test(v.cmp) && !periodDates(ds, v.cmp.slice(2)).length) out.cmp = 'off';
  if (v.period.startsWith('s:') && !v.period.slice(2).split(',').every((x) => Number(x) >= 0 && Number(x) < nD)) out.period = 'all';
  if (v.period.startsWith('m:') && !ds.dates.some((d) => d.ymd.startsWith(v.period.slice(2)))) out.period = 'all';
  const ex = v.ex.filter((e) => { const [l, id] = exNode(e); return !!ds.levels[l]?.[id]; });
  if (ex.length !== v.ex.length) out.ex = ex;
  let ok = true;
  v.path.forEach((id, l) => { if (!ds.levels[l]?.[id] || (l > 0 && ds.levels[l][id][1] !== v.path[l - 1])) ok = false; });
  if (!ok) out.path = [];
  if ((v.sel ?? []).some((ids, l) => ids.some((id) => !ds.levels[l]?.[id]))) out.sel = [0, 1, 2, 3].map((l) => (v.sel?.[l] ?? []).filter((id) => !!ds.levels[l]?.[id]));
  return out;
}
