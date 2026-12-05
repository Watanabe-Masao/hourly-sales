// 集計の条件：除外（ex）と絞り込み（sel）。どの集計にも condWhere で付ける（決まり）
//  ・ex  ＝ 集計から外す項目（行には残して薄く出す）。開いている項目とその上の除外は無視する
//  ・sel ＝ 階層ごとに選んだ項目（複数可）。選んだものだけを集計する。空の階層は「すべて」
//  ・開いている階層（path）は 1 つずつの選択。sel は path より下の階層（または path と別に複数選んだ階層）を持つ
import type { Dataset } from '../data/importer';
import { LCOL, inList } from './sql';

export type Sel = number[][];
export type Cond = { ex: string[]; sel: Sel };
export const NOSEL: Sel = [[], [], [], []];
export const selCount = (s: Sel) => s.reduce((a, x) => a + (x?.length ? 1 : 0), 0);

/** 絞り込みの条件（階層ごとに IN） */
export const selWhere = (s: Sel | undefined): string[] =>
  (s ?? []).flatMap((ids, l) => (ids?.length && LCOL[l] ? [`${LCOL[l]} IN ${inList(ids)}`] : []));

/** n が、上の階層の chain（path）の下にあるか */
function under(ds: Dataset, l: number, id: number, path: number[]): boolean {
  if (!path.length || l < path.length) return true;
  let x = id;
  for (let k = l; k >= path.length; k--) x = ds.levels[k][x][1];
  return x === path[path.length - 1];
}

/** 選んだもの（階層ごと）を、親が選ばれていない子を落とし、上の階層の 1 つだけの選択を開いている階層（path）にする */
export function normChoice(ds: Dataset, chosen: Sel, row: number): { path: number[]; sel: Sel; flat: number | null } {
  const c = [0, 1, 2, 3].map((l) => [...new Set(chosen[l] ?? [])].filter((id) => !!ds.levels[l]?.[id]).sort((a, b) => a - b));
  // 子だけ選んで親が「すべて」のとき：子の親が 1 つなら、その親を選んだことにする
  for (let l = 3; l > 0; l--) {
    if (!c[l].length || c[l - 1].length) continue;
    const ps = new Set(c[l].map((id) => ds.levels[l][id][1]));
    if (ps.size === 1) c[l - 1] = [...ps];
  }
  // 親を選んでいる階層の下は、その親の子だけ
  for (let l = 1; l < 4; l++) if (c[l - 1].length) { const ps = new Set(c[l - 1]); c[l] = c[l].filter((id) => ps.has(ds.levels[l][id][1])); }
  const path: number[] = [];
  for (let l = 0; l < 3 && c[l].length === 1; l++) path.push(c[l][0]);
  const sel = c.map((ids, l) => (l < path.length ? [] : ids));
  const r = Math.max(path.length, Math.min(3, row));
  return { path, sel, flat: r > path.length ? r : null };
}

/** 開いている階層が変わったとき：path の階層の絞り込みを外し、path の外になった項目を落とす */
export function fixSel(ds: Dataset | null, path: number[], sel: Sel | undefined): Sel {
  const s = sel ?? NOSEL;
  if (!ds) return s;
  const out = [0, 1, 2, 3].map((l) => (l < path.length ? [] : (s[l] ?? []).filter((id) => !!ds.levels[l]?.[id] && under(ds, l, id, path))));
  return out.every((x, l) => x.length === (s[l]?.length ?? 0)) ? s : out;
}

/** 今の条件（path＋sel）を、階層ごとの選択に戻す（条件シートの下書き用） */
export const choiceOf = (path: number[], sel: Sel): Sel => [0, 1, 2, 3].map((l) => (l < path.length ? [path[l]] : [...(sel[l] ?? [])]));
