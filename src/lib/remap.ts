import { normSpec } from './datesel';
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

/** notes：知らせること（読めない指定を外したとき）を足す */
export function remapView(from: Dataset, to: Dataset, v: View, notes: string[] = []): Partial<View> {
  const idx = new Map<string, number>();
  to.levels.forEach((arr, l) => arr.forEach((_, i) => idx.set(keyOf(to, l, i), i)));
  const node = (l: number, id: number) => (from.levels[l]?.[id] ? idx.get(keyOf(from, l, id)) : undefined);
  const out: Partial<View> = {};
  // 開いている階層：たどれるところまで
  const path: number[] = [];
  for (let l = 0; l < v.path.length; l++) { const j = node(l, v.path[l]); if (j == null) break; path.push(j); }
  out.path = path;
  out.ex = v.ex.map((e) => { const [l, id] = exNode(e); const j = node(l, id); return j == null ? null : exKey(l, j); }).filter((x): x is string => !!x);
  out.sel = [0, 1, 2, 3].map((l) => (v.sel?.[l] ?? []).map((id) => node(l, id)).filter((x): x is number => x != null));
  if (v.store >= 0) { const j = to.stores.indexOf(from.stores[v.store]); out.store = j; }
  // 期間は、前のデータの暦の日に直して残す（新しいデータに無い日も、選んだ日・範囲のまま。UI75-08・UI75b-01・INV-D03）
  const np = normSpec(from, { period: v.period, from: v.from, to: v.to });
  if ('spec' in np) Object.assign(out, np.spec); else { Object.assign(out, { period: 'all', from: 0, to: 0 }); notes.push(np.error + '。全期間にしました'); }
  // 並べる相手のうち、日・店・項目の番号を持つものは、新しいデータの番号に付け直す（たどれなければ外す）
  if (v.cmp.startsWith('st:')) { const j = to.stores.indexOf(from.stores[Number(v.cmp.slice(3))]); out.cmp = j >= 0 ? `st:${j}` : 'off'; }
  if (v.cmp.startsWith('n:')) { const [l, id] = v.cmp.slice(2).split(':').map(Number); const j = l < 0 ? 0 : node(l, id); out.cmp = j == null ? 'off' : `n:${l}:${j}`; }
  // 並べる期間も、前のデータの暦の日に直して残す（新しいデータに無くても外さない。UI75b-01）
  if (v.cmp.startsWith('p:')) { const nc = normSpec(from, { period: v.cmp.slice(2), from: 0, to: 0 }); if ('spec' in nc) out.cmp = 'p:' + nc.spec.period; else { out.cmp = 'off'; notes.push('並べる期間：' + nc.error + '。並べるのをやめました'); } }
  return out;
}

/**
 * 表の条件がデータの範囲に収まっているかを確かめ、外れているものは外す（前のデータがない読み込み・起動のとき）。
 * 黙って間違った数字を見せないため：店・日・除外・階層が今のデータに無ければ、初めの状態に戻す
 */
export function sanitizeView(ds: Dataset, v: View, notes: string[] = []): Partial<View> {
  const out: Partial<View> = {};
  if (v.store >= ds.stores.length) out.store = -1;
  // 期間：暦として読めれば、データが無くてもそのまま（月を開いたまま「記録なし」と出す。UI75b-01・INV-D03）。読めないときだけ全期間にして知らせる
  const np = normSpec(ds, { period: v.period, from: v.from, to: v.to });
  if ('spec' in np) { if (np.spec.period !== v.period || np.spec.from !== v.from || np.spec.to !== v.to) Object.assign(out, np.spec); }
  else { Object.assign(out, { period: 'all', from: 0, to: 0 }); notes.push(np.error + '。全期間にしました'); }
  if (/^st:/.test(v.cmp) && !(Number(v.cmp.slice(3)) < ds.stores.length)) out.cmp = 'off';
  if (/^n:/.test(v.cmp)) { const [l, id] = v.cmp.slice(2).split(':').map(Number); if (!ds.levels[l]?.[id]) out.cmp = 'off'; }
  // 並べる期間も同じ：データが無くても外さない。読めないときだけ外して知らせる
  if (/^p:/.test(v.cmp)) { const nc = normSpec(ds, { period: v.cmp.slice(2), from: 0, to: 0 }); if ('spec' in nc) { if ('p:' + nc.spec.period !== v.cmp) out.cmp = 'p:' + nc.spec.period; } else { out.cmp = 'off'; notes.push('並べる期間：' + nc.error + '。並べるのをやめました'); } }
  const ex = v.ex.filter((e) => { const [l, id] = exNode(e); return !!ds.levels[l]?.[id]; });
  if (ex.length !== v.ex.length) out.ex = ex;
  let ok = true;
  v.path.forEach((id, l) => { if (!ds.levels[l]?.[id] || (l > 0 && ds.levels[l][id][1] !== v.path[l - 1])) ok = false; });
  if (!ok) out.path = [];
  if ((v.sel ?? []).some((ids, l) => ids.some((id) => !ds.levels[l]?.[id]))) out.sel = [0, 1, 2, 3].map((l) => (v.sel?.[l] ?? []).filter((id) => !!ds.levels[l]?.[id]));
  return out;
}
